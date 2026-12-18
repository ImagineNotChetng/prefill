use std::io::{self, IsTerminal, Write};
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use ruy::agent::{self, AgentError, AgentEvent, RunResult, StopReason};
use ruy::config::Settings;
use ruy::model::{Client, new_session_id};
use ruy::session::Session;
use ruy::tools::Toolbox;
use ruy::workspace::WorkingCopy;

#[derive(Default)]
struct Cli {
    continue_latest: bool,
    force_tui: bool,
    force_repl: bool,
    accept: bool,
    help: bool,
    task: Option<String>,
    eval_args: Option<Vec<String>>,
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cli = match parse_cli(&args) {
        Ok(cli) => cli,
        Err(err) => {
            eprintln!("error: {err}");
            eprintln!(
                "usage: ruy [--help | --continue] | ruy \"<task>\" | ruy eval run --suite dev"
            );
            return ExitCode::from(2);
        }
    };
    if cli.help {
        print_help();
        return ExitCode::SUCCESS;
    }
    if let Some(eval_args) = cli.eval_args {
        return match ruy::eval::run_cli(&eval_args) {
            Ok(code) => ExitCode::from(code as u8),
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::FAILURE
            }
        };
    }
    if let Some(task) = cli.task {
        if cli.continue_latest || cli.force_tui || cli.force_repl {
            eprintln!("error: --continue/--tui/--repl cannot be combined with a one-shot task");
            return ExitCode::from(2);
        }
        let cancel = install_cancel_handler();
        return match run_one_shot(&task, cli.accept, cancel.as_ref()) {
            Ok(code) => code,
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::FAILURE
            }
        };
    }
    if cli.accept {
        eprintln!("error: --accept requires a one-shot task");
        return ExitCode::from(2);
    }
    if cli.force_tui && cli.force_repl {
        eprintln!("error: --tui and --repl cannot be combined");
        return ExitCode::from(2);
    }
    let max_steps = match max_steps_from_env() {
        Ok(steps) => steps,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::FAILURE;
        }
    };
    let stdin_tty = io::stdin().is_terminal();
    let stdout_tty = io::stdout().is_terminal();
    let use_tui = cli.force_tui || (!cli.force_repl && stdin_tty && stdout_tty);
    if use_tui {
        if !stdin_tty || !stdout_tty {
            eprintln!("error: the TUI needs an interactive terminal; use --repl for line mode");
            return ExitCode::FAILURE;
        }
        return match ruy::tui::run(cli.continue_latest, max_steps) {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => {
                eprintln!("error: {err}");
                ExitCode::FAILURE
            }
        };
    }
    let cancel = install_cancel_handler();
    match run_interactive_repl(cli.continue_latest, cancel, max_steps) {
        Ok(code) => code,
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::FAILURE
        }
    }
}

fn parse_cli(args: &[String]) -> Result<Cli, String> {
    let mut cli = Cli::default();
    if args.first().map(String::as_str) == Some("eval") {
        cli.eval_args = Some(args[1..].to_vec());
        return Ok(cli);
    }
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        match arg {
            "--help" | "-h" => {
                cli.help = true;
                index += 1;
            }
            "--continue" => {
                cli.continue_latest = true;
                index += 1;
            }
            "--tui" => {
                cli.force_tui = true;
                index += 1;
            }
            "--repl" => {
                cli.force_repl = true;
                index += 1;
            }
            "--accept" => {
                cli.accept = true;
                index += 1;
            }
            other if other.starts_with('-') => {
                return Err(format!("unknown option `{other}`"));
            }
            _ => {
                cli.task = Some(args[index..].join(" "));
                break;
            }
        }
    }
    Ok(cli)
}

fn install_cancel_handler() -> Arc<AtomicBool> {
    let cancel = Arc::new(AtomicBool::new(false));
    let handler_flag = Arc::clone(&cancel);
    if let Err(err) = ctrlc::set_handler(move || {
        handler_flag.store(true, Ordering::SeqCst);
    }) {
        eprintln!("warning: could not install Ctrl+C handler: {err}");
    }
    cancel
}

fn max_steps_from_env() -> Result<usize, String> {
    match std::env::var("RUY_MAX_STEPS") {
        Ok(value) if !value.trim().is_empty() => {
            let steps = value
                .trim()
                .parse::<usize>()
                .map_err(|_| format!("RUY_MAX_STEPS must be a positive integer, got `{value}`"))?;
            if steps == 0 {
                Err("RUY_MAX_STEPS must be at least 1".to_string())
            } else {
                Ok(steps)
            }
        }
        _ => Ok(agent::DEFAULT_MAX_STEPS),
    }
}

fn work_parent(settings: &Settings, prefix: &str) -> std::path::PathBuf {
    settings
        .ruy_home
        .join("work")
        .join(format!("{prefix}-{}", new_session_id()))
}

fn run_one_shot(task: &str, accept: bool, cancel: &AtomicBool) -> Result<ExitCode, String> {
    let settings = Settings::load().map_err(|err| err.to_string())?;
    let client = Client::new(settings.provider.clone()).map_err(|err| err.to_string())?;
    let max_steps = max_steps_from_env()?;
    let original = std::env::current_dir()
        .map_err(|err| format!("cannot read current directory: {err}"))?
        .canonicalize()
        .map_err(|err| format!("cannot resolve workspace: {err}"))?;
    let workspace = WorkingCopy::prepare(&original, &work_parent(&settings, "oneshot"))
        .map_err(|err| err.to_string())?;
    let artifacts_dir = settings
        .ruy_home
        .join("artifacts")
        .join(format!("oneshot-{}", new_session_id()));
    let mut toolbox =
        Toolbox::new(workspace.root(), &artifacts_dir, None).map_err(|err| err.to_string())?;
    let mut session = Session::in_memory(&original);

    let outcome = (|| -> Result<ExitCode, String> {
        let mut on_event = |event: AgentEvent| match event {
            AgentEvent::Trace(line) => eprintln!("{line}"),
            AgentEvent::TextDelta(delta) => {
                print!("{delta}");
                let _ = io::stdout().flush();
            }
            AgentEvent::ReasoningDelta(_) => {}
        };
        let result = agent::run_turn(
            &client,
            &mut session,
            &mut toolbox,
            task,
            max_steps,
            false,
            cancel,
            &mut on_event,
        )
        .map_err(|err| err.to_string())?;
        if result.stop_reason == StopReason::FinalAnswer {
            println!("{}", result.answer.as_deref().unwrap_or(""));
        }
        eprintln!("{}", agent::summary_line(&result));

        let changed = workspace.changed_files().map_err(|err| err.to_string())?;
        let mut exit = if result.stop_reason == StopReason::FinalAnswer {
            ExitCode::SUCCESS
        } else {
            eprintln!("error: stopped at step limit ({max_steps} steps) before a final answer");
            ExitCode::FAILURE
        };
        if !changed.is_empty() {
            let diff = workspace.diff().map_err(|err| err.to_string())?;
            eprintln!(
                "--- proposed changes ({} file(s)); original checkout untouched ---",
                changed.len()
            );
            eprintln!("{}", diff.trim_end());
            eprintln!("--- end diff ---");
            let mut apply = accept;
            if !apply && io::stdin().is_terminal() && io::stdout().is_terminal() {
                eprint!("Apply these changes to {}? [y/N] ", original.display());
                let _ = io::stderr().flush();
                let mut answer = String::new();
                if io::stdin().read_line(&mut answer).is_ok() {
                    let answer = answer.trim().to_ascii_lowercase();
                    apply = answer == "y" || answer == "yes";
                }
            }
            if apply {
                let files = workspace.accept().map_err(|err| err.to_string())?;
                eprintln!(
                    "[accepted {} file(s) into {}]",
                    files.len(),
                    original.display()
                );
            } else {
                eprintln!(
                    "[changes not applied; original checkout untouched — use `ruy` interactively to review, or pass --accept]"
                );
                exit = ExitCode::FAILURE;
            }
        }
        Ok(exit)
    })();

    toolbox.kill_all_jobs();
    workspace.delete();
    outcome
}

fn run_interactive_repl(
    continue_latest: bool,
    cancel: Arc<AtomicBool>,
    max_steps: usize,
) -> Result<ExitCode, String> {
    let settings = Settings::load().map_err(|err| err.to_string())?;
    let client = Client::new(settings.provider.clone()).map_err(|err| err.to_string())?;
    let original = std::env::current_dir()
        .map_err(|err| format!("cannot read current directory: {err}"))?
        .canonicalize()
        .map_err(|err| format!("cannot resolve workspace: {err}"))?;
    let sessions_root = settings.ruy_home.join("sessions");

    let mut session = if continue_latest {
        match Session::continue_latest(&sessions_root, &original).map_err(|err| err.to_string())? {
            Some(session) => {
                eprintln!(
                    "[resumed session {} · {} message(s)]",
                    session.id(),
                    session.messages().len()
                );
                if let Some(notice) = session.interrupted_notice() {
                    eprintln!("[note: previous turn was interrupted: {notice}]");
                }
                session
            }
            None => {
                eprintln!("[no saved session for this directory; starting a new one]");
                Session::create(&sessions_root, &original).map_err(|err| err.to_string())?
            }
        }
    } else {
        Session::create(&sessions_root, &original).map_err(|err| err.to_string())?
    };

    let mut workspace = WorkingCopy::prepare(&original, &work_parent(&settings, "repl"))
        .map_err(|err| err.to_string())?;
    let mut toolbox = Toolbox::new(
        workspace.root(),
        &settings.ruy_home.join("artifacts").join(session.id()),
        None,
    )?;

    let stdin = io::stdin();
    let tty = stdin.is_terminal();
    if tty {
        eprintln!(
            "ruy · {} · session {} · line mode · /new /help /quit",
            client.model(),
            session.id()
        );
        eprintln!("edits happen in a disposable copy; you review the diff before it lands");
    }

    let mut line = String::new();
    loop {
        if tty {
            print!("> ");
            let _ = io::stdout().flush();
        }
        line.clear();
        match stdin.read_line(&mut line) {
            Ok(0) => {
                if tty {
                    eprintln!();
                }
                break;
            }
            Ok(_) => {}
            Err(err) if err.kind() == io::ErrorKind::Interrupted => {
                cancel.store(false, Ordering::SeqCst);
                eprintln!();
                continue;
            }
            Err(err) => return Err(format!("cannot read input: {err}")),
        }

        if cancel.swap(false, Ordering::SeqCst) && line.trim().is_empty() {
            eprintln!();
            continue;
        }

        let input = line.trim();
        if input.is_empty() {
            continue;
        }
        match input {
            "/quit" | "/exit" => break,
            "/help" => {
                eprintln!(
                    "commands: /new start a fresh session, /help show help, /quit or /exit leave"
                );
                eprintln!(
                    "Ctrl+C cancels the active stream and tools; edits are reviewed before applying"
                );
                continue;
            }
            "/new" => {
                toolbox.kill_all_jobs();
                drop(toolbox);
                workspace.delete();
                session =
                    Session::create(&sessions_root, &original).map_err(|err| err.to_string())?;
                workspace = WorkingCopy::prepare(&original, &work_parent(&settings, "repl"))
                    .map_err(|err| err.to_string())?;
                toolbox = Toolbox::new(
                    workspace.root(),
                    &settings.ruy_home.join("artifacts").join(session.id()),
                    None,
                )?;
                eprintln!("[new session {}]", session.id());
                continue;
            }
            _ if input.starts_with('/') => {
                eprintln!("[unknown command: {input} (try /help)]");
                continue;
            }
            _ => {}
        }

        cancel.store(false, Ordering::SeqCst);
        let mut printed_text = false;
        let turn_result = {
            let mut on_event = |event: AgentEvent| match event {
                AgentEvent::TextDelta(delta) => {
                    printed_text = true;
                    print!("{delta}");
                    let _ = io::stdout().flush();
                }
                AgentEvent::ReasoningDelta(_) => {}
                AgentEvent::Trace(line) => eprintln!("{line}"),
            };
            agent::run_turn(
                &client,
                &mut session,
                &mut toolbox,
                input,
                max_steps,
                true,
                cancel.as_ref(),
                &mut on_event,
            )
        };

        match turn_result {
            Ok(result) => {
                if !result.streamed_text
                    && let Some(answer) = &result.answer
                {
                    println!("{answer}");
                }
                if printed_text {
                    println!();
                }
                eprintln!("{}", agent::summary_line(&result));
                review_changes(&workspace, &mut toolbox, &stdin)?;
            }
            Err(AgentError::Cancelled) => {
                if printed_text {
                    println!();
                }
                eprintln!("[cancelled]");
            }
            Err(err) => {
                if printed_text {
                    println!();
                }
                eprintln!("error: {err}");
            }
        }
        cancel.store(false, Ordering::SeqCst);
    }

    toolbox.kill_all_jobs();
    drop(toolbox);
    workspace.delete();
    Ok(ExitCode::SUCCESS)
}

fn review_changes(
    workspace: &WorkingCopy,
    toolbox: &mut Toolbox,
    stdin: &io::Stdin,
) -> Result<(), String> {
    let changed = workspace.changed_files().map_err(|err| err.to_string())?;
    if changed.is_empty() {
        return Ok(());
    }
    let diff = workspace.diff().map_err(|err| err.to_string())?;
    eprintln!(
        "--- proposed changes ({} file(s)); original checkout untouched ---",
        changed.len()
    );
    eprintln!("{}", diff.trim_end());
    eprintln!("--- end diff ---");
    eprint!(
        "Apply changes to {}? [y/N] ",
        workspace.original().display()
    );
    let _ = io::stderr().flush();
    let mut answer = String::new();
    let apply = match stdin.read_line(&mut answer) {
        Ok(n) if n > 0 => {
            let answer = answer.trim().to_ascii_lowercase();
            answer == "y" || answer == "yes"
        }
        _ => false,
    };
    toolbox.kill_all_jobs();
    if apply {
        let files = workspace.accept().map_err(|err| err.to_string())?;
        eprintln!(
            "[accepted {} file(s) into {}]",
            files.len(),
            workspace.original().display()
        );
    } else {
        workspace.reset().map_err(|err| err.to_string())?;
        eprintln!("[discarded changes]");
    }
    Ok(())
}

fn print_help() {
    println!(
        "ruy {} — local terminal coding agent",
        env!("CARGO_PKG_VERSION")
    );
    println!();
    println!("usage:");
    println!("  ruy                         interactive TUI (or line REPL when piped)");
    println!("  ruy --continue              resume the latest session for this directory");
    println!("  ruy --tui | --repl          force TUI or line REPL mode");
    println!("  ruy \"<task>\"                one-shot task in a disposable working copy");
    println!("  ruy --accept \"<task>\"       apply one-shot changes without prompting");
    println!("  ruy eval run --suite dev    run dev patch tasks and write baseline records");
    println!("  ruy --help                  show this help");
    println!();
    println!("Interactive commands: /help, /new, /quit. Ctrl+C cancels; edits stay in a");
    println!("disposable copy and require explicit accept (diff review in TUI/REPL).");
    println!("Env: OPENCODE_API_KEY, RUY_HOME, RUY_MODEL, RUY_BASE_URL, RUY_MAX_STEPS,");
    println!("     RUY_REASONING_EFFORT, RUY_CONTEXT_WINDOW, RUY_MAX_OUTPUT_TOKENS,");
    println!("     RUY_BUDGET_USD, RUY_STREAM_IDLE_TIMEOUT_MS");
    println!("Settings: ~/.ruy/settings.json (environment variables override the file)");
}

#[allow(dead_code)]
fn summary_line_for_tests(result: &RunResult) -> String {
    agent::summary_line(result)
}
