//! Toolbox for the workspace working copy: file reads/edits, regex search,
//! glob, commands and background jobs. All paths stay inside the copy.

use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use globset::Glob;
use ignore::WalkBuilder;
use regex::RegexBuilder;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::json;

use crate::model::{FunctionDefinition, ToolDefinition};

const SKIP_DIRS: [&str; 3] = [".git", "target", "node_modules"];

const MAX_LIST_FILES: usize = 200;
const MAX_READ_SOURCE_BYTES: usize = 1024 * 1024;
const MAX_READ_OUTPUT_BYTES: usize = 32 * 1024;
const MAX_READ_LINES: usize = 400;
const MAX_GREP_MATCHES: usize = 50;
const MAX_SEARCH_FILES: usize = 500;
const MAX_SEARCH_FILE_BYTES: usize = 256 * 1024;
const MAX_MATCH_LINE_CHARS: usize = 200;
const MAX_WRITE_BYTES: usize = 1024 * 1024;
const MAX_GLOB_RESULTS: usize = 200;
const MAX_BASH_OUTPUT_BYTES: usize = 16 * 1024;
const MAX_BASH_OUTPUT_LINES: usize = 200;
const MAX_JOB_OUTPUT_BYTES: usize = 8 * 1024;
const MAX_JOB_OUTPUT_LINES: usize = 80;
const DEFAULT_BASH_TIMEOUT_SECS: u64 = 60;
const MAX_BASH_TIMEOUT_SECS: u64 = 300;
const DEFAULT_WAIT_TIMEOUT_SECS: u64 = 30;

/// Tool schemas in the provider's function-calling format.
pub fn definitions() -> Vec<ToolDefinition> {
    vec![
        tool(
            "list_files",
            format!(
                "List files in the workspace (at most {MAX_LIST_FILES}), respecting .gitignore and skipping .git, target and node_modules."
            ),
            json!({
                "type": "object",
                "properties": { "path": { "type": "string", "description": "Optional directory relative to the workspace root." } },
                "additionalProperties": false
            }),
        ),
        tool(
            "read_file",
            format!(
                "Read a UTF-8 text file in the workspace. Optional 1-based line offset and line limit (max {MAX_READ_LINES} lines, {MAX_READ_OUTPUT_BYTES} bytes per call)."
            ),
            json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "File path relative to the workspace root." },
                    "offset": { "type": "integer", "minimum": 1, "description": "1-based first line to return." },
                    "limit": { "type": "integer", "minimum": 1, "maximum": MAX_READ_LINES, "description": "Maximum number of lines to return." }
                },
                "required": ["path"],
                "additionalProperties": false
            }),
        ),
        tool(
            "grep",
            format!(
                "Search workspace files line by line with a Rust regex, respecting .gitignore. Returns up to {MAX_GREP_MATCHES} path:line matches."
            ),
            json!({
                "type": "object",
                "properties": {
                    "pattern": { "type": "string", "description": "Rust regex pattern; use (?i) for case-insensitive matching." },
                    "path": { "type": "string", "description": "Optional file or directory relative to the workspace root." },
                    "ignore_case": { "type": "boolean", "description": "Case-insensitive regex search (default false)." }
                },
                "required": ["pattern"],
                "additionalProperties": false
            }),
        ),
        tool(
            "glob",
            format!(
                "Find workspace files matching a glob pattern (e.g. **/*.rs or src/*.rs), respecting .gitignore. Returns up to {MAX_GLOB_RESULTS} paths."
            ),
            json!({
                "type": "object",
                "properties": {
                    "pattern": { "type": "string", "description": "Glob pattern matched against workspace-relative paths." },
                    "path": { "type": "string", "description": "Optional directory relative to the workspace root to search under." }
                },
                "required": ["pattern"],
                "additionalProperties": false
            }),
        ),
        tool(
            "write_file",
            "Create or overwrite a file in the workspace working copy (max 1 MiB). Parent directories are created.",
            json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "File path relative to the workspace root." },
                    "content": { "type": "string", "description": "Complete new file contents." }
                },
                "required": ["path", "content"],
                "additionalProperties": false
            }),
        ),
        tool(
            "edit_file",
            "Replace an exact string in a workspace file. Fails if old_string is missing or matches more than once unless replace_all is true.",
            json!({
                "type": "object",
                "properties": {
                    "path": { "type": "string", "description": "File path relative to the workspace root." },
                    "old_string": { "type": "string", "description": "Exact text to replace (must be non-empty)." },
                    "new_string": { "type": "string", "description": "Replacement text." },
                    "replace_all": { "type": "boolean", "description": "Replace every occurrence (default false)." }
                },
                "required": ["path", "old_string", "new_string"],
                "additionalProperties": false
            }),
        ),
        tool(
            "bash",
            "Run a shell command in the workspace working copy and wait up to timeout_seconds (default 60, max 300). Returns exit status, elapsed time, bounded tail output and the full log path.",
            json!({
                "type": "object",
                "properties": {
                    "command": { "type": "string", "description": "Command line run with /bin/sh -c." },
                    "workdir": { "type": "string", "description": "Optional working directory relative to the workspace root." },
                    "timeout_seconds": { "type": "integer", "minimum": 1, "maximum": MAX_BASH_TIMEOUT_SECS, "description": "Timeout before the process group is killed (default 60)." }
                },
                "required": ["command"],
                "additionalProperties": false
            }),
        ),
        tool(
            "bash_start",
            "Start a background shell command (dev server, long build). Returns a job id and log path; continue working and use bash_output, bash_wait or bash_kill.",
            json!({
                "type": "object",
                "properties": {
                    "command": { "type": "string", "description": "Command line run with /bin/sh -c." },
                    "workdir": { "type": "string", "description": "Optional working directory relative to the workspace root." }
                },
                "required": ["command"],
                "additionalProperties": false
            }),
        ),
        tool(
            "bash_output",
            "Show the status and bounded log tail of a background job.",
            json!({
                "type": "object",
                "properties": { "job_id": { "type": "string", "description": "Job id returned by bash_start." } },
                "required": ["job_id"],
                "additionalProperties": false
            }),
        ),
        tool(
            "bash_wait",
            "Wait for a background job to exit (default timeout 30 s, max 300 s) and return its status and bounded log tail.",
            json!({
                "type": "object",
                "properties": {
                    "job_id": { "type": "string", "description": "Job id returned by bash_start." },
                    "timeout_seconds": { "type": "integer", "minimum": 1, "maximum": MAX_BASH_TIMEOUT_SECS, "description": "How long to wait (default 30)." }
                },
                "required": ["job_id"],
                "additionalProperties": false
            }),
        ),
        tool(
            "bash_kill",
            "Kill a background job's process group and return its final status and bounded log tail.",
            json!({
                "type": "object",
                "properties": { "job_id": { "type": "string", "description": "Job id returned by bash_start." } },
                "required": ["job_id"],
                "additionalProperties": false
            }),
        ),
    ]
}

fn tool(
    name: &str,
    description: impl Into<String>,
    parameters: serde_json::Value,
) -> ToolDefinition {
    ToolDefinition {
        kind: "function".to_string(),
        function: FunctionDefinition {
            name: name.to_string(),
            description: description.into(),
            parameters,
        },
    }
}

struct BackgroundJob {
    id: String,
    child: Child,
    pid: u32,
    log_path: PathBuf,
    command: String,
    started: Instant,
    exit: Option<String>,
}

impl BackgroundJob {
    fn refresh(&mut self) -> Result<String, String> {
        if let Some(exit) = &self.exit {
            return Ok(exit.clone());
        }
        match self.child.try_wait() {
            Ok(Some(status)) => {
                let description = format_status(&status);
                self.exit = Some(description.clone());
                Ok(description)
            }
            Ok(None) => Ok("running".to_string()),
            Err(err) => Err(format!("cannot check job {}: {err}", self.id)),
        }
    }
}

/// Owns the working-copy root, artifacts directory and background jobs.
pub struct Toolbox {
    root: PathBuf,
    artifacts_dir: PathBuf,
    allowed_files: Option<HashSet<String>>,
    jobs: Vec<BackgroundJob>,
    next_job_id: u64,
    next_log_id: u64,
}

impl Toolbox {
    pub fn new(
        root: &Path,
        artifacts_dir: &Path,
        allowed_files: Option<Vec<String>>,
    ) -> Result<Self, String> {
        let root = root
            .canonicalize()
            .map_err(|err| format!("cannot canonicalize workspace `{}`: {err}", root.display()))?;
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(artifacts_dir)
            .map_err(|err| format!("cannot create artifacts dir: {err}"))?;
        Ok(Self {
            root,
            artifacts_dir: artifacts_dir.to_path_buf(),
            allowed_files: allowed_files
                .map(|files| files.into_iter().map(|file| normalize_rel(&file)).collect()),
            jobs: Vec::new(),
            next_job_id: 0,
            next_log_id: 0,
        })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn execute(
        &mut self,
        name: &str,
        arguments: &str,
        cancel: &AtomicBool,
    ) -> Result<String, String> {
        match name {
            "list_files" => {
                let args: ListFilesArgs = parse_args(arguments)?;
                list_files(&self.root, args.path.as_deref())
            }
            "read_file" => {
                let args: ReadFileArgs = parse_args(arguments)?;
                read_file(&self.root, &args.path, args.offset, args.limit)
            }
            "grep" => {
                let args: GrepArgs = parse_args(arguments)?;
                grep(
                    &self.root,
                    &args.pattern,
                    args.path.as_deref(),
                    args.ignore_case.unwrap_or(false),
                )
            }
            "glob" => {
                let args: GlobArgs = parse_args(arguments)?;
                glob(&self.root, &args.pattern, args.path.as_deref())
            }
            "write_file" => {
                let args: WriteFileArgs = parse_args(arguments)?;
                let (path, rel) = resolve_for_write(&self.root, &args.path)?;
                self.check_allowed(&rel)?;
                if args.content.len() > MAX_WRITE_BYTES {
                    return Err(format!(
                        "content is {} bytes; the write limit is {MAX_WRITE_BYTES} bytes",
                        args.content.len()
                    ));
                }
                let existed = path.exists();
                if path.is_dir() {
                    return Err(format!("`{rel}` is a directory"));
                }
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)
                        .map_err(|err| format!("cannot create parent of `{rel}`: {err}"))?;
                }
                fs::write(&path, args.content.as_bytes())
                    .map_err(|err| format!("cannot write `{rel}`: {err}"))?;
                Ok(format!(
                    "{} `{rel}` ({} bytes)",
                    if existed { "overwrote" } else { "created" },
                    args.content.len()
                ))
            }
            "edit_file" => {
                let args: EditFileArgs = parse_args(arguments)?;
                self.edit_file(&args)
            }
            "bash" => {
                let args: BashArgs = parse_args(arguments)?;
                self.run_bash(args, cancel)
            }
            "bash_start" => {
                let args: BashStartArgs = parse_args(arguments)?;
                self.start_background(args)
            }
            "bash_output" => {
                let args: JobArgs = parse_args(arguments)?;
                self.job_output(&args.job_id)
            }
            "bash_wait" => {
                let args: JobWaitArgs = parse_args(arguments)?;
                self.job_wait(&args.job_id, args.timeout_seconds)
            }
            "bash_kill" => {
                let args: JobArgs = parse_args(arguments)?;
                self.job_kill(&args.job_id)
            }
            other => Err(format!("unknown tool: {other}")),
        }
    }

    fn check_allowed(&self, rel: &str) -> Result<(), String> {
        if let Some(allowed) = &self.allowed_files
            && !allowed.contains(rel)
        {
            let list: Vec<&str> = allowed.iter().map(String::as_str).collect();
            return Err(format!(
                "editing `{rel}` is not allowed for this task; allowed_files: {}",
                list.join(", ")
            ));
        }
        Ok(())
    }

    fn edit_file(&mut self, args: &EditFileArgs) -> Result<String, String> {
        let path = resolve_existing(&self.root, &args.path)?;
        let rel = relative_display(&self.root, &path);
        self.check_allowed(&rel)?;
        if !path.is_file() {
            return Err(format!("not a file: `{}`", args.path));
        }
        if args.old_string.is_empty() {
            return Err("old_string must not be empty".to_string());
        }
        let bytes = fs::read(&path).map_err(|err| format!("cannot read `{rel}`: {err}"))?;
        if bytes.len() > MAX_WRITE_BYTES {
            return Err(format!(
                "`{rel}` is larger than the edit limit ({MAX_WRITE_BYTES} bytes)"
            ));
        }
        let text =
            String::from_utf8(bytes).map_err(|err| format!("`{rel}` is not valid UTF-8: {err}"))?;
        let count = text.matches(&args.old_string).count();
        if count == 0 {
            return Err(format!(
                "old_string not found in `{rel}`; re-read the file and use an exact snippet"
            ));
        }
        if count > 1 && !args.replace_all {
            return Err(format!(
                "old_string matches {count} times in `{rel}`; provide more surrounding context or set replace_all to true"
            ));
        }
        let updated = if args.replace_all {
            text.replacen(&args.old_string, &args.new_string, count)
        } else {
            text.replacen(&args.old_string, &args.new_string, 1)
        };
        if updated.len() > MAX_WRITE_BYTES {
            return Err(format!(
                "edited file would exceed the {MAX_WRITE_BYTES} byte write limit"
            ));
        }
        fs::write(&path, updated.as_bytes())
            .map_err(|err| format!("cannot write `{rel}`: {err}"))?;
        Ok(format!(
            "replaced {count} occurrence{} in `{rel}`",
            if count == 1 { "" } else { "s" }
        ))
    }

    fn run_bash(&mut self, args: BashArgs, cancel: &AtomicBool) -> Result<String, String> {
        if args.command.trim().is_empty() {
            return Err("command must not be empty".to_string());
        }
        let workdir = resolve_dir(&self.root, args.workdir.as_deref())?;
        let timeout_secs = args
            .timeout_seconds
            .unwrap_or(DEFAULT_BASH_TIMEOUT_SECS)
            .clamp(1, MAX_BASH_TIMEOUT_SECS);
        let timeout = Duration::from_secs(timeout_secs);
        let log_path = self.new_log_path()?;
        let log_file = create_private_log(&log_path)?;
        let stderr_file = log_file
            .try_clone()
            .map_err(|err| format!("cannot clone log handle: {err}"))?;

        let mut command = shell_command(&args.command, &workdir);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::from(log_file))
            .stderr(Stdio::from(stderr_file));
        let mut child = command
            .spawn()
            .map_err(|err| format!("failed to start command: {err}"))?;
        let pid = child.id();
        let started = Instant::now();
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => {
                    if cancel.load(Ordering::Relaxed) {
                        kill_group(pid);
                        let _ = child.wait();
                        let (tail, _) = read_log_bounded(
                            &log_path,
                            MAX_BASH_OUTPUT_BYTES,
                            MAX_BASH_OUTPUT_LINES,
                        );
                        return Err(format!(
                            "command cancelled by user\n{tail}\n[full log: {}]",
                            log_path.display()
                        ));
                    }
                    if started.elapsed() >= timeout {
                        timed_out = true;
                        kill_group(pid);
                        break child
                            .wait()
                            .map_err(|err| format!("cannot reap timed-out command: {err}"))?;
                    }
                    thread::sleep(Duration::from_millis(20));
                }
                Err(err) => return Err(format!("cannot wait for command: {err}")),
            }
        };
        let elapsed_ms = started.elapsed().as_millis();
        let (output, truncated) =
            read_log_bounded(&log_path, MAX_BASH_OUTPUT_BYTES, MAX_BASH_OUTPUT_LINES);
        Ok(format_command_result(
            &args.command,
            &status,
            elapsed_ms,
            &output,
            truncated,
            &log_path,
            timed_out,
        ))
    }

    fn start_background(&mut self, args: BashStartArgs) -> Result<String, String> {
        if args.command.trim().is_empty() {
            return Err("command must not be empty".to_string());
        }
        let workdir = resolve_dir(&self.root, args.workdir.as_deref())?;
        let log_path = self.new_log_path()?;
        let log_file = create_private_log(&log_path)?;
        let stderr_file = log_file
            .try_clone()
            .map_err(|err| format!("cannot clone log handle: {err}"))?;

        let mut command = shell_command(&args.command, &workdir);
        command
            .stdin(Stdio::null())
            .stdout(Stdio::from(log_file))
            .stderr(Stdio::from(stderr_file));
        let child = command
            .spawn()
            .map_err(|err| format!("failed to start background command: {err}"))?;

        self.next_job_id += 1;
        let id = format!("job-{}", self.next_job_id);
        let pid = child.id();
        self.jobs.push(BackgroundJob {
            id: id.clone(),
            child,
            pid,
            log_path: log_path.clone(),
            command: args.command,
            started: Instant::now(),
            exit: None,
        });
        Ok(format!(
            "{id} started (pid {pid})\nlog: {}",
            log_path.display()
        ))
    }

    fn job_output(&mut self, job_id: &str) -> Result<String, String> {
        let (status, log_path, elapsed, command) = {
            let job = self.find_job_mut(job_id)?;
            let status = job.refresh()?;
            (
                status,
                job.log_path.clone(),
                job.started.elapsed(),
                job.command.clone(),
            )
        };
        let (tail, truncated) =
            read_log_bounded(&log_path, MAX_JOB_OUTPUT_BYTES, MAX_JOB_OUTPUT_LINES);
        Ok(format_job_view(
            job_id, &command, &status, elapsed, &tail, truncated, &log_path, false,
        ))
    }

    fn job_wait(&mut self, job_id: &str, timeout_seconds: Option<u64>) -> Result<String, String> {
        let timeout_secs = timeout_seconds
            .unwrap_or(DEFAULT_WAIT_TIMEOUT_SECS)
            .clamp(1, MAX_BASH_TIMEOUT_SECS);
        let started = Instant::now();
        let mut timed_out = false;
        let (status, log_path, elapsed, command) = loop {
            let exit = {
                let job = self.find_job_mut(job_id)?;
                job.refresh()?
            };
            let job = self.find_job_mut(job_id)?;
            if exit != "running" {
                break (
                    exit,
                    job.log_path.clone(),
                    job.started.elapsed(),
                    job.command.clone(),
                );
            }
            if started.elapsed() >= Duration::from_secs(timeout_secs) {
                timed_out = true;
                break (
                    "running".to_string(),
                    job.log_path.clone(),
                    job.started.elapsed(),
                    job.command.clone(),
                );
            }
            thread::sleep(Duration::from_millis(50));
        };
        let (tail, truncated) =
            read_log_bounded(&log_path, MAX_JOB_OUTPUT_BYTES, MAX_JOB_OUTPUT_LINES);
        Ok(format_job_view(
            job_id, &command, &status, elapsed, &tail, truncated, &log_path, timed_out,
        ))
    }

    fn job_kill(&mut self, job_id: &str) -> Result<String, String> {
        let (status, log_path, elapsed, command) = {
            let job = self.find_job_mut(job_id)?;
            let status = job.refresh()?;
            if status == "running" {
                kill_group(job.pid);
                let waited = job
                    .child
                    .wait()
                    .map_err(|err| format!("cannot reap job {job_id}: {err}"))?;
                job.exit = Some(format!("{} (killed)", format_status(&waited)));
            }
            (
                job.exit.clone().unwrap_or_else(|| "killed".to_string()),
                job.log_path.clone(),
                job.started.elapsed(),
                job.command.clone(),
            )
        };
        let (tail, truncated) =
            read_log_bounded(&log_path, MAX_JOB_OUTPUT_BYTES, MAX_JOB_OUTPUT_LINES);
        Ok(format_job_view(
            job_id, &command, &status, elapsed, &tail, truncated, &log_path, false,
        ))
    }

    fn find_job_mut(&mut self, job_id: &str) -> Result<&mut BackgroundJob, String> {
        self.jobs
            .iter_mut()
            .find(|job| job.id == job_id)
            .ok_or_else(|| format!("unknown job id `{job_id}`"))
    }

    fn new_log_path(&mut self) -> Result<PathBuf, String> {
        self.next_log_id += 1;
        Ok(self
            .artifacts_dir
            .join(format!("cmd-{:04}.log", self.next_log_id)))
    }

    /// Kill every running background process group (called on cancel/drop).
    pub fn kill_all_jobs(&mut self) {
        for job in &mut self.jobs {
            if job.exit.is_none() {
                kill_group(job.pid);
                let waited = job.child.wait();
                job.exit = Some(match waited {
                    Ok(status) => format!("{} (killed)", format_status(&status)),
                    Err(_) => "killed".to_string(),
                });
            }
        }
    }
}

impl Drop for Toolbox {
    fn drop(&mut self) {
        self.kill_all_jobs();
    }
}

fn shell_command(command: &str, workdir: &Path) -> Command {
    let mut cmd = Command::new("/bin/sh");
    cmd.arg("-c")
        .arg(command)
        .current_dir(workdir)
        .env("CI", "1")
        .env("NO_COLOR", "1")
        .env("PAGER", "cat")
        .env("GIT_PAGER", "cat")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("TERM", "dumb");
    cmd.process_group(0);
    cmd
}

fn kill_group(pid: u32) {
    unsafe {
        libc::kill(-(pid as i32), libc::SIGKILL);
    }
}

fn format_status(status: &std::process::ExitStatus) -> String {
    if let Some(code) = status.code() {
        format!("exit code {code}")
    } else if let Some(signal) = status.signal() {
        format!("killed by signal {signal}")
    } else {
        "finished".to_string()
    }
}

fn format_command_result(
    command: &str,
    status: &std::process::ExitStatus,
    elapsed_ms: u128,
    output: &str,
    truncated: bool,
    log_path: &Path,
    timed_out: bool,
) -> String {
    let mut text = format!(
        "command: {}\nstatus: {}{}\nelapsed: {:.2}s\n",
        command,
        format_status(status),
        if timed_out {
            " (timed out; process group killed)"
        } else {
            ""
        },
        elapsed_ms as f64 / 1000.0
    );
    if truncated {
        text.push_str("[output truncated; showing bounded tail]\n");
    }
    if !output.is_empty() {
        text.push_str(output);
        if !output.ends_with('\n') {
            text.push('\n');
        }
    }
    text.push_str(&format!("[full log: {}]", log_path.display()));
    text
}

#[allow(clippy::too_many_arguments)]
fn format_job_view(
    job_id: &str,
    command: &str,
    status: &str,
    elapsed: Duration,
    tail: &str,
    truncated: bool,
    log_path: &Path,
    timed_out: bool,
) -> String {
    let mut text = format!(
        "{job_id} command: {command}\nstatus: {status}\nelapsed: {:.2}s\n",
        elapsed.as_secs_f64()
    );
    if timed_out {
        text.push_str("[wait timed out; job is still running]\n");
    }
    if truncated {
        text.push_str("[output truncated; showing bounded tail]\n");
    }
    if !tail.is_empty() {
        text.push_str(tail);
        if !tail.ends_with('\n') {
            text.push('\n');
        }
    }
    text.push_str(&format!("[full log: {}]", log_path.display()));
    text
}

fn create_private_log(path: &Path) -> Result<File, String> {
    let file = OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .mode(0o600)
        .open(path)
        .map_err(|err| format!("cannot create log `{}`: {err}", path.display()))?;
    Ok(file)
}

fn read_log_bounded(path: &Path, max_bytes: usize, max_lines: usize) -> (String, bool) {
    let Ok(mut file) = File::open(path) else {
        return (String::new(), false);
    };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0) as usize;
    let mut truncated = false;
    if len > max_bytes {
        let offset = (len - max_bytes) as u64;
        let _ = file.seek(SeekFrom::Start(offset));
        truncated = true;
    }
    let mut bytes = Vec::new();
    let _ = file.read_to_end(&mut bytes);
    let mut text = String::from_utf8_lossy(&bytes).into_owned();
    if truncated && let Some(pos) = text.find('\n') {
        text = text[pos + 1..].to_string();
    }
    let lines: Vec<&str> = text.lines().collect();
    if lines.len() > max_lines {
        text = lines[lines.len() - max_lines..].join("\n");
        truncated = true;
    }
    (text, truncated)
}

// ---------------------------------------------------------------------------
// Files, grep, glob
// ---------------------------------------------------------------------------

fn list_files(root: &Path, requested: Option<&str>) -> Result<String, String> {
    let directory = resolve_existing(root, requested.unwrap_or(""))?;
    if !directory.is_dir() {
        return Err(format!("not a directory: `{}`", requested.unwrap_or(".")));
    }
    let (files, truncated) = walk_files(&directory, MAX_LIST_FILES);
    let mut lines: Vec<String> = files
        .iter()
        .map(|path| relative_display(root, path))
        .collect();
    lines.sort();
    if lines.is_empty() {
        return Ok("no files found".to_string());
    }
    let mut output = lines.join("\n");
    if truncated {
        output.push_str(&format!("\n[truncated at {MAX_LIST_FILES} files]"));
    }
    Ok(output)
}

fn read_file(
    root: &Path,
    requested: &str,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<String, String> {
    let path = resolve_existing(root, requested)?;
    if !path.is_file() {
        return Err(format!("not a file: `{requested}`"));
    }
    let rel = relative_display(root, &path);
    let mut file = File::open(&path).map_err(|err| format!("cannot open `{requested}`: {err}"))?;
    let mut bytes = Vec::new();
    Read::by_ref(&mut file)
        .take((MAX_READ_SOURCE_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|err| format!("cannot read `{requested}`: {err}"))?;
    let source_truncated = bytes.len() > MAX_READ_SOURCE_BYTES;
    if source_truncated {
        bytes.truncate(MAX_READ_SOURCE_BYTES);
    }
    if bytes.contains(&0) {
        return Err(format!("`{rel}` looks like a binary file"));
    }
    let text = String::from_utf8_lossy(&bytes).into_owned();
    if text.trim().is_empty() {
        return Ok(format!("({rel} is empty)"));
    }

    let start = offset.unwrap_or(1);
    if start == 0 {
        return Err("offset is 1-based and must be at least 1".to_string());
    }
    let max_lines = limit.unwrap_or(MAX_READ_LINES).clamp(1, MAX_READ_LINES);
    let lines: Vec<&str> = text.lines().collect();
    if start > lines.len() {
        return Ok(format!(
            "(offset {start} is past end; {rel} has {} lines)",
            lines.len()
        ));
    }
    let end_exclusive = (start - 1 + max_lines).min(lines.len());
    let selected = &lines[start - 1..end_exclusive];
    let full_file = start == 1 && end_exclusive == lines.len() && !source_truncated;

    if full_file && text.len() <= MAX_READ_OUTPUT_BYTES {
        return Ok(text);
    }

    let mut body = selected.join("\n");
    let mut truncated_bytes = false;
    if body.len() > MAX_READ_OUTPUT_BYTES {
        body = truncate_chars_to_bytes(&body, MAX_READ_OUTPUT_BYTES);
        truncated_bytes = true;
    }
    let mut output = body;
    output.push_str(&format!(
        "\n[showing lines {}-{end_exclusive} of {}",
        start,
        lines.len()
    ));
    if end_exclusive < lines.len() {
        output.push_str("; more lines available with offset");
    }
    if truncated_bytes {
        output.push_str(&format!("; truncated at {MAX_READ_OUTPUT_BYTES} bytes"));
    }
    if source_truncated {
        output.push_str(&format!(
            "; source truncated at {MAX_READ_SOURCE_BYTES} bytes"
        ));
    }
    output.push(']');
    Ok(output)
}

fn grep(
    root: &Path,
    pattern: &str,
    requested: Option<&str>,
    ignore_case: bool,
) -> Result<String, String> {
    let regex = RegexBuilder::new(pattern)
        .case_insensitive(ignore_case)
        .build()
        .map_err(|err| format!("invalid regex `{pattern}`: {err}"))?;
    let target = resolve_existing(root, requested.unwrap_or(""))?;
    let (files, files_truncated) = if target.is_file() {
        (vec![target], false)
    } else if target.is_dir() {
        walk_files(&target, MAX_SEARCH_FILES)
    } else {
        return Err(format!(
            "path is neither a file nor a directory: `{}`",
            requested.unwrap_or(".")
        ));
    };

    let mut matches = Vec::new();
    for path in files {
        if matches.len() >= MAX_GREP_MATCHES {
            break;
        }
        let Ok(mut file) = File::open(&path) else {
            continue;
        };
        let mut bytes = Vec::new();
        let _ = Read::by_ref(&mut file)
            .take((MAX_SEARCH_FILE_BYTES + 1) as u64)
            .read_to_end(&mut bytes);
        if bytes.len() > MAX_SEARCH_FILE_BYTES || bytes.contains(&0) {
            continue;
        }
        let Ok(text) = std::str::from_utf8(&bytes) else {
            continue;
        };
        let relative = relative_display(root, &path);
        for (index, line) in text.lines().enumerate() {
            if regex.is_match(line) {
                let excerpt: String = line.trim().chars().take(MAX_MATCH_LINE_CHARS).collect();
                matches.push(format!("{relative}:{}: {excerpt}", index + 1));
                if matches.len() >= MAX_GREP_MATCHES {
                    break;
                }
            }
        }
    }

    if matches.is_empty() {
        let mut message = "no matches".to_string();
        if files_truncated {
            message.push_str(&format!(" (searched the first {MAX_SEARCH_FILES} files)"));
        }
        return Ok(message);
    }
    let truncated = matches.len() >= MAX_GREP_MATCHES || files_truncated;
    let mut output = matches.join("\n");
    if truncated {
        output.push_str("\n[grep truncated]");
    }
    Ok(output)
}

fn glob(root: &Path, pattern: &str, requested: Option<&str>) -> Result<String, String> {
    if pattern.trim().is_empty() {
        return Err("pattern must not be empty".to_string());
    }
    let matcher = Glob::new(pattern)
        .map_err(|err| format!("invalid glob `{pattern}`: {err}"))?
        .compile_matcher();
    let search_root = resolve_existing(root, requested.unwrap_or(""))?;
    let (files, mut truncated) = if search_root.is_file() {
        let rel = relative_display(root, &search_root);
        let paths = if matcher.is_match(&rel) {
            vec![search_root]
        } else {
            Vec::new()
        };
        (paths, false)
    } else {
        walk_files(&search_root, MAX_GLOB_RESULTS + 1)
    };

    let mut matches: Vec<String> = files
        .into_iter()
        .map(|path| relative_display(root, &path))
        .filter(|rel| matcher.is_match(rel))
        .collect();
    matches.sort();
    if matches.len() > MAX_GLOB_RESULTS {
        matches.truncate(MAX_GLOB_RESULTS);
        truncated = true;
    }
    if matches.is_empty() {
        return Ok("no files matched".to_string());
    }
    let mut output = matches.join("\n");
    if truncated {
        output.push_str(&format!("\n[truncated at {MAX_GLOB_RESULTS} files]"));
    }
    Ok(output)
}

/// Walk files under `start` respecting `.gitignore` and standard skip dirs.
fn walk_files(start: &Path, limit: usize) -> (Vec<PathBuf>, bool) {
    if start.is_file() {
        return (vec![start.to_path_buf()], false);
    }
    let mut builder = WalkBuilder::new(start);
    builder
        .hidden(false)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(false)
        .parents(false)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|entry| {
            let is_dir = entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false);
            if !is_dir {
                return true;
            }
            match entry.file_name().to_str() {
                Some(name) => !SKIP_DIRS.contains(&name),
                None => false,
            }
        });
    let mut files = Vec::new();
    let mut truncated = false;
    for entry in builder.build().filter_map(Result::ok) {
        if !entry
            .file_type()
            .map(|kind| kind.is_file())
            .unwrap_or(false)
        {
            continue;
        }
        if files.len() >= limit {
            truncated = true;
            break;
        }
        files.push(entry.into_path());
    }
    files.sort();
    (files, truncated)
}

fn truncate_chars_to_bytes(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_string()
}

// ---------------------------------------------------------------------------
// Path safety
// ---------------------------------------------------------------------------

/// Turn a model-supplied path into a canonical existing path inside `root`.
fn resolve_existing(root: &Path, requested: &str) -> Result<PathBuf, String> {
    let requested = requested.trim();
    let candidate = if requested.is_empty() {
        root.to_path_buf()
    } else if Path::new(requested).is_absolute() {
        PathBuf::from(requested)
    } else {
        root.join(requested)
    };
    let canonical = candidate
        .canonicalize()
        .map_err(|err| format!("cannot resolve `{requested}`: {err}"))?;
    if !canonical.starts_with(root) {
        return Err(format!("path is outside the workspace: `{requested}`"));
    }
    Ok(canonical)
}

fn resolve_dir(root: &Path, requested: Option<&str>) -> Result<PathBuf, String> {
    let path = resolve_existing(root, requested.unwrap_or(""))?;
    if !path.is_dir() {
        return Err(format!("not a directory: `{}`", requested.unwrap_or(".")));
    }
    Ok(path)
}

/// Resolve a file path that may not exist yet, rejecting escapes and symlinks.
fn resolve_for_write(root: &Path, requested: &str) -> Result<(PathBuf, String), String> {
    let requested = requested.trim();
    if requested.is_empty() {
        return Err("path must not be empty".to_string());
    }
    let path = Path::new(requested);
    if path.is_absolute() {
        return Err(format!(
            "path must be relative to the workspace: `{requested}`"
        ));
    }
    let mut normalized = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::Normal(part) => {
                let Some(name) = part.to_str() else {
                    return Err(format!("path is not valid UTF-8: `{requested}`"));
                };
                if SKIP_DIRS.contains(&name) {
                    return Err(format!(
                        "writes under `{name}` are not allowed: `{requested}`"
                    ));
                }
                normalized.push(name);
            }
            _ => {
                return Err(format!(
                    "path escapes or is not relative to the workspace: `{requested}`"
                ));
            }
        }
    }
    if normalized.as_os_str().is_empty() {
        return Err("path must name a file".to_string());
    }
    let rel = normalize_rel(&normalized.to_string_lossy());
    let candidate = root.join(&normalized);

    if let Ok(meta) = fs::symlink_metadata(&candidate) {
        if meta.file_type().is_symlink() {
            return Err(format!("refusing to write through symlink `{rel}`"));
        }
        if meta.is_dir() {
            return Err(format!("`{rel}` is a directory"));
        }
        let canonical = candidate
            .canonicalize()
            .map_err(|err| format!("cannot resolve `{requested}`: {err}"))?;
        if !canonical.starts_with(root) {
            return Err(format!("path is outside the workspace: `{requested}`"));
        }
    }

    if let Some(parent) = candidate.parent() {
        let mut ancestor = Some(parent);
        while let Some(dir) = ancestor {
            if dir.exists() {
                let canonical = dir
                    .canonicalize()
                    .map_err(|err| format!("cannot resolve parent of `{requested}`: {err}"))?;
                if !canonical.starts_with(root) {
                    return Err(format!("parent of `{requested}` is outside the workspace"));
                }
                break;
            }
            ancestor = dir.parent();
        }
        fs::create_dir_all(parent)
            .map_err(|err| format!("cannot create parent of `{requested}`: {err}"))?;
        let canonical_parent = parent
            .canonicalize()
            .map_err(|err| format!("cannot resolve parent of `{requested}`: {err}"))?;
        if !canonical_parent.starts_with(root) {
            return Err(format!("parent of `{requested}` is outside the workspace"));
        }
    }
    Ok((candidate, rel))
}

fn normalize_rel(path: &str) -> String {
    path.trim_start_matches("./").replace('\\', "/")
}

fn relative_display(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

// ---------------------------------------------------------------------------
// Argument parsing
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct ListFilesArgs {
    #[serde(default)]
    path: Option<String>,
}

#[derive(Deserialize)]
struct ReadFileArgs {
    path: String,
    #[serde(default)]
    offset: Option<usize>,
    #[serde(default)]
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct GrepArgs {
    pattern: String,
    #[serde(default)]
    path: Option<String>,
    #[serde(default)]
    ignore_case: Option<bool>,
}

#[derive(Deserialize)]
struct GlobArgs {
    pattern: String,
    #[serde(default)]
    path: Option<String>,
}

#[derive(Deserialize)]
struct WriteFileArgs {
    path: String,
    content: String,
}

#[derive(Deserialize)]
struct EditFileArgs {
    path: String,
    old_string: String,
    new_string: String,
    #[serde(default)]
    replace_all: bool,
}

#[derive(Deserialize)]
struct BashArgs {
    command: String,
    #[serde(default)]
    workdir: Option<String>,
    #[serde(default)]
    timeout_seconds: Option<u64>,
}

#[derive(Deserialize)]
struct BashStartArgs {
    command: String,
    #[serde(default)]
    workdir: Option<String>,
}

#[derive(Deserialize)]
struct JobArgs {
    job_id: String,
}

#[derive(Deserialize)]
struct JobWaitArgs {
    job_id: String,
    #[serde(default)]
    timeout_seconds: Option<u64>,
}

fn parse_args<T: DeserializeOwned>(raw: &str) -> Result<T, String> {
    serde_json::from_str(raw).map_err(|err| format!("invalid arguments JSON: {err}"))
}
