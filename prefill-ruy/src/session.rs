//! Append-only JSONL session store and conversation history.

use std::collections::HashSet;
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::model::{ChatMessage, new_session_id};

pub const SESSION_VERSION: u32 = 1;

#[derive(Debug)]
pub enum SessionError {
    Io(std::io::Error),
    Json(serde_json::Error),
    Invalid(String),
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SessionError::Io(err) => write!(f, "session file error: {err}"),
            SessionError::Json(err) => write!(f, "session JSON error: {err}"),
            SessionError::Invalid(message) => write!(f, "invalid session: {message}"),
        }
    }
}

impl std::error::Error for SessionError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            SessionError::Io(err) => Some(err),
            SessionError::Json(err) => Some(err),
            SessionError::Invalid(_) => None,
        }
    }
}

impl From<std::io::Error> for SessionError {
    fn from(err: std::io::Error) -> Self {
        SessionError::Io(err)
    }
}

impl From<serde_json::Error> for SessionError {
    fn from(err: serde_json::Error) -> Self {
        SessionError::Json(err)
    }
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum SessionRecord {
    Header {
        version: u32,
        id: String,
        cwd: String,
        created_at_ms: u64,
    },
    Entry {
        id: String,
        #[serde(rename = "parentId")]
        parent_id: Option<String>,
        timestamp_ms: u64,
        kind: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        message: Option<ChatMessage>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        reason: Option<String>,
    },
}

/// One conversation session, optionally backed by an append-only JSONL file.
pub struct Session {
    id: String,
    cwd: PathBuf,
    path: Option<PathBuf>,
    file: Option<File>,
    messages: Vec<ChatMessage>,
    last_entry_id: Option<String>,
    next_seq: u64,
    interrupted_notice: Option<String>,
}

impl Session {
    /// Ephemeral session for one-shot runs and evals (nothing written to disk).
    pub fn in_memory(cwd: &Path) -> Self {
        Self {
            id: new_session_id(),
            cwd: cwd.to_path_buf(),
            path: None,
            file: None,
            messages: Vec::new(),
            last_entry_id: None,
            next_seq: 0,
            interrupted_notice: None,
        }
    }

    /// Create a new persistent session under `<sessions_root>/<project>/<id>.jsonl`.
    pub fn create(sessions_root: &Path, cwd: &Path) -> Result<Self, SessionError> {
        let id = new_session_id();
        let dir = sessions_root.join(project_dir_name(cwd));
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&dir)?;
        let path = dir.join(format!("{id}.jsonl"));
        let mut file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&path)?;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;

        let created_at_ms = now_ms();
        let header = SessionRecord::Header {
            version: SESSION_VERSION,
            id: id.clone(),
            cwd: cwd.to_string_lossy().to_string(),
            created_at_ms,
        };
        write_line(&mut file, &header)?;
        Ok(Self {
            id,
            cwd: cwd.to_path_buf(),
            path: Some(path),
            file: Some(file),
            messages: Vec::new(),
            last_entry_id: None,
            next_seq: 0,
            interrupted_notice: None,
        })
    }

    /// Load the most recently created session for `cwd`, if one exists.
    pub fn continue_latest(sessions_root: &Path, cwd: &Path) -> Result<Option<Self>, SessionError> {
        let dir = sessions_root.join(project_dir_name(cwd));
        if !dir.is_dir() {
            return Ok(None);
        }
        let mut best: Option<(u64, String, PathBuf)> = None;
        for entry in fs::read_dir(&dir)? {
            let Ok(entry) = entry else {
                continue;
            };
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("jsonl") {
                continue;
            }
            let Some((id, header_cwd, created_at_ms)) = read_header(&path) else {
                continue;
            };
            if header_cwd.as_str() != cwd.to_string_lossy().as_ref() {
                continue;
            }
            let replace = match &best {
                None => true,
                Some((best_ms, best_id, _)) => {
                    created_at_ms > *best_ms || (created_at_ms == *best_ms && id > *best_id)
                }
            };
            if replace {
                best = Some((created_at_ms, id, path));
            }
        }
        match best {
            Some((_, _, path)) => Ok(Some(Self::load(&path)?)),
            None => Ok(None),
        }
    }

    fn load(path: &Path) -> Result<Self, SessionError> {
        let bytes = fs::read(path)?;
        let mut header: Option<(String, String, u64)> = None;
        let mut messages = Vec::new();
        let mut interrupted_notice = None;
        let mut last_entry_id = None;
        let mut next_seq = 0u64;
        let mut valid_prefix = 0usize;
        let mut truncated_tail = false;

        for chunk in bytes.split_inclusive(|byte| *byte == b'\n') {
            if !chunk.ends_with(b"\n") {
                truncated_tail = true;
                break;
            }
            let line_bytes = &chunk[..chunk.len() - 1];
            let line_bytes = line_bytes.strip_suffix(b"\r").unwrap_or(line_bytes);
            if line_bytes.iter().all(u8::is_ascii_whitespace) {
                valid_prefix += chunk.len();
                continue;
            }
            let parsed = std::str::from_utf8(line_bytes)
                .ok()
                .and_then(|line| serde_json::from_str::<SessionRecord>(line).ok());
            let Some(record) = parsed else {
                truncated_tail = true;
                break;
            };
            match record {
                SessionRecord::Header {
                    version,
                    id,
                    cwd,
                    created_at_ms,
                } => {
                    if header.is_some() {
                        return Err(SessionError::Invalid(format!(
                            "duplicate header in {}",
                            path.display()
                        )));
                    }
                    if version != SESSION_VERSION {
                        return Err(SessionError::Invalid(format!(
                            "unsupported session version {version} in {}",
                            path.display()
                        )));
                    }
                    header = Some((id, cwd, created_at_ms));
                }
                SessionRecord::Entry {
                    id,
                    kind,
                    message,
                    reason,
                    ..
                } => {
                    if header.is_none() {
                        return Err(SessionError::Invalid(format!(
                            "session entry before header in {}",
                            path.display()
                        )));
                    }
                    if let Some(seq) = id.strip_prefix('e').and_then(|n| n.parse::<u64>().ok()) {
                        next_seq = next_seq.max(seq);
                    }
                    last_entry_id = Some(id);
                    match kind.as_str() {
                        "message" => {
                            let message = message.ok_or_else(|| {
                                SessionError::Invalid("message entry without message".to_string())
                            })?;
                            messages.push(message);
                        }
                        "interrupted" => {
                            if let Some(reason) = reason {
                                interrupted_notice = Some(reason);
                            }
                        }
                        _ => {}
                    }
                }
            }
            valid_prefix += chunk.len();
        }

        let Some((id, cwd, _)) = header else {
            return Err(SessionError::Invalid(format!(
                "session file `{}` has no valid header",
                path.display()
            )));
        };

        if truncated_tail {
            let file = OpenOptions::new().write(true).open(path)?;
            file.set_len(valid_prefix as u64)?;
        }
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
        let file = OpenOptions::new().append(true).mode(0o600).open(path)?;

        let mut session = Self {
            id,
            cwd: PathBuf::from(cwd),
            path: Some(path.to_path_buf()),
            file: Some(file),
            messages,
            last_entry_id,
            next_seq,
            interrupted_notice,
        };

        if truncated_tail {
            session.append_interrupted("truncated trailing entry dropped")?;
        }
        let missing = missing_trailing_tool_ids(&session.messages);
        if !missing.is_empty() {
            for tool_call_id in missing {
                session.append_message(ChatMessage::tool(
                    tool_call_id,
                    "error: interrupted before tool result was recorded",
                ))?;
            }
            session.append_interrupted("missing tool results after interruption")?;
        }
        Ok(session)
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn cwd(&self) -> &Path {
        &self.cwd
    }

    pub fn path(&self) -> Option<&Path> {
        self.path.as_deref()
    }

    pub fn messages(&self) -> &[ChatMessage] {
        &self.messages
    }

    pub fn interrupted_notice(&self) -> Option<&str> {
        self.interrupted_notice.as_deref()
    }

    /// Append one message to history and (if persistent) flush it to JSONL.
    pub fn append_message(&mut self, message: ChatMessage) -> Result<(), SessionError> {
        self.write_entry("message", Some(&message), None)?;
        self.messages.push(message);
        Ok(())
    }

    fn append_interrupted(&mut self, reason: &str) -> Result<(), SessionError> {
        self.write_entry("interrupted", None, Some(reason))?;
        self.interrupted_notice = Some(reason.to_string());
        Ok(())
    }

    fn write_entry(
        &mut self,
        kind: &str,
        message: Option<&ChatMessage>,
        reason: Option<&str>,
    ) -> Result<(), SessionError> {
        let id = format!("e{}", self.next_seq + 1);
        let record = SessionRecord::Entry {
            id: id.clone(),
            parent_id: self.last_entry_id.clone(),
            timestamp_ms: now_ms(),
            kind: kind.to_string(),
            message: message.cloned(),
            reason: reason.map(str::to_string),
        };
        if let Some(file) = &mut self.file {
            write_line(file, &record)?;
        }
        self.next_seq += 1;
        self.last_entry_id = Some(id);
        Ok(())
    }
}

fn write_line(file: &mut File, record: &SessionRecord) -> Result<(), SessionError> {
    let mut line = serde_json::to_string(record)?;
    line.push('\n');
    file.write_all(line.as_bytes())?;
    file.flush()?;
    file.sync_data()?;
    Ok(())
}

fn read_header(path: &Path) -> Option<(String, String, u64)> {
    let bytes = fs::read(path).ok()?;
    let first_end = bytes
        .iter()
        .position(|byte| *byte == b'\n')
        .unwrap_or(bytes.len());
    let line = std::str::from_utf8(&bytes[..first_end])
        .ok()?
        .trim_end_matches('\r');
    match serde_json::from_str::<SessionRecord>(line).ok()? {
        SessionRecord::Header {
            id,
            cwd,
            created_at_ms,
            ..
        } => Some((id, cwd, created_at_ms)),
        SessionRecord::Entry { .. } => None,
    }
}

/// IDs of tool calls in a trailing assistant `tool_calls` message that have no
/// matching tool result yet (crash between the model reply and tool results).
fn missing_trailing_tool_ids(messages: &[ChatMessage]) -> Vec<String> {
    let Some(last_idx) = messages.iter().rposition(|message| {
        message.role == "assistant"
            && message
                .tool_calls
                .as_ref()
                .is_some_and(|calls| !calls.is_empty())
    }) else {
        return Vec::new();
    };
    if messages[last_idx + 1..]
        .iter()
        .any(|message| message.role != "tool")
    {
        return Vec::new();
    }
    let Some(calls) = messages[last_idx].tool_calls.as_ref() else {
        return Vec::new();
    };
    let answered: HashSet<&str> = messages[last_idx + 1..]
        .iter()
        .filter_map(|message| message.tool_call_id.as_deref())
        .collect();
    calls
        .iter()
        .filter(|call| !answered.contains(call.id.as_str()))
        .map(|call| call.id.clone())
        .collect()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

fn project_dir_name(cwd: &Path) -> String {
    let base = cwd
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("project");
    let sanitized: String = base
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '-'
            }
        })
        .take(32)
        .collect();
    let base = if sanitized.is_empty() {
        "project".to_string()
    } else {
        sanitized
    };
    format!("{base}-{:016x}", fnv1a(cwd.to_string_lossy().as_bytes()))
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}
