//! Ported from `src/errors.ts`.

use crate::types::string_enum;
use serde::Serialize;

string_enum!(
    /// Machine-readable identifier for an Ebb error. A code is never renamed.
    EbbErrorCode {
        InvalidPurl = "invalid-purl", InvalidVersion = "invalid-version",
        InvalidDataVersion = "invalid-data-version", DataUnavailable = "data-unavailable",
        DataUpdateFailed = "data-update-failed", InvalidDate = "invalid-date",
        PackageFileNotFound = "package-file-not-found", RuleNotFound = "rule-not-found",
        Internal = "internal", Offline = "offline", NoNetwork = "no-network", DnsFailure = "dns-failure",
        ProxyError = "proxy-error", RateLimited = "rate-limited", CacheReadOnly = "cache-read-only",
    }
);

pub fn docs_link(code: EbbErrorCode) -> String {
    format!("https://velella.sh/ebb/errors/#{code}")
}

/// An error with a stable reason code. TypeScript's subclasses and foreign errors are this type too.
#[derive(Clone, Debug, PartialEq)]
pub struct EbbError {
    pub code: EbbErrorCode,
    pub message: String,
    pub suggested_step: Option<String>,
}

impl EbbError {
    /// `new EbbError(code, message)`: the message gains the documentation link.
    pub fn new(code: EbbErrorCode, message: impl Into<String>) -> Self {
        let mut message = message.into();
        let link = docs_link(code);
        if !message.ends_with(&link) {
            message = format!("{message} {link}");
        }
        Self::plain(code, message)
    }

    /// A TypeScript subclass of `EbbError` (or a foreign error): the message is kept as it is.
    pub fn plain(code: EbbErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            suggested_step: None,
        }
    }
}

impl std::fmt::Display for EbbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for EbbError {}

/// A missing file is `package-file-not-found`, anything else `internal`, as Node's `ENOENT` is.
impl From<std::io::Error> for EbbError {
    fn from(error: std::io::Error) -> Self {
        let code = if error.kind() == std::io::ErrorKind::NotFound {
            EbbErrorCode::PackageFileNotFound
        } else {
            EbbErrorCode::Internal
        };
        Self::plain(code, error.to_string())
    }
}

fn fix_for(code: EbbErrorCode) -> &'static str {
    use EbbErrorCode::*;
    match code {
        InvalidPurl => "Supply a valid package URL such as \"pkg:npm/request\".",
        InvalidVersion => {
            "Supply a version in the scheme used by the package, either separately or in the PURL."
        }
        InvalidDataVersion => {
            "Supply a published data version such as 2026.12.04 or omit it to use the latest."
        }
        DataUnavailable => "Use the bundled data or run ebb update to populate the local cache.",
        DataUpdateFailed => "Check the update source or signature and retry.",
        InvalidDate => "Supply a real UTC calendar date in YYYY-MM-DD format.",
        PackageFileNotFound => {
            "Check the file path and reinstall @velella/ebb if bundled files are missing."
        }
        RuleNotFound => "Use ebb rules with the package identifier to find the registered rule ID.",
        Internal => "Report the error at https://github.com/velella-sh/ebb/issues/new.",
        Offline => "Remove --offline or EBB_OFFLINE to allow network updates.",
        NoNetwork => "Restore network access or run ebb update --from with a local bundle.",
        DnsFailure => "Check DNS and the hostname in the configured update URL.",
        ProxyError => "Check the configured proxy URL and authentication.",
        RateLimited => "Wait for the update host's rate limit to reset before retrying.",
        CacheReadOnly => "Set EBB_DATA_DIR to a writable cache directory.",
    }
}

/// Field order is the order TypeScript serializes.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ErrorDetails {
    pub code: EbbErrorCode,
    pub message: String,
    pub fix: String,
    pub docs: String,
}

/// JavaScript's `replace(/[\r\n]+/g, " ").trim()`.
fn one_line(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut breaking = false;
    for c in text.chars() {
        if c == '\r' || c == '\n' {
            if !breaking {
                out.push(' ');
            }
            breaking = true;
        } else {
            out.push(c);
            breaking = false;
        }
    }
    out.trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
        .to_owned()
}

pub fn error_details(error: &EbbError, remedy: Option<&str>) -> ErrorDetails {
    let code = error.code;
    let docs = docs_link(code);
    let mut cause = error.message.as_str();
    cause = cause.strip_suffix(&format!(" {docs}")).unwrap_or(cause);
    let step = error.suggested_step.as_deref();
    if let Some(step) = step.filter(|step| !step.is_empty()) {
        cause = cause
            .strip_suffix(&format!(" Suggested next step: {step}"))
            .unwrap_or(cause);
    }
    let message = one_line(cause);
    let fix = one_line(remedy.or(step).unwrap_or(fix_for(code)));
    let message = if message.is_empty() {
        "Unspecified error".to_owned()
    } else {
        message
    };
    ErrorDetails {
        code,
        message,
        fix,
        docs,
    }
}

pub fn error_text(details: &ErrorDetails) -> String {
    format!(
        "Error: {}\nFix: {}\nDocs: {}",
        details.message, details.fix, details.docs
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn includes_all_15_error_codes() {
        let mut actual: Vec<_> = EbbErrorCode::ALL.iter().map(|c| c.as_str()).collect();
        let mut expected = vec![
            "invalid-purl",
            "invalid-version",
            "invalid-data-version",
            "data-unavailable",
            "data-update-failed",
            "invalid-date",
            "package-file-not-found",
            "rule-not-found",
            "internal",
            "offline",
            "no-network",
            "dns-failure",
            "proxy-error",
            "rate-limited",
            "cache-read-only",
        ];
        actual.sort();
        expected.sort();
        assert_eq!(actual, expected);
    }

    #[test]
    fn details_drop_the_link_and_fold_lines() {
        let error = EbbError::new(EbbErrorCode::InvalidDate, "bad\r\n\ndate");
        assert!(error.message.ends_with("#invalid-date"));
        let details = error_details(&error, None);
        assert_eq!(details.message, "bad date");
        assert_eq!(
            error_text(&details),
            "Error: bad date\nFix: Supply a real UTC calendar date in YYYY-MM-DD format.\nDocs: https://velella.sh/ebb/errors/#invalid-date"
        );
    }
}
