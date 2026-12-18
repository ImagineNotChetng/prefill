//! Dev evaluation runner: exports patches from disposable copies, grades them
//! in fresh fixture copies with hidden tests, and records baseline results.

use std::fs::{self, File};
use std::os::unix::fs::DirBuilderExt;
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::agent::{self, AgentEvent};
use crate::config::Settings;
use crate::model::{Client, Usage};
use crate::session::Session;
use crate::tools::Toolbox;
use crate::workspace::{WorkingCopy, copy_tree};

#[derive(Debug, Deserialize)]
struct TaskRecord {
    id: String,
    suite: String,
    fixture: String,
    task: String,
    allowed_files: Vec<String>,
    grader: String,
    max_steps: usize,
    timeout_seconds: u64,
}

#[derive(Debug, Serialize)]
struct AgentRecord {
    passed: bool,
    stop_reason: Option<String>,
    steps: Option<usize>,
    tool_calls: Option<usize>,
    usage: Option<UsageRecord>,
    cost_usd: CostValue,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
struct UsageRecord {
    prompt_tokens: u64,
    completion_tokens: u64,
    total_tokens: u64,
    cached_tokens: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(untagged)]
enum CostValue {
    Known(f64),
    Text(String),
}

#[derive(Debug, Serialize)]
struct TaskResult {
    id: String,
    suite: String,
    fixture: String,
    task: String,
    allowed_files: Vec<String>,
    passed: bool,
    reason: String,
    steps: Option<usize>,
    tool_calls: Option<usize>,
    usage: Option<UsageRecord>,
    cached_tokens: Option<u64>,
    cost_usd: CostValue,
    duration_ms: u128,
    wall_clock_ms: u128,
    changed_files: Vec<String>,
    forbidden_changes: Vec<String>,
    patch_path: String,
    broken_grader_fails: bool,
    grader_passed: bool,
    grader_exit_code: Option<i32>,
    grader_output_tail: String,
    agent: AgentRecord,
}

#[derive(Debug, Serialize)]
struct SuiteResult {
    suite: String,
    run_at_ms: u128,
    model: String,
    prompt_version: String,
    code_revision: String,
    fixed_limits: Vec<String>,
    passed: usize,
    total: usize,
    tasks: Vec<TaskResult>,
}

fn root_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0)
}

/// `ruy eval run --suite dev`
pub fn run_cli(args: &[String]) -> Result<i32, String> {
    if args.len() != 3 || args[0] != "run" || args[1] != "--suite" {
        return Err("usage: ruy eval run --suite dev".to_string());
    }
    let suite = args[2].trim();
    if suite.is_empty() {
        return Err("suite name must not be empty".to_string());
    }
    run_suite(suite)
}

fn run_suite(suite: &str) -> Result<i32, String> {
    let root = root_dir();
    let tasks_dir = root.join("evals").join("tasks").join(suite);
    let mut task_paths: Vec<PathBuf> = fs::read_dir(&tasks_dir)
        .map_err(|err| format!("cannot read task dir `{}`: {err}", tasks_dir.display()))?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
        .collect();
    task_paths.sort();
    let mut tasks = Vec::new();
    for path in task_paths {
        let raw = fs::read_to_string(&path)
            .map_err(|err| format!("cannot read `{}`: {err}", path.display()))?;
        let record: TaskRecord = serde_json::from_str(&raw)
            .map_err(|err| format!("invalid task `{}`: {err}", path.display()))?;
        if record.suite == suite {
            tasks.push(record);
        }
    }
    if tasks.is_empty() {
        return Err(format!("no tasks found for suite `{suite}`"));
    }

    let settings = Settings::load().map_err(|err| err.to_string())?;
    let run_id = format!("{}-{}", now_ms(), std::process::id());
    let run_root = settings.ruy_home.join("eval-runs").join(&run_id);
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&run_root)
        .map_err(|err| format!("cannot create eval run dir: {err}"))?;

    let baseline_dir = root.join("evals").join("baselines");
    let patches_dir = baseline_dir.join("patches");
    let records_dir = baseline_dir.join("records");
    for dir in [&baseline_dir, &patches_dir, &records_dir] {
        fs::create_dir_all(dir)
            .map_err(|err| format!("cannot create `{}`: {err}", dir.display()))?;
    }

    let run_at_ms = now_ms();
    let mut results = Vec::new();
    eprintln!(
        "eval suite `{suite}`: {} task(s), model {}",
        tasks.len(),
        settings.provider.model
    );
    for task in &tasks {
        let result = run_task(
            &root,
            &settings,
            &run_root,
            &patches_dir,
            &records_dir,
            task,
        );
        print!(
            "{} {}",
            if result.passed { "PASS" } else { "FAIL" },
            result.id
        );
        if let Some(steps) = result.steps {
            print!(" steps={steps}");
        }
        if let Some(usage) = &result.usage {
            print!(" tokens={}", usage.total_tokens);
        }
        println!(" wall={}ms — {}", result.wall_clock_ms, result.reason);
        let record_path = records_dir.join(format!("{}.json", result.id));
        let record_text = serde_json::to_string_pretty(&result)
            .map_err(|err| format!("cannot serialize record: {err}"))?;
        fs::write(&record_path, format!("{record_text}\n"))
            .map_err(|err| format!("cannot write `{}`: {err}", record_path.display()))?;
        results.push(result);
    }
    let passed = results.iter().filter(|result| result.passed).count();
    let total = results.len();
    let suite_result = SuiteResult {
        suite: suite.to_string(),
        run_at_ms,
        model: settings.provider.model.clone(),
        prompt_version: "m2-base-v1".to_string(),
        code_revision: git_revision(&root),
        fixed_limits: vec![
            "max_steps per task".to_string(),
            "timeout_seconds per task".to_string(),
            "default bash timeout 60s; output bounded".to_string(),
        ],
        passed,
        total,
        tasks: results,
    };
    let baseline_path = baseline_dir.join(format!("{}-baseline.json", suite));
    let baseline_text = serde_json::to_string_pretty(&suite_result)
        .map_err(|err| format!("cannot serialize baseline: {err}"))?;
    fs::write(&baseline_path, format!("{baseline_text}\n"))
        .map_err(|err| format!("cannot write `{}`: {err}", baseline_path.display()))?;
    println!(
        "suite `{suite}`: {passed}/{total} passed; baseline written to {}",
        baseline_path.display()
    );
    let _ = fs::remove_dir_all(&run_root);
    Ok(if passed == total { 0 } else { 1 })
}

fn run_task(
    root: &Path,
    settings: &Settings,
    run_root: &Path,
    patches_dir: &Path,
    _records_dir: &Path,
    task: &TaskRecord,
) -> TaskResult {
    let task_root = run_root.join(&task.id);
    let mut result = TaskResult {
        id: task.id.clone(),
        suite: task.suite.clone(),
        fixture: task.fixture.clone(),
        task: task.task.clone(),
        allowed_files: task.allowed_files.clone(),
        passed: false,
        reason: String::new(),
        steps: None,
        tool_calls: None,
        usage: None,
        cached_tokens: None,
        cost_usd: CostValue::Text("unknown".to_string()),
        duration_ms: 0,
        wall_clock_ms: 0,
        changed_files: Vec::new(),
        forbidden_changes: Vec::new(),
        patch_path: format!("evals/baselines/patches/{}.patch", task.id),
        broken_grader_fails: false,
        grader_passed: false,
        grader_exit_code: None,
        grader_output_tail: String::new(),
        agent: AgentRecord {
            passed: false,
            stop_reason: None,
            steps: None,
            tool_calls: None,
            usage: None,
            cost_usd: CostValue::Text("unknown".to_string()),
            error: None,
        },
    };

    let started = Instant::now();
    let fixture = root.join(&task.fixture);
    let grader = root.join(&task.grader);
    if let Err(err) = fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&task_root)
    {
        result.reason = format!("cannot create task run dir: {err}");
        result.wall_clock_ms = started.elapsed().as_millis();
        result.duration_ms = result.wall_clock_ms;
        return result;
    }

    // 1) Confirm the hidden grader fails on the broken fixture snapshot.
    let broken = grade_snapshot(
        &fixture,
        "",
        &grader,
        &task_root.join("broken-grade"),
        &task_root.join("target-grade"),
        Duration::from_secs(120),
    );
    result.broken_grader_fails = match &broken {
        Ok(grade) => !grade.0,
        Err(_) => false,
    };

    // 2) Run the agent in a disposable working copy.
    let work_dir = task_root.join("work");
    let workspace = match WorkingCopy::prepare(&fixture, &work_dir) {
        Ok(workspace) => workspace,
        Err(err) => {
            result.reason = format!("cannot prepare working copy: {err}");
            result.wall_clock_ms = started.elapsed().as_millis();
            result.duration_ms = result.wall_clock_ms;
            return result;
        }
    };
    let artifacts = task_root.join("artifacts");
    let toolbox = match Toolbox::new(
        workspace.root(),
        &artifacts,
        Some(task.allowed_files.clone()),
    ) {
        Ok(toolbox) => toolbox,
        Err(err) => {
            result.reason = format!("cannot create toolbox: {err}");
            result.wall_clock_ms = started.elapsed().as_millis();
            result.duration_ms = result.wall_clock_ms;
            return result;
        }
    };
    let client = match Client::new(settings.provider.clone()) {
        Ok(client) => client,
        Err(err) => {
            result.reason = format!("cannot build model client: {err}");
            result.wall_clock_ms = started.elapsed().as_millis();
            result.duration_ms = result.wall_clock_ms;
            return result;
        }
    };

    let cancel = Arc::new(AtomicBool::new(false));
    let worker_cancel = Arc::clone(&cancel);
    let prompt = task.task.clone();
    let max_steps = task.max_steps;
    let cwd_for_session = fixture.clone();
    let (tx, rx) = mpsc::channel();
    let agent_started = Instant::now();
    let handle = thread::spawn(move || {
        let mut session = Session::in_memory(&cwd_for_session);
        let mut toolbox = toolbox;
        let mut no_events = |_event: AgentEvent| {};
        let outcome = agent::run_turn(
            &client,
            &mut session,
            &mut toolbox,
            &prompt,
            max_steps,
            false,
            &worker_cancel,
            &mut no_events,
        )
        .map_err(|err| err.to_string());
        let _ = tx.send(outcome);
        drop(toolbox);
    });

    let mut timed_out = false;
    let outcome = match rx.recv_timeout(Duration::from_secs(task.timeout_seconds.max(1))) {
        Ok(outcome) => outcome,
        Err(_) => {
            timed_out = true;
            cancel.store(true, Ordering::SeqCst);
            match rx.recv_timeout(Duration::from_secs(150)) {
                Ok(outcome) => outcome,
                Err(_) => Err("task timed out and did not stop after cancellation".to_string()),
            }
        }
    };
    let _ = handle.join();
    let agent_ms = agent_started.elapsed().as_millis();

    match &outcome {
        Ok(run_result) => {
            let usage_record = run_result.usage.as_ref().map(usage_record);
            let cached = run_result.usage.as_ref().and_then(Usage::cached_tokens);
            let cost = run_result
                .usage
                .as_ref()
                .and_then(|usage| usage.cost)
                .map(CostValue::Known)
                .unwrap_or_else(|| CostValue::Text("unknown".to_string()));
            result.steps = Some(run_result.steps);
            result.tool_calls = Some(run_result.observations.len());
            result.usage = usage_record.clone();
            result.cached_tokens = cached;
            result.cost_usd = cost.clone();
            result.agent = AgentRecord {
                passed: run_result.stop_reason == agent::StopReason::FinalAnswer,
                stop_reason: Some(format!("{:?}", run_result.stop_reason)),
                steps: Some(run_result.steps),
                tool_calls: Some(run_result.observations.len()),
                usage: usage_record,
                cost_usd: cost,
                error: None,
            };
        }
        Err(err) => {
            result.agent.error = Some(err.clone());
        }
    }

    // 3) Export the patch and validate changed files against allowed_files.
    let changed = workspace.changed_files().unwrap_or_default();
    let diff = workspace.diff().unwrap_or_default();
    result.changed_files = changed.iter().map(|file| file.path.clone()).collect();
    result.forbidden_changes = result
        .changed_files
        .iter()
        .filter(|path| !task.allowed_files.contains(path))
        .cloned()
        .collect();
    let patch_path = patches_dir.join(format!("{}.patch", task.id));
    if let Err(err) = fs::write(&patch_path, &diff) {
        result.reason = format!("cannot write exported patch: {err}");
        result.duration_ms = started.elapsed().as_millis();
        result.wall_clock_ms = result.duration_ms;
        let _ = fs::remove_dir_all(&task_root);
        return result;
    }

    // 4) Grade the exported patch in a fresh fixture copy.
    let grade = grade_snapshot(
        &fixture,
        &diff,
        &grader,
        &task_root.join("grade"),
        &task_root.join("target-grade"),
        Duration::from_secs(120),
    );
    match grade {
        Ok((grader_passed, exit_code, tail)) => {
            result.grader_passed = grader_passed;
            result.grader_exit_code = exit_code;
            result.grader_output_tail = tail;
        }
        Err(err) => {
            result.grader_output_tail = err;
        }
    }

    let mut reasons = Vec::new();
    if timed_out {
        reasons.push(format!("timed out after {}s", task.timeout_seconds));
    }
    match &outcome {
        Ok(run_result) => {
            if run_result.stop_reason != agent::StopReason::FinalAnswer {
                reasons.push("agent did not finish with a final answer".to_string());
            }
        }
        Err(err) => reasons.push(format!("agent error: {err}")),
    }
    if !result.forbidden_changes.is_empty() {
        reasons.push(format!(
            "changed files outside allowed_files: {}",
            result.forbidden_changes.join(", ")
        ));
    }
    if !result.broken_grader_fails {
        reasons.push("hidden grader did not fail on broken fixture".to_string());
    }
    if !result.grader_passed {
        reasons.push(format!(
            "hidden grader failed on exported patch (exit {:?})",
            result.grader_exit_code
        ));
    }
    result.passed = reasons.is_empty();
    result.reason = if result.passed {
        format!(
            "hidden grader passed on fresh copy after patch ({} file(s) changed: {})",
            result.changed_files.len(),
            if result.changed_files.is_empty() {
                "none".to_string()
            } else {
                result.changed_files.join(", ")
            }
        )
    } else {
        reasons.join("; ")
    };
    result.duration_ms = agent_ms;
    result.wall_clock_ms = started.elapsed().as_millis();
    let _ = fs::remove_dir_all(&task_root);
    result
}

fn usage_record(usage: &Usage) -> UsageRecord {
    UsageRecord {
        prompt_tokens: usage.prompt_tokens,
        completion_tokens: usage.completion_tokens,
        total_tokens: usage.total_tokens,
        cached_tokens: usage.cached_tokens(),
    }
}

/// Copy fixture to a fresh dir, apply patch (if non-empty), copy hidden grader
/// to tests/boundary.rs and run `cargo test --quiet --test boundary`.
fn grade_snapshot(
    fixture: &Path,
    patch: &str,
    grader: &Path,
    grade_dir: &Path,
    target_dir: &Path,
    timeout: Duration,
) -> Result<(bool, Option<i32>, String), String> {
    if grade_dir.exists() {
        fs::remove_dir_all(grade_dir).map_err(|err| format!("cannot clear grade dir: {err}"))?;
    }
    copy_tree(fixture, grade_dir)
        .map_err(|err| format!("cannot copy fixture for grading: {err}"))?;
    if !patch.is_empty() {
        let patch_path = grade_dir.with_extension("patch");
        fs::write(&patch_path, patch).map_err(|err| format!("cannot write grade patch: {err}"))?;
        let apply = Command::new("git")
            .args(["apply", "--whitespace=nowarn"])
            .arg(&patch_path)
            .current_dir(grade_dir)
            .output()
            .map_err(|err| format!("cannot run git apply: {err}"))?;
        if !apply.status.success() {
            return Err(format!(
                "git apply failed: {}",
                String::from_utf8_lossy(&apply.stderr).trim()
            ));
        }
    }
    let tests_dir = grade_dir.join("tests");
    fs::create_dir_all(&tests_dir).map_err(|err| format!("cannot create tests dir: {err}"))?;
    fs::copy(grader, tests_dir.join("boundary.rs"))
        .map_err(|err| format!("cannot copy hidden grader: {err}"))?;

    let log_path = grade_dir.with_extension("grader.log");
    let log_file =
        File::create(&log_path).map_err(|err| format!("cannot create grade log: {err}"))?;
    let err_file = log_file
        .try_clone()
        .map_err(|err| format!("cannot clone grade log: {err}"))?;
    let mut command = Command::new("cargo");
    command
        .args(["test", "--quiet", "--test", "boundary"])
        .current_dir(grade_dir)
        .env("CARGO_TARGET_DIR", target_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(err_file));
    command.process_group(0);
    let mut child = command
        .spawn()
        .map_err(|err| format!("cannot run cargo test: {err}"))?;
    let started = Instant::now();
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if started.elapsed() >= timeout {
                    timed_out = true;
                    unsafe {
                        libc::kill(-(child.id() as i32), libc::SIGKILL);
                    }
                    break child
                        .wait()
                        .map_err(|err| format!("cannot reap timed-out grader: {err}"))?;
                }
                thread::sleep(Duration::from_millis(20));
            }
            Err(err) => return Err(format!("cannot wait for grader: {err}")),
        }
    };
    let raw = fs::read(&log_path).unwrap_or_default();
    let text = String::from_utf8_lossy(&raw).into_owned();
    let tail: String = text
        .lines()
        .rev()
        .take(20)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n");
    let exit_code = status.code();
    let passed = status.success() && !timed_out;
    let tail = if timed_out {
        format!("grader timed out after {}s\n{tail}", timeout.as_secs())
    } else {
        tail
    };
    Ok((passed, exit_code, tail))
}

fn git_revision(root: &Path) -> String {
    let output = Command::new("git")
        .args(["rev-parse", "--short", "HEAD"])
        .current_dir(root)
        .output();
    match output {
        Ok(output) if output.status.success() => {
            let rev = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if rev.is_empty() {
                "unknown".to_string()
            } else {
                rev
            }
        }
        _ => "unknown".to_string(),
    }
}

#[allow(dead_code)]
fn status_signal(status: &std::process::ExitStatus) -> Option<i32> {
    status.signal()
}
