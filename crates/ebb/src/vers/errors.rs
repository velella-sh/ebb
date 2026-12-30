//! Ported from `src/vers/errors.ts`.

use crate::errors::{EbbError, EbbErrorCode};

/// An invalid VERS range, scheme or constraint version (`VersError`).
pub fn vers_error(message: impl Into<String>) -> EbbError {
    EbbError::plain(EbbErrorCode::InvalidVersion, message)
}
