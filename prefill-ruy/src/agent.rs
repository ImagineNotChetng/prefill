//! The bounded agent loop.

use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::context;
use crate::model::{ChatMessage, Client, ModelError, StreamEvent, Usage};
use crate::session::{Session, SessionError};
use crate::tools::Toolbox;

/// Default limit on model calls for one user turn. For limits above 1, the
/// last call is made without tools so the model must answer from evidence
/// already gathered instead of spending its final step on more tool calls.
pub const DEFAULT_MAX_STEPS: usize = 16;

/// Why the loop stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopReason {
    FinalAnswer,
    StepLimit,
}

/// One tool call and what it produced, kept as harness evidence.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Observation {
    pub step: usize,
    pub tool: String,
    pub arguments: String,
    /// Tool output, or a recoverable tool error message.
    pub outcome: Result<String, String>,
}

/// Everything the harness knows when one user turn ends.
#[derive(Debug)]
pub struct RunResult {
    pub stop_reason: StopReason,
    pub answer: Option<String>,
    pub steps: usize,
    pub observations: Vec<Observation>,
    pub usage: Option<Usage>,
    pub elapsed: Duration,
    pub ttft_ms: Option<u64>,
    pub streamed_text: bool,
    pub model: String,
    pub session_id: String,
}

/// Events forwarded from the harness loop to a front end (TUI, REPL, trace).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentEvent {
    TextDelta(String),
    ReasoningDelta(String),
    /// A compact human-readable status/tool line (previously printed directly).
    Trace(String),
}

/// A harness-level failure (not a recoverable tool error).
#[derive(Debug)]
pub enum AgentError {
    Session(SessionError),
    Model { step: usize, source: ModelError },
    Cancelled,
}

impl fmt::Display for AgentError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AgentError::Session(err) => write!(f, "session error: {err}"),
            AgentError::Model { step, source } => {
                write!(f, "model call failed at step {step}: {source}")
            }
            AgentError::Cancelled => write!(f, "cancelled by user"),
        }
    }
}

impl std::error::Error for AgentError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            AgentError::Model { source, .. } => Some(source),
            AgentError::Session(err) => Some(err),
            AgentError::Cancelled => None,
        }
    }
}

impl From<SessionError> for AgentError {
    fn from(err: SessionError) -> Self {
        AgentError::Session(err)
    }
}

/// Run one user turn against the Toolbox working copy, appending every message
/// to the session (and JSONL file when persistent) as it happens.
///
/// The harness owns the step counter, cap, stop reason and observations. Tool
/// results are persisted one by one; a crash mid-turn reloads as interrupted.
#[allow(clippy::too_many_arguments)]
pub fn run_turn(
    client: &Client,
    session: &mut Session,
    toolbox: &mut Toolbox,
    task: &str,
    max_steps: usize,
    streaming: bool,
    cancel: &AtomicBool,
    on_event: &mut dyn FnMut(AgentEvent),
) -> Result<RunResult, AgentError> {
    let started = Instant::now();
    let root = toolbox.root().to_path_buf();
    let system_prompt = context::system_prompt(&root);
    let tool_defs = crate::tools::definitions();
    let session_id = session.id().to_string();

    if cancel.load(Ordering::Relaxed) {
        toolbox.kill_all_jobs();
        return Err(AgentError::Cancelled);
    }
    session.append_message(ChatMessage::user(task))?;

    let mut steps = 0;
    let mut observations = Vec::new();
    let mut total_usage: Option<Usage> = None;
    let mut ttft_ms = None;
    let mut streamed_text = false;

    while steps < max_steps {
        if cancel.load(Ordering::Relaxed) {
            toolbox.kill_all_jobs();
            return Err(AgentError::Cancelled);
        }
        steps += 1;

        // Reserve the last allowed model call for the answer: withhold tools so
        // the model must respond from the evidence already in its context. A
        // 1-step cap stays strict (one normal call, stop if it requested tools).
        let force_final = max_steps > 1 && steps == max_steps;
        let call_tools: &[crate::model::ToolDefinition] =
            if force_final { &[] } else { &tool_defs };

        let mut messages = Vec::with_capacity(session.messages().len() + 1);
        messages.push(ChatMessage::system(&system_prompt));
        messages.extend_from_slice(session.messages());

        let turn = if streaming {
            let mut forward = |event: StreamEvent| match event {
                StreamEvent::TextDelta(delta) => {
                    if !delta.is_empty() {
                        streamed_text = true;
                    }
                    on_event(AgentEvent::TextDelta(delta));
                }
                StreamEvent::ReasoningDelta(delta) => {
                    on_event(AgentEvent::ReasoningDelta(delta));
                }
                _ => {}
            };
            client.stream_chat(&session_id, &messages, call_tools, cancel, &mut forward)
        } else {
            client.chat(&session_id, &messages, call_tools)
        };

        let turn = match turn {
            Ok(turn) => turn,
            Err(ModelError::Cancelled) => {
                toolbox.kill_all_jobs();
                return Err(AgentError::Cancelled);
            }
            Err(source) => {
                return Err(AgentError::Model {
                    step: steps,
                    source,
                });
            }
        };

        if let Some(usage) = &turn.usage {
            match &mut total_usage {
                Some(total) => total.add(usage),
                None => total_usage = Some(usage.clone()),
            }
        }
        if ttft_ms.is_none() {
            ttft_ms = turn.ttft_ms;
        }

        // Even with tools withheld, a model could hallucinate a tool call.
        // Never execute it on the reserved final call.
        if force_final && !turn.tool_calls.is_empty() {
            return Ok(RunResult {
                stop_reason: StopReason::StepLimit,
                answer: None,
                steps,
                observations,
                usage: total_usage,
                elapsed: started.elapsed(),
                ttft_ms,
                streamed_text,
                model: client.model().to_string(),
                session_id,
            });
        }

        if turn.tool_calls.is_empty() {
            let answer = turn.content.clone().unwrap_or_default();
            session.append_message(ChatMessage::assistant(&turn))?;
            return Ok(RunResult {
                stop_reason: StopReason::FinalAnswer,
                answer: Some(answer),
                steps,
                observations,
                usage: total_usage,
                elapsed: started.elapsed(),
                ttft_ms,
                streamed_text,
                model: client.model().to_string(),
                session_id,
            });
        }

        on_event(AgentEvent::Trace(format!(
            "[step {steps}] model requested {} tool call(s)",
            turn.tool_calls.len()
        )));
        session.append_message(ChatMessage::assistant(&turn))?;

        for (index, call) in turn.tool_calls.iter().enumerate() {
            if cancel.load(Ordering::Relaxed) {
                for remaining in &turn.tool_calls[index..] {
                    session.append_message(ChatMessage::tool(
                        &remaining.id,
                        "error: cancelled by user",
                    ))?;
                }
                toolbox.kill_all_jobs();
                return Err(AgentError::Cancelled);
            }

            let name = call.function.name.clone();
            let arguments = call.function.arguments.clone();
            on_event(AgentEvent::Trace(format!(
                "[step {steps}] {name} {}",
                preview(&arguments, 160)
            )));
            let outcome = toolbox.execute(&name, &arguments, cancel);
            match &outcome {
                Ok(output) => {
                    let first_line = output.lines().next().unwrap_or("");
                    on_event(AgentEvent::Trace(format!(
                        "[step {steps}] -> {} chars: {}",
                        output.len(),
                        preview(first_line, 100)
                    )));
                }
                Err(message) => on_event(AgentEvent::Trace(format!(
                    "[step {steps}] -> error: {message}"
                ))),
            }
            observations.push(Observation {
                step: steps,
                tool: name,
                arguments,
                outcome: outcome.clone(),
            });
            let content = match &outcome {
                Ok(output) => output.clone(),
                Err(message) => format!("error: {message}"),
            };
            session.append_message(ChatMessage::tool(&call.id, content))?;
        }
    }

    Ok(RunResult {
        stop_reason: StopReason::StepLimit,
        answer: None,
        steps,
        observations,
        usage: total_usage,
        elapsed: started.elapsed(),
        ttft_ms,
        streamed_text,
        model: client.model().to_string(),
        session_id,
    })
}

/// One-line run summary shared by CLI, REPL, TUI and eval records.
pub fn summary_line(result: &RunResult) -> String {
    let mut parts = vec![
        result.model.clone(),
        format!("{} step(s)", result.steps),
        format!("{} tool call(s)", result.observations.len()),
    ];
    if let Some(usage) = &result.usage {
        parts.push(format!(
            "{} prompt / {} completion / {} total tokens",
            usage.prompt_tokens, usage.completion_tokens, usage.total_tokens
        ));
        if let Some(cached) = usage.cached_tokens() {
            parts.push(format!("{cached} cached"));
        }
        if let Some(cost) = usage.cost {
            parts.push(format!("${cost:.4}"));
        }
    }
    if let Some(ttft) = result.ttft_ms {
        parts.push(format!("ttft {ttft} ms"));
    }
    parts.push(format!("{:.1}s", result.elapsed.as_secs_f64()));
    format!("[{}]", parts.join(" · "))
}

fn preview(text: &str, max_chars: usize) -> String {
    let mut short: String = text.chars().take(max_chars).collect();
    if text.chars().count() > max_chars {
        short.push('…');
    }
    short
}
