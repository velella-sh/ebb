//! Ported from `src/bin.ts`: help and the version answer before anything else is read.
//!
//! The Node version gate has no counterpart: the binary never starts Node.

use std::io::Write as _;

use crate::cli::help::HELP_TEXT;
use crate::version::VERSION;

/// The whole process: arguments in, exit code out.
pub fn run(args: &[String]) -> u8 {
    let flag = match args {
        [flag] => Some(flag.as_str()),
        _ => None,
    };
    let text = if matches!(flag, Some("--version" | "-v" | "version")) {
        format!("ebb {VERSION}\n")
    } else if args.is_empty() || matches!(flag, Some("--help" | "-h" | "help")) {
        HELP_TEXT.to_owned()
    } else {
        return crate::cli::start_cli(args);
    };
    let _ = std::io::stdout().write_all(text.as_bytes());
    0
}
