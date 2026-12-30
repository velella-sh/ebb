//! Ported from `src/mcp/tools/check_install.ts`.

use serde_json::{Map, Value, json};

use super::check_all::{check_items, structured};
use super::{as_of_arg, error, reply_json, text, trimmed};
use crate::errors::{EbbError, EbbErrorCode};
use crate::mcp::format::format_check_all_result;
use crate::purl::js_trim;
use crate::types::result::CheckAllItem;

/// JavaScript's `\s`.
fn is_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

pub fn tokenize_command_line(command: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let (mut single, mut double) = (false, false);
    for c in command.chars() {
        if c == '\'' && !double {
            single = !single;
        } else if c == '"' && !single {
            double = !double;
        } else if is_space(c) && !single && !double {
            if !current.is_empty() {
                tokens.push(std::mem::take(&mut current));
            }
        } else {
            current.push(c);
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn refused(message: impl Into<String>) -> EbbError {
    error(EbbErrorCode::InvalidPurl, message)
}

/// `name@version`, `*` without a version.
fn at_version(ecosystem: &str, token: &str) -> (String, Option<String>) {
    match token.split_once('@') {
        Some((name, version)) => (
            format!("pkg:{ecosystem}/{name}"),
            Some(if version.is_empty() { "*" } else { version }.to_owned()),
        ),
        None => (format!("pkg:{ecosystem}/{token}"), None),
    }
}

fn npm_item(token: &str) -> CheckAllItem {
    let (purl, version) = match token.strip_prefix('@') {
        Some(scoped) => {
            let (name, version) = scoped.split_once('@').unwrap_or((scoped, "*"));
            let purl = match name.split_once('/') {
                Some((scope, name)) => format!("pkg:npm/%40{scope}/{name}"),
                None => format!("pkg:npm/@{name}"),
            };
            (purl, Some(version.to_owned()))
        }
        None => at_version("npm", token),
    };
    CheckAllItem {
        purl,
        version: version.filter(|v| !v.is_empty()).unwrap_or("*".to_owned()),
    }
}

fn pypi_item(token: &str) -> Option<CheckAllItem> {
    let mut clean = token.to_owned();
    if let Some(start) = clean.find('[')
        && let Some(end) = clean[start..].find(']')
    {
        clean.replace_range(start..=start + end, "");
    }
    let Some(at) = clean.find(['=', '>', '<', '~', '!', '@']) else {
        return Some(CheckAllItem {
            purl: format!("pkg:pypi/{}", js_trim(&clean)),
            version: "*".to_owned(),
        });
    };
    let name = js_trim(&clean[..at]);
    let rest = js_trim(&clean[at..]);
    let version = rest.strip_prefix("==").map_or(rest, js_trim);
    let version = if version.is_empty() { "*" } else { version };
    (!name.is_empty()).then(|| CheckAllItem {
        purl: format!("pkg:pypi/{name}"),
        version: version.to_owned(),
    })
}

/// The packages named by an install command, and their ecosystem.
pub fn parse_install_command(command: &str) -> Result<(Vec<CheckAllItem>, &'static str), EbbError> {
    let tokens = tokenize_command_line(js_trim(command));
    if tokens.is_empty() {
        return Err(refused("Command cannot be empty."));
    }
    let mut tokens = tokens.as_slice();
    for wrapper in ["sudo", "npx"] {
        if tokens.first().is_some_and(|token| token == wrapper) {
            tokens = &tokens[1..];
        }
    }
    let Some(first) = tokens.first() else {
        return Err(refused("Command cannot be empty after stripping wrappers."));
    };
    let tool = first.to_lowercase();
    let (ecosystem, subcommands, expected): (_, &[&str], _) = match tool.as_str() {
        "npm" => (
            "npm",
            &["install", "i", "add"],
            "\"install\", \"i\", or \"add\"",
        ),
        "pnpm" => (
            "npm",
            &["add", "install", "i"],
            "\"add\", \"install\", or \"i\"",
        ),
        "yarn" => ("npm", &["add"], "\"add\""),
        "bun" => (
            "npm",
            &["add", "i", "install"],
            "\"add\", \"i\", or \"install\"",
        ),
        "pip" | "pip3" => ("pypi", &["install"], "\"install\""),
        "cargo" => ("cargo", &["add"], "\"add\""),
        "go" => ("golang", &["get"], "\"get\""),
        _ => {
            return Err(refused(format!(
                "Unsupported install command \"{tool}\". Supported package managers: npm, pnpm, yarn, bun add, pip install, cargo add, go get."
            )));
        }
    };
    let sub = tokens.get(1).map(|token| token.to_lowercase());
    if !sub.as_deref().is_some_and(|sub| subcommands.contains(&sub)) {
        let named = if tool == "pip3" { "pip" } else { &tool };
        let found = sub.as_deref().unwrap_or("undefined");
        return Err(refused(format!(
            "Unrecognized {named} subcommand \"{found}\". Expected {expected}."
        )));
    }

    let packages = &tokens[2..];
    let mut items: Vec<CheckAllItem> = Vec::new();
    let mut cargo_version: Option<String> = None;
    let mut index = 0;
    while index < packages.len() {
        let token = packages[index].as_str();
        let value = packages
            .get(index + 1)
            .filter(|next| !next.starts_with('-'));
        index += 1;
        if ecosystem == "cargo" {
            let pinned = match value {
                Some(value) if token == "--version" => {
                    index += 1;
                    Some(value.clone())
                }
                _ => token.strip_prefix("--version=").map(str::to_owned),
            };
            if let Some(version) = pinned {
                if let Some(previous) = items.last_mut() {
                    previous.version = version.clone();
                }
                cargo_version = Some(version);
                continue;
            }
        }
        if token.starts_with('-') {
            let takes_value = ["-r", "--requirement", "--target", "--features", "-F"];
            if takes_value.contains(&token) && value.is_some() {
                index += 1;
            }
            continue;
        }
        match ecosystem {
            "npm" => items.push(npm_item(token)),
            "pypi" => items.extend(pypi_item(token)),
            _ => {
                let (purl, version) = at_version(ecosystem, token);
                let version = version
                    .or_else(|| cargo_version.clone())
                    .unwrap_or("*".to_owned());
                items.push(CheckAllItem { purl, version });
            }
        }
    }
    if items.is_empty() {
        return Err(refused(
            "No packages could be identified in the install command.",
        ));
    }
    Ok((items, ecosystem))
}

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    if trimmed(args, "command").is_empty() {
        let mut refusal = error(
            EbbErrorCode::Internal,
            "'command' parameter is required and must not be empty.",
        );
        refusal.suggested_step = Some("Pass a supported package-manager install command.".into());
        return Err(refusal);
    }
    let command = text(args, "command").unwrap_or_default();
    let day = as_of_arg(args)?;
    let (items, _) = parse_install_command(command)?;
    let formatted = format_check_all_result(&check_items(&items, day)?);
    let mut payload = json!({ "command": command, "packages": items });
    for (key, value) in formatted.as_object().into_iter().flatten() {
        payload[key.as_str()] = value.clone();
    }
    Ok(reply_json(&payload, structured(&payload)))
}
