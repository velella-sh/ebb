//! Ported from `src/cli/context.ts`. Argument parsing and the `fail`/`inputError` closures live in E6.

use crate::cli::format::color::Colors;
use std::io::{Read, Write};

pub struct CliIo<'a> {
    pub stdout: &'a mut dyn Write,
    pub stderr: &'a mut dyn Write,
    pub stdin: Option<&'a mut dyn Read>,
}

/// The values of `commandOptions`, with their defaults.
#[derive(Clone, Debug, Default)]
pub struct CliValues {
    pub json: bool,
    pub format: Option<String>,
    pub as_of: Option<String>,
    pub lts_only: bool,
    pub within: Option<String>,
    pub fail_within: Option<String>,
    pub months: Option<String>,
    pub countdown: bool,
    pub older_than: Option<String>,
    pub max_age: Option<String>,
    pub ecosystem: Option<String>,
    pub purl: Option<String>,
    pub event: Option<String>,
    pub signature: Option<String>,
    pub fail_on: Option<String>,
    pub min_confidence: Option<String>,
    pub lines: Option<String>,
    pub check: bool,
    pub rollback: bool,
    pub if_older_than: Option<String>,
    pub channel: Option<String>,
    pub allow_downgrade: bool,
    pub data_version: Option<String>,
    pub since: Option<String>,
    pub fetch: bool,
    pub color: bool,
    pub no_color: bool,
    pub no_hint: bool,
    pub offline: bool,
    pub from: Option<String>,
    pub to: Option<String>,
    pub from_data: Option<String>,
    pub to_data: Option<String>,
    pub delta: Option<String>,
    pub base: Option<String>,
    pub quiet: bool,
    pub print_config: Option<String>,
    pub self_test: bool,
    pub help: bool,
    pub version: bool,
}

/// `outputDefaults`
pub const DEFAULT_FORMAT: OutputFormat = OutputFormat::Text;
pub const DEFAULT_FAIL_ON: &str = "deprecated";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OutputFormat {
    Text,
    Markdown,
    Json,
    Ical,
    Openmetrics,
}

pub struct CommandContext<'a> {
    pub first: String,
    pub positionals: Vec<String>,
    pub values: CliValues,
    pub io: CliIo<'a>,
    pub json: bool,
    pub format: OutputFormat,
    pub enable_color: bool,
    pub colors: Colors,
    pub no_hint: bool,
    pub fail_on: String,
    pub min_confidence: Option<String>,
}
