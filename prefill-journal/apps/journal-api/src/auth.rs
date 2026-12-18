//! Who is signed in. Sign-in, sessions, plans and storage limits belong to the shared prefill
//! account service; this asks it through the `prefill-account` library.

use axum::http::HeaderMap;
pub use prefill_account::Session;

use crate::{util::ApiError, AppState};

impl From<prefill_account::Error> for ApiError {
    fn from(e: prefill_account::Error) -> Self {
        ApiError(e.status(), e.code())
    }
}

/// The person behind this request, or 401.
pub async fn me(state: &AppState, headers: &HeaderMap) -> Result<Session, ApiError> {
    let me = state.accounts.session(headers).await?;
    crate::observe::identify(me.id);
    Ok(me)
}

pub(crate) fn db_error(e: sqlx::Error) -> ApiError {
    tracing::error!(error = %e, "database error");
    ApiError::SERVER
}
