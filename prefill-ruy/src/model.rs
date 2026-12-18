//! OpenCode Go provider client: chat, streaming, tool calls, usage and retries.

use std::collections::BTreeMap;
use std::fmt;
use std::io::{BufRead, BufReader};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::blocking::{Client as HttpClient, RequestBuilder, Response};
use reqwest::header::AUTHORIZATION;
use serde::{Deserialize, Serialize};

/// Default base URL of the OpenCode Go OpenAI-compatible API.
pub const DEFAULT_BASE_URL: &str = "https://opencode.ai/inference/go/openai/v1";
/// Default model: DeepSeek V4.1 Flash 1214, included with OpenCode Go.
pub const DEFAULT_MODEL: &str = "deepseek-v4.1-flash";
/// Default idle timeout while waiting for the next streamed line.
pub const DEFAULT_STREAM_IDLE_TIMEOUT_MS: u64 = 30_000;

const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const STREAM_HARD_TIMEOUT: Duration = Duration::from_secs(600);
const MAX_ATTEMPTS: u32 = 3;

/// Provider settings after merging `settings.json` and environment variables.
#[derive(Clone, PartialEq)]
pub struct ProviderConfig {
    api_key: String,
    pub base_url: String,
    pub model: String,
    pub reasoning_effort: Option<String>,
    pub max_output_tokens: Option<u32>,
    pub stream_idle_timeout_ms: u64,
}

impl fmt::Debug for ProviderConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ProviderConfig")
            .field("api_key", &"<redacted>")
            .field("base_url", &self.base_url)
            .field("model", &self.model)
            .field("reasoning_effort", &self.reasoning_effort)
            .field("max_output_tokens", &self.max_output_tokens)
            .field("stream_idle_timeout_ms", &self.stream_idle_timeout_ms)
            .finish()
    }
}

impl ProviderConfig {
    pub fn new(
        api_key: impl Into<String>,
        base_url: impl Into<String>,
        model: impl Into<String>,
    ) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url.into(),
            model: model.into(),
            reasoning_effort: None,
            max_output_tokens: None,
            stream_idle_timeout_ms: DEFAULT_STREAM_IDLE_TIMEOUT_MS,
        }
    }
}

/// Why a model call failed.
#[derive(Debug)]
pub enum ModelError {
    Http(reqwest::Error),
    Api { status: u16, message: String },
    InvalidResponse(String),
    Stream(String),
    StreamIdle,
    Cancelled,
}

impl fmt::Display for ModelError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ModelError::Http(err) => write!(f, "could not reach the model API: {err}"),
            ModelError::Api { status, message } => {
                let hint = match status {
                    401 => " (check OPENCODE_API_KEY)",
                    403 => " (check your OpenCode Go subscription and workspace access)",
                    429 => " (rate limit or Go usage limit reached)",
                    _ => "",
                };
                write!(f, "model API returned HTTP {status}{hint}: {message}")
            }
            ModelError::InvalidResponse(detail) => {
                write!(f, "unexpected model API response: {detail}")
            }
            ModelError::Stream(detail) => write!(f, "model stream error: {detail}"),
            ModelError::StreamIdle => write!(f, "model stream idle timeout: no data received"),
            ModelError::Cancelled => write!(f, "cancelled by user"),
        }
    }
}

impl std::error::Error for ModelError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            ModelError::Http(err) => Some(err),
            _ => None,
        }
    }
}

impl From<reqwest::Error> for ModelError {
    fn from(err: reqwest::Error) -> Self {
        ModelError::Http(err)
    }
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq)]
pub struct PromptTokensDetails {
    #[serde(default)]
    pub cached_tokens: u64,
}

/// Token counts and cost reported by the provider for one call.
#[derive(Debug, Clone, Default, Deserialize, PartialEq)]
pub struct Usage {
    #[serde(default)]
    pub prompt_tokens: u64,
    #[serde(default)]
    pub completion_tokens: u64,
    #[serde(default)]
    pub total_tokens: u64,
    #[serde(default)]
    pub prompt_tokens_details: Option<PromptTokensDetails>,
    #[serde(default)]
    pub prompt_cache_hit_tokens: Option<u64>,
    #[serde(default)]
    pub cost: Option<f64>,
}

impl Usage {
    pub fn cached_tokens(&self) -> Option<u64> {
        self.prompt_tokens_details
            .map(|details| details.cached_tokens)
            .or(self.prompt_cache_hit_tokens)
    }

    /// Accumulate another call's counts. Cost/cached stay `None` if either side
    /// did not report them, so totals are never guessed.
    pub fn add(&mut self, other: &Usage) {
        self.prompt_tokens += other.prompt_tokens;
        self.completion_tokens += other.completion_tokens;
        self.total_tokens += other.total_tokens;
        self.prompt_tokens_details = match (self.prompt_tokens_details, other.prompt_tokens_details)
        {
            (Some(left), Some(right)) => Some(PromptTokensDetails {
                cached_tokens: left.cached_tokens + right.cached_tokens,
            }),
            _ => None,
        };
        self.prompt_cache_hit_tokens =
            match (self.prompt_cache_hit_tokens, other.prompt_cache_hit_tokens) {
                (Some(left), Some(right)) => Some(left + right),
                _ => None,
            };
        self.cost = match (self.cost, other.cost) {
            (Some(left), Some(right)) => Some(left + right),
            _ => None,
        };
    }
}

/// A tool the model is allowed to call, in OpenAI's tool schema format.
#[derive(Debug, Clone, Serialize)]
pub struct ToolDefinition {
    #[serde(rename = "type")]
    pub kind: String,
    pub function: FunctionDefinition,
}

#[derive(Debug, Clone, Serialize)]
pub struct FunctionDefinition {
    pub name: String,
    pub description: String,
    pub parameters: serde_json::Value,
}

/// One function call requested by the model.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ToolCall {
    pub id: String,
    #[serde(rename = "type", default = "default_tool_kind")]
    pub kind: String,
    pub function: FunctionCall,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FunctionCall {
    pub name: String,
    /// The model's arguments as a JSON string (parsed only by the tool).
    pub arguments: String,
}

fn default_tool_kind() -> String {
    "function".to_string()
}

/// One message in the conversation sent to the provider or stored in JSONL.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<ToolCall>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning_content: Option<String>,
}

impl ChatMessage {
    pub fn system(content: impl Into<String>) -> Self {
        Self {
            role: "system".to_string(),
            content: Some(content.into()),
            tool_calls: None,
            tool_call_id: None,
            reasoning_content: None,
        }
    }

    pub fn user(content: impl Into<String>) -> Self {
        Self {
            role: "user".to_string(),
            content: Some(content.into()),
            tool_calls: None,
            tool_call_id: None,
            reasoning_content: None,
        }
    }

    pub fn assistant(turn: &AssistantTurn) -> Self {
        Self {
            role: "assistant".to_string(),
            content: turn.content.clone(),
            tool_calls: (!turn.tool_calls.is_empty()).then(|| turn.tool_calls.clone()),
            tool_call_id: None,
            reasoning_content: turn.reasoning_content.clone(),
        }
    }

    pub fn tool(tool_call_id: impl Into<String>, content: impl Into<String>) -> Self {
        Self {
            role: "tool".to_string(),
            content: Some(content.into()),
            tool_calls: None,
            tool_call_id: Some(tool_call_id.into()),
            reasoning_content: None,
        }
    }
}

/// Normalized events emitted by the streaming adapter.
#[derive(Debug, Clone, PartialEq)]
pub enum StreamEvent {
    Start,
    TextDelta(String),
    ReasoningDelta(String),
    ToolCallStart {
        index: usize,
        id: String,
        name: String,
    },
    ToolCallDelta {
        index: usize,
        delta: String,
    },
    ToolCallEnd {
        index: usize,
    },
    Done {
        finish_reason: Option<String>,
        usage: Option<Usage>,
    },
}

/// The assistant's reply to one chat step, whether streamed or not.
#[derive(Debug, Clone, PartialEq)]
pub struct AssistantTurn {
    pub content: Option<String>,
    pub reasoning_content: Option<String>,
    pub tool_calls: Vec<ToolCall>,
    pub finish_reason: Option<String>,
    pub usage: Option<Usage>,
    pub ttft_ms: Option<u64>,
    pub stream_ms: Option<u64>,
}

#[derive(Serialize)]
struct StreamOptions {
    include_usage: bool,
}

#[derive(Serialize)]
struct ChatRequest<'a> {
    model: &'a str,
    messages: &'a [ChatMessage],
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<&'a [ToolDefinition]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_choice: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream_options: Option<StreamOptions>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reasoning_effort: Option<&'a str>,
}

#[derive(Deserialize)]
struct ChatResponse {
    #[serde(default)]
    choices: Vec<Choice>,
    #[serde(default)]
    usage: Option<Usage>,
}

#[derive(Deserialize)]
struct Choice {
    message: AssistantMessage,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct AssistantMessage {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    reasoning_content: Option<String>,
    #[serde(default)]
    tool_calls: Vec<ToolCall>,
}

#[derive(Deserialize)]
struct StreamChunk {
    #[serde(default)]
    choices: Vec<StreamChoice>,
    #[serde(default)]
    usage: Option<Usage>,
}

#[derive(Deserialize)]
struct StreamChoice {
    #[serde(default)]
    delta: StreamDelta,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct StreamDelta {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    reasoning_content: Option<String>,
    #[serde(default)]
    tool_calls: Vec<StreamToolCallDelta>,
}

#[derive(Debug, Deserialize)]
struct StreamToolCallDelta {
    #[serde(default)]
    index: usize,
    #[serde(default)]
    id: Option<String>,
    #[serde(default)]
    function: Option<StreamFunctionDelta>,
}

#[derive(Debug, Deserialize)]
struct StreamFunctionDelta {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    arguments: Option<String>,
}

#[derive(Deserialize)]
struct ErrorEnvelope {
    error: ErrorBody,
}

#[derive(Deserialize)]
struct ErrorBody {
    #[serde(default)]
    message: String,
}

struct ToolAccumulator {
    id: String,
    name: String,
    arguments: String,
    started: bool,
}

/// Blocking HTTP client for the OpenCode Go Chat Completions endpoint.
#[derive(Debug)]
pub struct Client {
    http: HttpClient,
    config: ProviderConfig,
}

impl Client {
    pub fn new(config: ProviderConfig) -> Result<Self, ModelError> {
        let http = HttpClient::builder()
            .user_agent(concat!("ruy/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(15))
            .build()?;
        Ok(Self { http, config })
    }

    pub fn model(&self) -> &str {
        &self.config.model
    }

    fn url(&self) -> String {
        format!(
            "{}/chat/completions",
            self.config.base_url.trim_end_matches('/')
        )
    }

    fn send_with_retry<F>(&self, mut build: F) -> Result<Response, ModelError>
    where
        F: FnMut() -> RequestBuilder,
    {
        let mut attempt = 0u32;
        loop {
            attempt += 1;
            match build().send() {
                Ok(response) => {
                    let status = response.status();
                    if status.is_success() {
                        return Ok(response);
                    }
                    let code = status.as_u16();
                    let retryable = code == 429 || status.is_server_error();
                    if retryable && attempt < MAX_ATTEMPTS {
                        let delay = if code == 429 {
                            retry_after(response.headers())
                                .unwrap_or_else(|| backoff_duration(attempt))
                        } else {
                            backoff_duration(attempt)
                        };
                        drop(response);
                        thread::sleep(delay);
                        continue;
                    }
                    let raw_body = response.text()?;
                    return Err(ModelError::Api {
                        status: code,
                        message: api_error_message(&raw_body),
                    });
                }
                Err(err) => {
                    if attempt < MAX_ATTEMPTS {
                        thread::sleep(backoff_duration(attempt));
                        continue;
                    }
                    return Err(ModelError::Http(err));
                }
            }
        }
    }

    fn body<'a>(
        &'a self,
        messages: &'a [ChatMessage],
        tools: &'a [ToolDefinition],
        stream: bool,
    ) -> ChatRequest<'a> {
        let tools_opt = if tools.is_empty() { None } else { Some(tools) };
        ChatRequest {
            model: &self.config.model,
            messages,
            tools: tools_opt,
            tool_choice: tools_opt.map(|_| "auto"),
            stream: stream.then_some(true),
            stream_options: stream.then_some(StreamOptions {
                include_usage: true,
            }),
            max_tokens: self.config.max_output_tokens,
            reasoning_effort: self.config.reasoning_effort.as_deref(),
        }
    }

    /// Non-streaming chat step (used by one-shot smoke checks and evals).
    pub fn chat(
        &self,
        session_id: &str,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
    ) -> Result<AssistantTurn, ModelError> {
        let url = self.url();
        let body = self.body(messages, tools, false);
        let response = self.send_with_retry(|| {
            self.http
                .post(&url)
                .timeout(REQUEST_TIMEOUT)
                .header(AUTHORIZATION, format!("Bearer {}", self.config.api_key))
                .header("x-opencode-session", session_id)
                .json(&body)
        })?;
        let raw_body = response.text()?;
        let parsed: ChatResponse = serde_json::from_str(&raw_body)
            .map_err(|err| ModelError::InvalidResponse(format!("invalid JSON: {err}")))?;
        let choice =
            parsed.choices.into_iter().next().ok_or_else(|| {
                ModelError::InvalidResponse("response has no choices".to_string())
            })?;
        let content = choice
            .message
            .content
            .filter(|text| !text.trim().is_empty());
        let tool_calls = choice.message.tool_calls;
        if content.is_none() && tool_calls.is_empty() {
            return Err(ModelError::InvalidResponse(
                "response has neither assistant text nor tool calls".to_string(),
            ));
        }
        Ok(AssistantTurn {
            content,
            reasoning_content: choice.message.reasoning_content,
            tool_calls,
            finish_reason: choice.finish_reason,
            usage: parsed.usage,
            ttft_ms: None,
            stream_ms: None,
        })
    }

    /// Streaming chat step: emits normalized events and returns the fully
    /// assembled turn. Partial/truncated/stalled streams return `Err` and
    /// never return a half tool call.
    pub fn stream_chat(
        &self,
        session_id: &str,
        messages: &[ChatMessage],
        tools: &[ToolDefinition],
        cancel: &AtomicBool,
        on_event: &mut dyn FnMut(StreamEvent),
    ) -> Result<AssistantTurn, ModelError> {
        let url = self.url();
        let body = self.body(messages, tools, true);
        let started = Instant::now();
        let response = self.send_with_retry(|| {
            self.http
                .post(&url)
                .timeout(STREAM_HARD_TIMEOUT)
                .header(AUTHORIZATION, format!("Bearer {}", self.config.api_key))
                .header("x-opencode-session", session_id)
                .json(&body)
        })?;

        on_event(StreamEvent::Start);
        let rx = spawn_line_reader(response);
        let idle_timeout = Duration::from_millis(self.config.stream_idle_timeout_ms.max(1));

        let mut text = String::new();
        let mut reasoning = String::new();
        let mut tool_acc: BTreeMap<usize, ToolAccumulator> = BTreeMap::new();
        let mut finish_reason = None;
        let mut usage = None;
        let mut done = false;
        let mut first_token_ms = None;

        loop {
            let Some(raw_line) = recv_stream_line(&rx, idle_timeout, cancel)? else {
                break;
            };
            let line = raw_line.trim_end_matches(['\r', '\n']);
            if line.is_empty() || line.starts_with(':') {
                continue;
            }
            let Some(data) = line.strip_prefix("data:") else {
                continue;
            };
            let data = data.trim_start();
            if data == "[DONE]" {
                done = true;
                break;
            }
            let chunk: StreamChunk = serde_json::from_str(data)
                .map_err(|err| ModelError::Stream(format!("invalid stream JSON: {err}")))?;
            if let Some(chunk_usage) = chunk.usage {
                usage = Some(chunk_usage);
            }
            let Some(choice) = chunk.choices.into_iter().next() else {
                continue;
            };
            if let Some(reason) = choice.finish_reason {
                finish_reason = Some(reason);
            }
            let delta = choice.delta;

            if let Some(content) = delta.content
                && !content.is_empty()
            {
                if first_token_ms.is_none() {
                    first_token_ms = Some(started.elapsed().as_millis() as u64);
                }
                text.push_str(&content);
                on_event(StreamEvent::TextDelta(content));
            }
            if let Some(thinking) = delta.reasoning_content
                && !thinking.is_empty()
            {
                if first_token_ms.is_none() {
                    first_token_ms = Some(started.elapsed().as_millis() as u64);
                }
                reasoning.push_str(&thinking);
                on_event(StreamEvent::ReasoningDelta(thinking));
            }

            for tool_delta in delta.tool_calls {
                let index = tool_delta.index;
                let entry = tool_acc.entry(index).or_insert_with(|| ToolAccumulator {
                    id: String::new(),
                    name: String::new(),
                    arguments: String::new(),
                    started: false,
                });
                if let Some(id) = tool_delta.id
                    && !id.is_empty()
                    && entry.id.is_empty()
                {
                    entry.id = id;
                }
                let mut arguments_delta = String::new();
                if let Some(function) = tool_delta.function {
                    if let Some(name) = function.name
                        && !name.is_empty()
                    {
                        entry.name.push_str(&name);
                    }
                    if let Some(arguments) = function.arguments
                        && !arguments.is_empty()
                    {
                        arguments_delta = arguments;
                    }
                }
                if !entry.started && (!entry.name.is_empty() || !arguments_delta.is_empty()) {
                    if first_token_ms.is_none() {
                        first_token_ms = Some(started.elapsed().as_millis() as u64);
                    }
                    entry.started = true;
                    on_event(StreamEvent::ToolCallStart {
                        index,
                        id: entry.id.clone(),
                        name: entry.name.clone(),
                    });
                }
                if !arguments_delta.is_empty() {
                    entry.arguments.push_str(&arguments_delta);
                    on_event(StreamEvent::ToolCallDelta {
                        index,
                        delta: arguments_delta,
                    });
                }
            }
        }

        if cancel.load(Ordering::Relaxed) {
            return Err(ModelError::Cancelled);
        }
        if !done {
            return Err(ModelError::Stream("stream ended before [DONE]".to_string()));
        }

        let mut tool_calls = Vec::new();
        for (index, acc) in tool_acc {
            if acc.id.is_empty() || acc.name.is_empty() {
                return Err(ModelError::Stream(format!(
                    "incomplete tool call at index {index}"
                )));
            }
            on_event(StreamEvent::ToolCallEnd { index });
            let arguments = if acc.arguments.trim().is_empty() {
                "{}".to_string()
            } else {
                acc.arguments
            };
            tool_calls.push(ToolCall {
                id: acc.id,
                kind: "function".to_string(),
                function: FunctionCall {
                    name: acc.name,
                    arguments,
                },
            });
        }

        let content = if text.trim().is_empty() {
            None
        } else {
            Some(text)
        };
        let reasoning_content = if reasoning.trim().is_empty() {
            None
        } else {
            Some(reasoning)
        };
        if content.is_none() && tool_calls.is_empty() {
            return Err(ModelError::InvalidResponse(
                "stream produced neither assistant text nor tool calls".to_string(),
            ));
        }

        on_event(StreamEvent::Done {
            finish_reason: finish_reason.clone(),
            usage: usage.clone(),
        });
        Ok(AssistantTurn {
            content,
            reasoning_content,
            tool_calls,
            finish_reason,
            usage,
            ttft_ms: first_token_ms,
            stream_ms: Some(started.elapsed().as_millis() as u64),
        })
    }
}

fn spawn_line_reader(response: Response) -> mpsc::Receiver<Result<String, String>> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut reader = BufReader::new(response);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    if tx.send(Ok(line.clone())).is_err() {
                        break;
                    }
                }
                Err(err) => {
                    let _ = tx.send(Err(format!("stream read failed: {err}")));
                    break;
                }
            }
        }
    });
    rx
}

fn recv_stream_line(
    rx: &mpsc::Receiver<Result<String, String>>,
    idle_timeout: Duration,
    cancel: &AtomicBool,
) -> Result<Option<String>, ModelError> {
    let mut waited = Duration::ZERO;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(ModelError::Cancelled);
        }
        let slice = Duration::from_millis(100).min(idle_timeout.saturating_sub(waited));
        if slice.is_zero() {
            return Err(ModelError::StreamIdle);
        }
        match rx.recv_timeout(slice) {
            Ok(Ok(line)) => return Ok(Some(line)),
            Ok(Err(message)) => return Err(ModelError::Stream(message)),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                waited += slice;
                if waited >= idle_timeout {
                    return Err(ModelError::StreamIdle);
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(None),
        }
    }
}

pub fn new_session_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0);
    format!("ses_ruy_{:x}_{nanos:x}", std::process::id())
}

fn retry_after(headers: &reqwest::header::HeaderMap) -> Option<Duration> {
    let raw = headers.get("retry-after")?.to_str().ok()?.trim();
    raw.parse::<u64>().ok().map(Duration::from_secs)
}

fn backoff_duration(attempt: u32) -> Duration {
    let base_ms = 200u64.saturating_mul(1u64 << (attempt.saturating_sub(1)).min(4));
    let jitter_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| (elapsed.subsec_nanos() % 100) as u64)
        .unwrap_or(0);
    Duration::from_millis(base_ms + jitter_ms)
}

fn api_error_message(raw_body: &str) -> String {
    if let Ok(envelope) = serde_json::from_str::<ErrorEnvelope>(raw_body)
        && !envelope.error.message.trim().is_empty()
    {
        return envelope.error.message;
    }
    let trimmed = raw_body.trim();
    if trimmed.is_empty() {
        return "empty error body".to_string();
    }
    let mut message: String = trimmed.chars().take(300).collect();
    if trimmed.chars().count() > 300 {
        message.push('…');
    }
    message
}
