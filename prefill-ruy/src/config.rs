//! Settings loaded from `$RUY_HOME/settings.json` with environment overrides.

use std::fmt;
use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

use crate::model::{
    DEFAULT_BASE_URL, DEFAULT_MODEL, DEFAULT_STREAM_IDLE_TIMEOUT_MS, ProviderConfig,
};

#[derive(Debug)]
pub enum ConfigError {
    MissingApiKey,
    HomeUnavailable,
    Read { path: PathBuf, message: String },
    Parse { path: PathBuf, message: String },
    Invalid(String),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::MissingApiKey => write!(
                f,
                "OPENCODE_API_KEY is not set. Create a personal API key at https://opencode.ai/console \
                 (Account -> Personal API keys) and export it as OPENCODE_API_KEY, or put `api_key` in ~/.ruy/settings.json"
            ),
            ConfigError::HomeUnavailable => {
                write!(f, "cannot find a home directory: set HOME or RUY_HOME")
            }
            ConfigError::Read { path, message } => {
                write!(
                    f,
                    "cannot read settings file `{}`: {message}",
                    path.display()
                )
            }
            ConfigError::Parse { path, message } => {
                write!(f, "invalid settings file `{}`: {message}", path.display())
            }
            ConfigError::Invalid(message) => write!(f, "invalid configuration: {message}"),
        }
    }
}

impl std::error::Error for ConfigError {}

/// Default directory for Ruy state (`RUY_HOME` overrides `~/.ruy`).
pub fn ruy_home() -> Result<PathBuf, ConfigError> {
    if let Some(value) = env_trimmed("RUY_HOME") {
        return Ok(PathBuf::from(value));
    }
    if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);
        if !home.as_os_str().is_empty() {
            return Ok(home.join(".ruy"));
        }
    }
    Err(ConfigError::HomeUnavailable)
}

fn env_trimmed(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

#[derive(Debug, Clone)]
pub struct Settings {
    pub provider: ProviderConfig,
    pub context_window: Option<usize>,
    pub budget_usd: Option<f64>,
    pub ruy_home: PathBuf,
}

#[derive(Debug, Default, Deserialize)]
struct SettingsFile {
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    reasoning_effort: Option<String>,
    #[serde(default)]
    context_window: Option<usize>,
    #[serde(default)]
    max_output_tokens: Option<u32>,
    #[serde(default)]
    budget_usd: Option<f64>,
    #[serde(default)]
    stream_idle_timeout_ms: Option<u64>,
}

fn clean(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

impl Settings {
    /// Load `~/.ruy/settings.json` (if present), then let env vars override.
    pub fn load() -> Result<Self, ConfigError> {
        let ruy_home = ruy_home()?;
        let path = ruy_home.join("settings.json");
        let file: SettingsFile = if path.is_file() {
            let raw = fs::read_to_string(&path).map_err(|err| ConfigError::Read {
                path: path.clone(),
                message: err.to_string(),
            })?;
            serde_json::from_str(&raw).map_err(|err| ConfigError::Parse {
                path: path.clone(),
                message: err.to_string(),
            })?
        } else {
            SettingsFile::default()
        };

        let api_key = env_trimmed("OPENCODE_API_KEY")
            .or_else(|| clean(file.api_key))
            .ok_or(ConfigError::MissingApiKey)?;

        let base_url = env_trimmed("RUY_BASE_URL")
            .or_else(|| clean(file.base_url))
            .unwrap_or_else(|| DEFAULT_BASE_URL.to_string());

        let model = env_trimmed("RUY_MODEL")
            .or_else(|| clean(file.model))
            .unwrap_or_else(|| DEFAULT_MODEL.to_string());

        let reasoning_effort =
            env_trimmed("RUY_REASONING_EFFORT").or_else(|| clean(file.reasoning_effort));

        let max_output_tokens = match env_trimmed("RUY_MAX_OUTPUT_TOKENS") {
            Some(value) => Some(parse_positive_u32("RUY_MAX_OUTPUT_TOKENS", &value)?),
            None => match file.max_output_tokens {
                Some(value) if value > 0 => Some(value),
                Some(_) => {
                    return Err(ConfigError::Invalid(
                        "max_output_tokens must be at least 1".to_string(),
                    ));
                }
                None => None,
            },
        };

        let context_window = match env_trimmed("RUY_CONTEXT_WINDOW") {
            Some(value) => Some(parse_positive_usize("RUY_CONTEXT_WINDOW", &value)?),
            None => match file.context_window {
                Some(value) if value > 0 => Some(value),
                Some(_) => {
                    return Err(ConfigError::Invalid(
                        "context_window must be at least 1".to_string(),
                    ));
                }
                None => None,
            },
        };

        let budget_usd = match env_trimmed("RUY_BUDGET_USD") {
            Some(value) => Some(parse_positive_f64("RUY_BUDGET_USD", &value)?),
            None => match file.budget_usd {
                Some(value) if value.is_finite() && value > 0.0 => Some(value),
                Some(_) => {
                    return Err(ConfigError::Invalid(
                        "budget_usd must be a positive number".to_string(),
                    ));
                }
                None => None,
            },
        };

        let stream_idle_timeout_ms = match env_trimmed("RUY_STREAM_IDLE_TIMEOUT_MS") {
            Some(value) => parse_positive_u64("RUY_STREAM_IDLE_TIMEOUT_MS", &value)?,
            None => match file.stream_idle_timeout_ms {
                Some(value) if value > 0 => value,
                Some(_) => {
                    return Err(ConfigError::Invalid(
                        "stream_idle_timeout_ms must be at least 1".to_string(),
                    ));
                }
                None => DEFAULT_STREAM_IDLE_TIMEOUT_MS,
            },
        };

        let mut provider = ProviderConfig::new(api_key, base_url, model);
        provider.reasoning_effort = reasoning_effort;
        provider.max_output_tokens = max_output_tokens;
        provider.stream_idle_timeout_ms = stream_idle_timeout_ms;

        Ok(Self {
            provider,
            context_window,
            budget_usd,
            ruy_home,
        })
    }
}

fn parse_positive_u32(name: &str, value: &str) -> Result<u32, ConfigError> {
    value
        .parse::<u32>()
        .ok()
        .filter(|parsed| *parsed > 0)
        .ok_or_else(|| {
            ConfigError::Invalid(format!("{name} must be a positive integer, got `{value}`"))
        })
}

fn parse_positive_usize(name: &str, value: &str) -> Result<usize, ConfigError> {
    value
        .parse::<usize>()
        .ok()
        .filter(|parsed| *parsed > 0)
        .ok_or_else(|| {
            ConfigError::Invalid(format!("{name} must be a positive integer, got `{value}`"))
        })
}

fn parse_positive_u64(name: &str, value: &str) -> Result<u64, ConfigError> {
    value
        .parse::<u64>()
        .ok()
        .filter(|parsed| *parsed > 0)
        .ok_or_else(|| {
            ConfigError::Invalid(format!("{name} must be a positive integer, got `{value}`"))
        })
}

fn parse_positive_f64(name: &str, value: &str) -> Result<f64, ConfigError> {
    value
        .parse::<f64>()
        .ok()
        .filter(|parsed| parsed.is_finite() && *parsed > 0.0)
        .ok_or_else(|| {
            ConfigError::Invalid(format!("{name} must be a positive number, got `{value}`"))
        })
}
