use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PgForgeError {
    #[error("Connection not found: {0}")]
    ConnectionNotFound(String),

    #[error("Not connected to server: {0}")]
    NotConnected(String),

    #[error("Connection failed: {0}")]
    ConnectionFailed(String),

    #[error("Query error: {message}")]
    QueryError {
        message: String,
        detail: Option<String>,
        hint: Option<String>,
        code: Option<String>,
        position: Option<u32>,
    },

    #[error("Read-only mode is enabled for this connection")]
    ReadOnlyViolation,

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Storage error: {0}")]
    StorageError(String),

    #[error("Command execution failed: {0}")]
    ProcessError(String),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorPayload {
    pub message: String,
    pub detail: Option<String>,
    pub hint: Option<String>,
    pub code: Option<String>,
    pub position: Option<u32>,
}

impl PgForgeError {
    pub fn from_pg(err: tokio_postgres::Error) -> Self {
        if let Some(db_err) = err.as_db_error() {
            let position = match db_err.position() {
                Some(tokio_postgres::error::ErrorPosition::Original(pos)) => Some(*pos),
                Some(tokio_postgres::error::ErrorPosition::Internal { position, .. }) => {
                    Some(*position)
                }
                None => None,
            };
            PgForgeError::QueryError {
                message: db_err.message().to_string(),
                detail: db_err.detail().map(|s| s.to_string()),
                hint: db_err.hint().map(|s| s.to_string()),
                code: Some(db_err.code().code().to_string()),
                position,
            }
        } else {
            PgForgeError::ConnectionFailed(err.to_string())
        }
    }

    pub fn to_payload(&self) -> ErrorPayload {
        match self {
            PgForgeError::QueryError {
                message,
                detail,
                hint,
                code,
                position,
            } => ErrorPayload {
                message: message.clone(),
                detail: detail.clone(),
                hint: hint.clone(),
                code: code.clone(),
                position: *position,
            },
            other => ErrorPayload {
                message: other.to_string(),
                detail: None,
                hint: None,
                code: None,
                position: None,
            },
        }
    }
}

impl Serialize for PgForgeError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        self.to_payload().serialize(serializer)
    }
}

pub type PgResult<T> = Result<T, PgForgeError>;
