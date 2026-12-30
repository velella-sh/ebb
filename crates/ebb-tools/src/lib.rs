//! Maintainer tooling and scheduled CI. Nothing here ships to users; `velella-ebb` never depends on it.

pub mod build;
pub mod coverage;
pub mod docs;
pub mod http;
pub mod importers;
mod js;
pub mod metrics;
pub mod output;
pub mod recording;
pub mod release;
pub mod rule_checks;
pub mod rules;
pub mod safety;
pub mod sources;
pub mod vendor_drift;

use std::fmt;

/// A failure an importer reports to the maintainer: the message is the whole story.
#[derive(Debug)]
pub struct Error(pub String);

impl Error {
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Self(error.to_string())
    }
}

impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Self(error.to_string())
    }
}

pub type Result<T> = std::result::Result<T, Error>;
