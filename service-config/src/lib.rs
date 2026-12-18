use sentry::{Hub, SentryFutureExt};
use std::{collections::HashMap, env::VarError, future::Future, path::Path};

/// Per-service settings, captured before startup.
pub struct Config(HashMap<String, String>);

impl Config {
    pub fn from_env() -> Self {
        Self(std::env::vars().collect())
    }

    /// Load settings directly, without modifying or inheriting process environment.
    pub fn from_file(path: &Path) -> anyhow::Result<Self> {
        Ok(Self(
            dotenvy::from_path_iter(path)?.collect::<Result<_, _>>()?,
        ))
    }

    /// Override a setting in this service's captured configuration.
    pub fn set(&mut self, name: &str, value: String) {
        self.0.insert(name.to_owned(), value);
    }

    pub fn var(&self, name: &str) -> Result<String, VarError> {
        self.0.get(name).cloned().ok_or(VarError::NotPresent)
    }

    pub fn get(&self, name: &str) -> String {
        self.var(name).unwrap_or_default()
    }
}

/// Preserve the current service's error reporting scope in background work.
pub fn spawn<F>(future: F) -> tokio::task::JoinHandle<F::Output>
where
    F: Future + Send + 'static,
    F::Output: Send + 'static,
{
    tokio::spawn(future.bind_hub(Hub::current()))
}
