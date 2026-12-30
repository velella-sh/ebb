//! Ported from `src/validate/report.ts`.

use serde_json::json;

use super::discover::Diagnostic;
use super::js;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Text,
    Json,
    Github,
}

fn escape_data(text: &str) -> String {
    text.replace('%', "%25")
        .replace('\r', "%0D")
        .replace('\n', "%0A")
}

fn escape_property(text: &str) -> String {
    escape_data(text).replace(':', "%3A").replace(',', "%2C")
}

pub fn validation_report(format: Format, file: &str, diagnostics: &[Diagnostic]) -> String {
    let valid = diagnostics.is_empty();
    if format == Format::Json {
        let report = json!({ "valid": valid, "file": file, "diagnostics": diagnostics });
        return format!("{}\n", js::stringify(&report, 2));
    }
    if valid {
        let file = if format == Format::Github {
            escape_data(file)
        } else {
            file.to_owned()
        };
        return format!("Valid: {file}\n");
    }
    let lines: Vec<String> = diagnostics
        .iter()
        .map(|found| {
            let pointer = if found.pointer.is_empty() {
                "(root)"
            } else {
                &found.pointer
            };
            let detail = format!("[{}] {pointer} {}", found.id, found.message);
            if format == Format::Github {
                format!(
                    "::error file={},line={}::{}",
                    escape_property(&found.file),
                    found.line,
                    escape_data(&detail)
                )
            } else {
                format!("{}:{}: {detail}", found.file, found.line)
            }
        })
        .collect();
    lines.join("\n") + "\n"
}
