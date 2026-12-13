use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use thiserror::Error;

/// Errors that can occur while fetching or parsing data from an upstream market adapter.
#[derive(Debug, Error)]
pub enum MarketError {
    #[error("{market} HTTP request failed: {source}")]
    Http {
        market: String,
        #[source]
        source: reqwest::Error,
    },

    #[allow(dead_code)]
    #[error("{market} request timed out after {timeout_secs}s")]
    Timeout { market: String, timeout_secs: u64 },

    #[error("{market} returned HTTP {status}: {message}")]
    UpstreamStatus {
        market: String,
        status: u16,
        message: String,
    },

    #[error("{market} payload parse error: {message}")]
    Parse { market: String, message: String },

    #[allow(dead_code)]
    #[error("{market} unexpected error: {source}")]
    Unexpected {
        market: String,
        #[source]
        source: anyhow::Error,
    },
}

/// HTTP API errors returned to clients as structured JSON responses.
#[derive(Debug, Error)]
pub enum ApiError {
    #[error("{0}")]
    InvalidQuery(String),

    #[allow(dead_code)]
    #[error("internal server error: {0}")]
    Internal(String),
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    code: &'static str,
    error: String,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, message) = match self {
            ApiError::InvalidQuery(msg) => (StatusCode::BAD_REQUEST, "INVALID_QUERY", msg),
            ApiError::Internal(msg) => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", msg),
        };

        (status, Json(ErrorBody { code, error: message })).into_response()
    }
}
