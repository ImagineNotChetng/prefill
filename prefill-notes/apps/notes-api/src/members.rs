//! The people who use Notes, and what Notes stores for them.
//!
//! Accounts, plans and the storage limit live in the shared prefill account service. Notes keeps
//! a row per person here so their writes can be put in a queue (one at a time, per person), and
//! reserves storage there before it stores anything, so the plan's limit holds across every app.
//!
//! - Growing: reserve with the account service first, then write. If the write fails, give the
//!   bytes back. If giving them back fails too, the hourly recount fixes it.
//! - Shrinking: write first, then give the bytes back.
//! - Hourly: send what Notes really stores per person, which fixes any drift.
//! - `POST /internal/purge`: the account service asks Notes to delete everything of someone's
//!   before it deletes their account.

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use prefill_account::{Purge, Usage};
use sqlx::PgPool;
use uuid::Uuid;

use crate::{auth, util::{ApiError, Done}, AppState};

/// Lock this person's row for the rest of the transaction, adding it on first use, so their
/// writes are applied one at a time and each sees the last one's sizes.
pub async fn lock(tx: &mut sqlx::Transaction<'_, sqlx::Postgres>, user: Uuid) -> Result<(), ApiError> {
    sqlx::query("INSERT INTO members (user_id) VALUES ($1) ON CONFLICT DO NOTHING")
        .bind(user)
        .execute(&mut **tx)
        .await
        .map_err(auth::db_error)?;
    sqlx::query("SELECT 1 FROM members WHERE user_id = $1 FOR UPDATE")
        .bind(user)
        .execute(&mut **tx)
        .await
        .map_err(auth::db_error)?;
    Ok(())
}

/// Reserve `delta` bytes when it grows (refused with 413 `storage_full` when the plan is full
/// across every app). Returns the usage after it, when the account service was asked.
pub async fn reserve(state: &AppState, user: Uuid, delta: i64) -> Result<Option<Usage>, ApiError> {
    if delta <= 0 {
        return Ok(None);
    }
    Ok(Some(state.accounts.reserve(user, delta, Uuid::new_v4()).await?))
}

/// Give back bytes after a delete or a failed write. Never fails the request: a count left too
/// high is fixed by the hourly recount, and being too high only ever refuses, never loses.
pub async fn give_back(state: &AppState, user: Uuid, bytes: i64) -> Option<Usage> {
    if bytes <= 0 {
        return None;
    }
    match state.accounts.release(user, bytes).await {
        Ok(u) => Some(u),
        Err(e) => {
            tracing::warn!(%user, bytes, error = ?e, "could not give storage back; the recount will");
            None
        }
    }
}

/// What Notes stores for each person: live records plus every file, finished or still
/// uploading (an upload counts from the moment it is reserved).
pub async fn totals(db: &PgPool) -> anyhow::Result<Vec<(Uuid, i64)>> {
    Ok(sqlx::query_as(
        "SELECT m.user_id,
                (COALESCE((SELECT sum(octet_length(ciphertext)) FROM records r WHERE r.user_id = m.user_id AND NOT r.deleted), 0)
               + COALESCE((SELECT sum(size) FROM blobs b WHERE b.user_id = m.user_id), 0)
               + COALESCE((SELECT sum(octet_length(s.ciphertext)) FROM shares s WHERE s.owner_id = m.user_id), 0))::BIGINT
         FROM members m",
    )
    .fetch_all(db)
    .await?)
}

/// Send the account service what Notes really stores, which fixes any drift.
pub async fn recount(state: &AppState) -> anyhow::Result<u64> {
    let totals = totals(&state.db).await?;
    state.accounts.recount(&totals).await.map_err(|e| anyhow::anyhow!("recount refused: {e:?}"))
}

/// Delete everything Notes holds for someone: their files first (so a failure leaves the rows
/// to try again), then their records and their row. Safe to call twice.
pub async fn purge(State(state): State<AppState>, headers: HeaderMap, Json(req): Json<Purge>) -> Result<Json<Done>, ApiError> {
    if !state.accounts.is_internal(&headers) {
        return Err(ApiError(StatusCode::FORBIDDEN, "forbidden"));
    }
    crate::blobs::purge_user(&state, req.user_id).await?;
    let mut tx = state.db.begin().await.map_err(auth::db_error)?;
    for q in [
        "DELETE FROM share_grants WHERE user_id = $1",
        "DELETE FROM shares WHERE owner_id = $1",
        "DELETE FROM blobs WHERE user_id = $1",
        "DELETE FROM records WHERE user_id = $1",
        "DELETE FROM members WHERE user_id = $1",
    ] {
        sqlx::query(q).bind(req.user_id).execute(&mut *tx).await.map_err(auth::db_error)?;
    }
    tx.commit().await.map_err(auth::db_error)?;
    tracing::info!(user = %req.user_id, "deleted everything for an account being deleted");
    Ok(Json(Done { ok: true }))
}
