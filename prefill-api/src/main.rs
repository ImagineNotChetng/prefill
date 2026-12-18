use anyhow::{Context, Result};
use prefill_service_config::Config;
use sentry::{Hub, Scope, SentryFutureExt};
use std::{path::Path, sync::Arc};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter, Layer};

fn load(path: &str) -> Result<Config> {
    Config::from_file(Path::new(path)).with_context(|| format!("loading {path}"))
}

/// Validate identities before any pool connects or migrations run.
fn validate_services(
    accounts: &Config,
    notes: &Config,
    drive: &Config,
    journal: &Config,
    tasks: &Config,
) -> Result<()> {
    for (name, config) in [
        ("notes", notes),
        ("drive", drive),
        ("journal", journal),
        ("tasks", tasks),
    ] {
        let id = config.get("APP_ID");
        anyhow::ensure!(
            id == name || (name != "drive" && id.is_empty()),
            "{name} config requires APP_ID={name}"
        );
    }
    anyhow::ensure!(
        !drive.get("DATABASE_SCHEMA").is_empty(),
        "drive config requires DATABASE_SCHEMA"
    );

    let services = [
        ("accounts", accounts, "prefill_accounts"),
        ("notes", notes, "prefill_notes"),
        ("drive", drive, "prefill_drive"),
        ("journal", journal, "prefill_journal"),
        ("tasks", tasks, "prefill_tasks"),
    ];
    let mut schemas = std::collections::HashSet::new();
    let mut binds = std::collections::HashSet::new();
    for (name, config, default_schema) in services {
        let schema = config
            .var("DATABASE_SCHEMA")
            .unwrap_or_else(|_| default_schema.into());
        anyhow::ensure!(
            schemas.insert(schema.clone()),
            "duplicate DATABASE_SCHEMA={schema} for {name}"
        );
        let bind = config.get("BIND_ADDR");
        anyhow::ensure!(!bind.is_empty(), "{name} config requires BIND_ADDR");
        let address = bind
            .parse::<std::net::SocketAddr>()
            .with_context(|| format!("invalid BIND_ADDR for {name}"))?;
        anyhow::ensure!(
            binds.insert(address),
            "duplicate BIND_ADDR={address} for {name}"
        );
    }
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    if args.len() == 1 && args[0] == "vapid-keys" {
        tasks_api::print_new_keys();
        return Ok(());
    }
    if args.len() == 2 && args[0] == "stats" {
        return runtime.block_on(accounts_api::stats(&load(&args[1])?));
    }
    anyhow::ensure!(
        args.len() == 5,
        "usage: prefill-api accounts.env notes.env drive.env journal.env tasks.env"
    );
    let accounts = load(&args[0])?;
    let notes = load(&args[1])?;
    let drive = load(&args[2])?;
    let journal = load(&args[3])?;
    let tasks = load(&args[4])?;
    validate_services(&accounts, &notes, &drive, &journal, &tasks)?;

    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| {
        EnvFilter::new(
            "accounts_api=info,notes_api=info,journal_api=info,tasks_api=info,tower_http=info",
        )
    });
    let json = std::env::var("LOG_FORMAT").is_ok_and(|v| v == "json");
    let lines = if json {
        tracing_subscriber::fmt::layer().json().boxed()
    } else {
        tracing_subscriber::fmt::layer().boxed()
    };
    tracing_subscriber::registry()
        .with(filter)
        .with(lines)
        .with(sentry::integrations::tracing::ErrorLayer::new())
        .with(sentry::integrations::tracing::BreadcrumbLayer::new())
        .init();

    let services = [
        (
            "accounts",
            &accounts,
            accounts_api::reporter as fn(&Config, &str) -> _,
        ),
        ("notes", &notes, notes_api::reporter),
        ("drive", &drive, notes_api::reporter),
        ("journal", &journal, journal_api::reporter),
        ("tasks", &tasks, tasks_api::reporter),
    ];
    let (hubs, _reporters): (Vec<_>, Vec<_>) = services
        .into_iter()
        .map(|(name, config, reporter)| {
            let hub = Arc::new(Hub::new(None, Arc::new(Scope::default())));
            let guard = Hub::run(hub.clone(), || reporter(config, name));
            (hub, guard)
        })
        .unzip();

    runtime.block_on(async move {
        // The first Accounts lapse sweep may run immediately. Wait until all
        // storage migrations have completed and every storage listener is bound.
        // try_join cancels the wait if any service fails during startup.
        let ready = Arc::new(tokio::sync::Barrier::new(5));
        let start_accounts = async {
            ready.wait().await;
            accounts_api::run(accounts).await
        };
        tokio::try_join!(
            start_accounts.bind_hub(hubs[0].clone()),
            notes_api::run_with_ready(notes, Some(ready.clone())).bind_hub(hubs[1].clone()),
            notes_api::run_with_ready(drive, Some(ready.clone())).bind_hub(hubs[2].clone()),
            journal_api::run_with_ready(journal, Some(ready.clone())).bind_hub(hubs[3].clone()),
            tasks_api::run_with_ready(tasks, Some(ready.clone())).bind_hub(hubs[4].clone()),
        )?;
        Ok(())
    })
}
