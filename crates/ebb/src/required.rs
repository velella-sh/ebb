//! Ported from `src/required.ts`.

use crate::errors::{EbbError, EbbErrorCode};

pub fn required<T>(value: Option<T>, what: &str) -> Result<T, EbbError> {
    value.ok_or_else(|| EbbError::new(EbbErrorCode::Internal, format!("missing {what}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_helper() {
        let error = required::<u8>(None, "expected-key").unwrap_err();
        assert_eq!(error.code, EbbErrorCode::Internal);
        assert!(error.message.starts_with("missing expected-key"));
        assert_eq!(required(Some(123), "number"), Ok(123));
        assert_eq!(required(Some(false), "boolean"), Ok(false));
        assert_eq!(required(Some(""), "string"), Ok(""));
    }
}
