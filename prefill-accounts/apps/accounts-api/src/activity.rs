//! Active users, counted here so that no tracker ever runs inside the apps.
//!
//! A row says "this account used prefill on this day", optionally "in this app". It is written
//! when a session is used, when an app is opened and when an app saves something.
//! `accounts-api stats` prints the totals.

use std::fmt::Write;

use axum::http::{header, HeaderMap};
use sqlx::PgPool;
use uuid::Uuid;

use crate::AppState;

/// History kept: a little over a year, so this month can be compared with the same one last year.
const KEEP_DAYS: i32 = 400;

/// Note that this account was active today. `app` is empty when the app is not known. Counting
/// must never break a request, so a failure is only logged.
pub async fn record(db: &PgPool, user_id: Uuid, app: &str) {
    let res = sqlx::query(
        "INSERT INTO daily_active (day, user_id, app) VALUES ((now() AT TIME ZONE 'utc')::date, $1, $2)
         ON CONFLICT DO NOTHING",
    )
    .bind(user_id)
    .bind(app)
    .execute(db)
    .await;
    if let Err(e) = res {
        tracing::warn!(error = %e, "recording activity failed");
    }
}

/// The app whose address the browser is talking to, by the `Host` the proxy passes on.
pub fn app_of<'a>(state: &'a AppState, headers: &HeaderMap) -> Option<&'a str> {
    let host = headers.get(header::HOST)?.to_str().ok()?;
    state
        .apps
        .iter()
        .find(|a| a.url.split_once("://").is_some_and(|(_, h)| h.eq_ignore_ascii_case(host)))
        .map(|a| a.id.as_str())
}

pub async fn prune(db: &PgPool) -> Result<u64, sqlx::Error> {
    let res = sqlx::query("DELETE FROM daily_active WHERE day < (now() AT TIME ZONE 'utc')::date - $1")
        .bind(KEEP_DAYS)
        .execute(db)
        .await?;
    Ok(res.rows_affected())
}

/// People active in the last `days` days, today included; in one app, or anywhere for `None`.
pub async fn active(db: &PgPool, days: i32, app: Option<&str>) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT count(DISTINCT user_id) FROM daily_active
         WHERE day > (now() AT TIME ZONE 'utc')::date - $1 AND ($2::text IS NULL OR app = $2)",
    )
    .bind(days)
    .bind(app)
    .fetch_one(db)
    .await
}

/// The text `accounts-api stats` prints. Days are UTC.
pub async fn report(db: &PgPool) -> Result<String, sqlx::Error> {
    let (accounts, verified, paid, new_day, new_week, new_month): (i64, i64, i64, i64, i64, i64) = sqlx::query_as(
        "SELECT count(*),
                count(*) FILTER (WHERE email_verified_at IS NOT NULL),
                count(*) FILTER (WHERE plan_id <> 'free'),
                count(*) FILTER (WHERE created_at > now() - interval '1 day'),
                count(*) FILTER (WHERE created_at > now() - interval '7 days'),
                count(*) FILTER (WHERE created_at > now() - interval '30 days')
         FROM users",
    )
    .fetch_one(db)
    .await?;
    let mut out = String::new();
    let _ = writeln!(out, "Accounts  {accounts} total, {verified} verified, {paid} paid");
    let _ = writeln!(out, "Sign-ups  {new_day} in 24 hours, {new_week} in 7 days, {new_month} in 30 days");
    let _ = writeln!(out, "\n{:<16}{:>8}{:>8}{:>8}", "Active users", "today", "7 days", "30 days");
    let apps: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT app FROM daily_active WHERE app <> '' AND day > (now() AT TIME ZONE 'utc')::date - 30 ORDER BY app",
    )
    .fetch_all(db)
    .await?;
    for app in std::iter::once(None).chain(apps.iter().map(|a| Some(a.as_str()))) {
        let _ = writeln!(
            out,
            "{:<16}{:>8}{:>8}{:>8}",
            app.unwrap_or("any app"),
            active(db, 1, app).await?,
            active(db, 7, app).await?,
            active(db, 30, app).await?,
        );
    }
    let days: Vec<(chrono::NaiveDate, i64)> = sqlx::query_as(
        "SELECT d::date, count(DISTINCT a.user_id)
         FROM generate_series((now() AT TIME ZONE 'utc')::date - 13, (now() AT TIME ZONE 'utc')::date, interval '1 day') d
         LEFT JOIN daily_active a ON a.day = d::date
         GROUP BY d ORDER BY d",
    )
    .fetch_all(db)
    .await?;
    let _ = writeln!(out, "\nLast 14 days");
    for (day, n) in days {
        let _ = writeln!(out, "{day}{n:>8}");
    }
    Ok(out)
}
