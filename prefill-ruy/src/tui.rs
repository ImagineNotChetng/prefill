//! Minimal ratatui/crossterm TUI shell: streaming transcript, input, status bar
//! and inline diff approval. It only renders harness events and sends input.

use std::io::stdout;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use crossterm::event::{self, Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use crossterm::execute;
use crossterm::terminal::{
    EnterAlternateScreen, LeaveAlternateScreen, disable_raw_mode, enable_raw_mode,
};
use ratatui::Terminal;
use ratatui::backend::CrosstermBackend;
use ratatui::layout::{Constraint, Direction, Layout};
use ratatui::style::{Color, Modifier, Style};
use ratatui::widgets::{Block, Borders, Paragraph, Wrap};

use crate::agent::{self, AgentError, AgentEvent, RunResult};
use crate::config::Settings;
use crate::model::Client;
use crate::session::Session;
use crate::tools::Toolbox;
use crate::workspace::WorkingCopy;

#[allow(clippy::large_enum_variant)]
enum TuiEvent {
    Agent(AgentEvent),
    Finished {
        result: Result<RunResult, AgentError>,
        session: Session,
        toolbox: Toolbox,
    },
}

struct TermGuard;

impl Drop for TermGuard {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let mut out = stdout();
        let _ = execute!(out, LeaveAlternateScreen);
        let _ = execute!(out, crossterm::cursor::Show);
    }
}

pub fn run(continue_latest: bool, max_steps: usize) -> Result<(), String> {
    let settings = Settings::load().map_err(|err| err.to_string())?;
    let client = Arc::new(Client::new(settings.provider.clone()).map_err(|err| err.to_string())?);
    let original = std::env::current_dir()
        .map_err(|err| format!("cannot read current directory: {err}"))?
        .canonicalize()
        .map_err(|err| format!("cannot resolve workspace: {err}"))?;
    let sessions_root = settings.ruy_home.join("sessions");
    let session = if continue_latest {
        match Session::continue_latest(&sessions_root, &original).map_err(|err| err.to_string())? {
            Some(session) => session,
            None => Session::create(&sessions_root, &original).map_err(|err| err.to_string())?,
        }
    } else {
        Session::create(&sessions_root, &original).map_err(|err| err.to_string())?
    };

    let mut app = TuiApp::new(
        client,
        settings,
        original,
        sessions_root,
        session,
        max_steps,
    )?;
    if continue_latest {
        if let Some(notice) = app
            .session
            .as_ref()
            .and_then(|session| session.interrupted_notice())
        {
            app.push_line(format!("[note: previous turn was interrupted: {notice}]"));
        }
        let id = app
            .session
            .as_ref()
            .map(|s| s.id().to_string())
            .unwrap_or_default();
        let count = app
            .session
            .as_ref()
            .map(|s| s.messages().len())
            .unwrap_or(0);
        app.push_line(format!("[resumed session {id} · {count} message(s)]"));
    }
    app.run_terminal()
}

struct TuiApp {
    client: Arc<Client>,
    settings: Settings,
    original: PathBuf,
    sessions_root: PathBuf,
    session: Option<Session>,
    workspace: WorkingCopy,
    toolbox: Option<Toolbox>,
    max_steps: usize,
    transcript: Vec<String>,
    pending_text: String,
    input: String,
    status: String,
    running: bool,
    cancel: Arc<AtomicBool>,
    rx: Option<Receiver<TuiEvent>>,
    worker: Option<JoinHandle<()>>,
    pending_diff: Option<Vec<String>>,
    follow: bool,
    scroll: usize,
}

impl TuiApp {
    fn new(
        client: Arc<Client>,
        settings: Settings,
        original: PathBuf,
        sessions_root: PathBuf,
        session: Session,
        max_steps: usize,
    ) -> Result<Self, String> {
        let (workspace, toolbox) = make_workspace(&settings, &original, &session)?;
        let model = client.model().to_string();
        let session_id = session.id().to_string();
        let mut app = Self {
            client,
            settings,
            original,
            sessions_root,
            session: Some(session),
            workspace,
            toolbox: Some(toolbox),
            max_steps,
            transcript: Vec::new(),
            pending_text: String::new(),
            input: String::new(),
            status: format!(" {model} · session {session_id} · /help /new /quit "),
            running: false,
            cancel: Arc::new(AtomicBool::new(false)),
            rx: None,
            worker: None,
            pending_diff: None,
            follow: true,
            scroll: 0,
        };
        app.transcript.push(format!(
            "ruy {} · streaming TUI · working copy for {}",
            env!("CARGO_PKG_VERSION"),
            app.original.display()
        ));
        app.transcript.push(
            "Changes happen in a disposable copy; review the diff and press a to accept or d to discard.".to_string(),
        );
        Ok(app)
    }

    fn idle_status(&self) -> String {
        let session_id = self.session.as_ref().map(|s| s.id()).unwrap_or("");
        format!(
            " {} · session {} · /help /new /quit · changes stay in working copy until accepted ",
            self.client.model(),
            session_id
        )
    }

    fn run_terminal(&mut self) -> Result<(), String> {
        enable_raw_mode().map_err(|err| format!("cannot enable raw mode: {err}"))?;
        let mut out = stdout();
        execute!(out, EnterAlternateScreen)
            .map_err(|err| format!("cannot enter alternate screen: {err}"))?;
        let _guard = TermGuard;
        let backend = CrosstermBackend::new(out);
        let mut terminal =
            Terminal::new(backend).map_err(|err| format!("cannot start terminal: {err}"))?;

        loop {
            self.drain_events();
            terminal
                .draw(|frame| self.draw(frame))
                .map_err(|err| format!("terminal draw failed: {err}"))?;
            if event::poll(Duration::from_millis(50))
                .map_err(|err| format!("event poll failed: {err}"))?
                && let Event::Key(key) =
                    event::read().map_err(|err| format!("event read failed: {err}"))?
                && key.kind == KeyEventKind::Press
                && self.handle_key(key)?
            {
                break;
            }
        }
        if let Some(toolbox) = &mut self.toolbox {
            toolbox.kill_all_jobs();
        }
        Ok(())
    }

    fn drain_events(&mut self) {
        loop {
            let next = match &self.rx {
                Some(rx) => match rx.try_recv() {
                    Ok(event) => Some(event),
                    Err(TryRecvError::Empty) => None,
                    Err(TryRecvError::Disconnected) => None,
                },
                None => None,
            };
            let Some(event) = next else {
                return;
            };
            match event {
                TuiEvent::Agent(AgentEvent::TextDelta(delta)) => {
                    self.pending_text.push_str(&delta);
                }
                TuiEvent::Agent(AgentEvent::ReasoningDelta(_)) => {}
                TuiEvent::Agent(AgentEvent::Trace(line)) => {
                    self.flush_pending_text();
                    self.push_line(line);
                }
                TuiEvent::Finished {
                    result,
                    session,
                    toolbox,
                } => {
                    self.flush_pending_text();
                    if let Some(worker) = self.worker.take() {
                        let _ = worker.join();
                    }
                    self.rx = None;
                    self.session = Some(session);
                    self.toolbox = Some(toolbox);
                    self.running = false;
                    self.cancel.store(false, Ordering::SeqCst);
                    match result {
                        Ok(run_result) => {
                            if !run_result.streamed_text
                                && let Some(answer) = &run_result.answer
                            {
                                self.push_line(answer.clone());
                            }
                            self.push_line(agent::summary_line(&run_result));
                        }
                        Err(AgentError::Cancelled) => self.push_line("[cancelled]".to_string()),
                        Err(err) => self.push_line(format!("error: {err}")),
                    }
                    self.refresh_diff();
                    self.follow = true;
                }
            }
        }
    }

    fn refresh_diff(&mut self) {
        match self.workspace.changed_files() {
            Ok(changed) if !changed.is_empty() => {
                let diff = self.workspace.diff().unwrap_or_default();
                self.push_line(format!(
                    "Changes in working copy ({} file(s)); original checkout untouched:",
                    changed.len()
                ));
                for line in diff.lines() {
                    self.push_line(line.to_string());
                }
                self.pending_diff = Some(changed.into_iter().map(|file| file.path).collect());
                self.status =
                    " Review diff: press a to accept into original, d to discard ".to_string();
            }
            Ok(_) => {
                self.pending_diff = None;
                self.status = self.idle_status();
            }
            Err(err) => {
                self.push_line(format!("workspace error: {err}"));
                self.status = self.idle_status();
            }
        }
    }

    fn accept_changes(&mut self) {
        self.pending_diff = None;
        if let Some(toolbox) = &mut self.toolbox {
            toolbox.kill_all_jobs();
        }
        match self.workspace.accept() {
            Ok(files) => {
                self.push_line(format!(
                    "[accepted {} file(s) into {}]",
                    files.len(),
                    self.original.display()
                ));
            }
            Err(err) => self.push_line(format!("error accepting changes: {err}")),
        }
        self.status = self.idle_status();
    }

    fn discard_changes(&mut self) {
        self.pending_diff = None;
        if let Some(toolbox) = &mut self.toolbox {
            toolbox.kill_all_jobs();
        }
        match self.workspace.reset() {
            Ok(()) => self.push_line("[discarded working-copy changes]".to_string()),
            Err(err) => self.push_line(format!("error discarding changes: {err}")),
        }
        self.status = self.idle_status();
    }

    fn start_new_session(&mut self) {
        if let Some(toolbox) = &mut self.toolbox {
            toolbox.kill_all_jobs();
        }
        self.toolbox = None;
        self.workspace.delete();
        match Session::create(&self.sessions_root, &self.original) {
            Ok(session) => match make_workspace(&self.settings, &self.original, &session) {
                Ok((workspace, toolbox)) => {
                    let id = session.id().to_string();
                    self.workspace = workspace;
                    self.toolbox = Some(toolbox);
                    self.session = Some(session);
                    self.pending_diff = None;
                    self.pending_text.clear();
                    self.transcript.clear();
                    self.transcript.push(format!("[new session {id}]"));
                    self.status = self.idle_status();
                }
                Err(err) => self.push_line(format!("error creating working copy: {err}")),
            },
            Err(err) => self.push_line(format!("error creating session: {err}")),
        }
    }

    fn handle_key(&mut self, key: KeyEvent) -> Result<bool, String> {
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        if self.pending_diff.is_some() {
            match key.code {
                KeyCode::Char('a') | KeyCode::Char('A') => self.accept_changes(),
                KeyCode::Char('d') | KeyCode::Char('D') => self.discard_changes(),
                KeyCode::PageUp => self.scroll_up(10),
                KeyCode::PageDown => self.scroll_down(10),
                KeyCode::Home => self.scroll_to_top(),
                KeyCode::End => self.follow = true,
                _ => {}
            }
            return Ok(false);
        }
        if self.running {
            if ctrl && key.code == KeyCode::Char('c') {
                self.cancel.store(true, Ordering::SeqCst);
                self.status = " Cancelling… ".to_string();
            } else {
                match key.code {
                    KeyCode::PageUp => self.scroll_up(10),
                    KeyCode::PageDown => self.scroll_down(10),
                    KeyCode::End => self.follow = true,
                    _ => {}
                }
            }
            return Ok(false);
        }
        if ctrl {
            if key.code == KeyCode::Char('c') {
                return Ok(true);
            }
            return Ok(false);
        }
        match key.code {
            KeyCode::Enter => return Ok(self.submit()),
            KeyCode::Backspace => {
                self.input.pop();
            }
            KeyCode::Esc => self.input.clear(),
            KeyCode::Char(ch) => self.input.push(ch),
            KeyCode::PageUp => self.scroll_up(10),
            KeyCode::PageDown => self.scroll_down(10),
            KeyCode::Home => self.scroll_to_top(),
            KeyCode::End => self.follow = true,
            _ => {}
        }
        Ok(false)
    }

    fn submit(&mut self) -> bool {
        let text = self.input.trim().to_string();
        if text.is_empty() {
            return false;
        }
        self.input.clear();
        match text.as_str() {
            "/quit" | "/exit" => return true,
            "/help" => {
                self.push_line(
                    "commands: /help, /new, /quit · Enter sends · Ctrl+C cancels active turn (or exits when idle) · PageUp/PageDown scroll"
                        .to_string(),
                );
                self.push_line(
                    "while a diff is shown: a accepts into the original checkout, d discards"
                        .to_string(),
                );
                return false;
            }
            "/new" => {
                self.start_new_session();
                return false;
            }
            _ if text.starts_with('/') => {
                self.push_line(format!("unknown command: {text} (try /help)"));
                return false;
            }
            _ => {}
        }
        self.transcript.push(format!("> {text}"));
        self.follow = true;
        self.start_turn(text);
        false
    }

    fn start_turn(&mut self, task: String) {
        let Some(mut session) = self.session.take() else {
            return;
        };
        let Some(mut toolbox) = self.toolbox.take() else {
            return;
        };
        let client = Arc::clone(&self.client);
        let cancel = Arc::clone(&self.cancel);
        cancel.store(false, Ordering::SeqCst);
        let max_steps = self.max_steps;
        let (tx, rx): (Sender<TuiEvent>, Receiver<TuiEvent>) = mpsc::channel();

        let handle = thread::spawn(move || {
            let mut on_event = |event: AgentEvent| {
                let _ = tx.send(TuiEvent::Agent(event));
            };
            let result = agent::run_turn(
                &client,
                &mut session,
                &mut toolbox,
                &task,
                max_steps,
                true,
                &cancel,
                &mut on_event,
            );
            let _ = tx.send(TuiEvent::Finished {
                result,
                session,
                toolbox,
            });
        });
        self.rx = Some(rx);
        self.worker = Some(handle);
        self.running = true;
        self.status = format!(
            " Running… {} · Enter waits · Ctrl+C cancels ",
            self.client.model()
        );
    }

    fn flush_pending_text(&mut self) {
        if self.pending_text.is_empty() {
            return;
        }
        let text = std::mem::take(&mut self.pending_text);
        let trimmed = text.trim_end_matches('\n');
        if trimmed.is_empty() {
            return;
        }
        for line in trimmed.lines() {
            self.transcript.push(line.to_string());
        }
    }

    fn push_line(&mut self, line: String) {
        self.transcript.push(line);
    }

    fn scroll_up(&mut self, amount: usize) {
        self.follow = false;
        self.scroll = self.scroll.saturating_sub(amount);
    }

    fn scroll_down(&mut self, amount: usize) {
        self.scroll = self.scroll.saturating_add(amount);
    }

    fn scroll_to_top(&mut self) {
        self.follow = false;
        self.scroll = 0;
    }

    fn draw(&mut self, frame: &mut ratatui::Frame) {
        let area = frame.area();
        let chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Min(3),
                Constraint::Length(3),
                Constraint::Length(1),
            ])
            .split(area);

        let mut lines = self.transcript.clone();
        if !self.pending_text.is_empty() {
            for line in self.pending_text.trim_end_matches('\n').lines() {
                lines.push(line.to_string());
            }
        }
        let view_height = chunks[0].height.saturating_sub(2) as usize;
        let max_scroll = lines.len().saturating_sub(view_height.max(1));
        let scroll = if self.follow {
            max_scroll
        } else {
            self.scroll.min(max_scroll)
        };
        self.scroll = scroll;
        let visible: Vec<String> = lines
            .into_iter()
            .skip(scroll)
            .take(view_height.max(1))
            .collect();
        let transcript = Paragraph::new(visible.join("\n"))
            .block(Block::default().borders(Borders::ALL).title(" Transcript "))
            .wrap(Wrap { trim: false });
        frame.render_widget(transcript, chunks[0]);

        let input_title = if self.pending_diff.is_some() {
            " Review: a accept · d discard · PageUp/PageDown scroll "
        } else if self.running {
            " Running… "
        } else {
            " Input (Enter send) "
        };
        let input = Paragraph::new(format!("{}▌", self.input))
            .block(Block::default().borders(Borders::ALL).title(input_title));
        frame.render_widget(input, chunks[1]);

        let status = Paragraph::new(self.status.clone()).style(
            Style::default()
                .bg(Color::DarkGray)
                .fg(Color::White)
                .add_modifier(Modifier::BOLD),
        );
        frame.render_widget(status, chunks[2]);
    }
}

impl Drop for TuiApp {
    fn drop(&mut self) {
        if let Some(toolbox) = &mut self.toolbox {
            toolbox.kill_all_jobs();
        }
        self.workspace.delete();
    }
}

fn make_workspace(
    settings: &Settings,
    original: &std::path::Path,
    session: &Session,
) -> Result<(WorkingCopy, Toolbox), String> {
    let work_parent = settings
        .ruy_home
        .join("work")
        .join(format!("tui-{}", session.id()));
    let workspace = WorkingCopy::prepare(original, &work_parent).map_err(|err| err.to_string())?;
    let artifacts_dir = settings.ruy_home.join("artifacts").join(session.id());
    let toolbox = Toolbox::new(workspace.root(), &artifacts_dir, None)?;
    Ok((workspace, toolbox))
}
