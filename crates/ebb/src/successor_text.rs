//! Ported from `src/successor-text.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

use crate::purl::{identity_of, js_trim, parse_purl};

pub const SUCCESSOR_KINDS: [&str; 6] = [
    "installable-package",
    "same-component-line",
    "api-version",
    "product",
    "no-target",
    "needs-review",
];

fn pattern(text: &str) -> Regex {
    Regex::new(text).expect("a valid pattern")
}

fn mentions_api_version(replacement: &str) -> bool {
    static PATTERNS: LazyLock<[Regex; 5]> = LazyLock::new(|| {
        [
            r"(?i)(?-u:\b)apiVersion\s*[:=]",
            r"[A-Za-z0-9_.-]+",
            r"(?i)^/v[0-9]+(?:[a-z]+[0-9]+)?(?-u:\b)",
            r"(?i)(?-u:\b)[a-z]",
            r"(?i)\.[a-z]",
        ]
        .map(pattern)
    });
    let [field, group, version, letter, dotted] = &*PATTERNS;
    field.is_match(replacement)
        || group.find_iter(replacement).any(|found| {
            version.is_match(&replacement[found.end()..])
                && letter
                    .find(found.as_str())
                    .is_some_and(|at| dotted.is_match(&found.as_str()[at.start() + 1..]))
        })
}

pub fn classify_successor(purl: &str, replacement: &str) -> &'static str {
    static PATTERNS: LazyLock<[Regex; 6]> = LazyLock::new(|| {
        [
            r"(?i)^(?:(?:none|n/a)(?-u:\b)|(?:the vendor names )?no (?:(?:supported|direct|known) )?(?:replacement|successor|alternative|major|version)(?-u:\b))",
            r#"(?-u:\b)pkg:[^\s`'",<>]+"#,
            r"(?i)^(?:npm|pnpm|yarn|bun|pip3?|cargo|go|dotnet)\s+(?:install|add|get)\s+\S",
            r"(?i)^@[a-z0-9._-]+/[a-z0-9._-]+(?:@[a-z0-9_.*-]+)?$",
            r"^[a-z0-9][a-z0-9._-]*$",
            r"(?i)^(?:migrate|switch|move) to (?:the )?[a-z][a-z0-9_.-]+(?: [a-z][a-z0-9_.-]+){0,4}(?: service| product| platform)\.?$",
        ]
        .map(pattern)
    });
    let [none, target, install, scoped, bare, product] = &*PATTERNS;
    let Ok(component) = parse_purl(purl) else {
        return "needs-review";
    };
    if none.is_match(replacement) {
        return "no-target";
    }
    if mentions_api_version(replacement) {
        return "api-version";
    }
    if let Some(target) = target.find(replacement) {
        let Ok(parsed) = parse_purl(target.as_str()) else {
            return "needs-review";
        };
        let same =
            parsed.version.is_some() && identity_of(&parsed).ok() == identity_of(&component).ok();
        return if same {
            "same-component-line"
        } else if parsed.kind == "generic" {
            "product"
        } else {
            "installable-package"
        };
    }
    if install.is_match(replacement)
        || scoped.is_match(replacement)
        || ((component.kind == "npm" || component.kind == "pypi") && bare.is_match(replacement))
    {
        return "installable-package";
    }
    let name = regex::escape(&component.name);
    // The lookahead `(?=\d)` allows no separator only when the number follows directly.
    let line = pattern(&format!(
        r"(?i)^(?:upgrade to |use )?{name}(?:[ .-]+(?:v|version )?[0-9]+|[0-9]+)(?:(?-u:\b)|\.x)"
    ));
    if line.is_match(replacement) {
        "same-component-line"
    } else if product.is_match(replacement) {
        "product"
    } else {
        "needs-review"
    }
}

pub fn has_unstructured_named_successor(rule: &Value) -> bool {
    let event = rule["event"].as_str().unwrap_or_default();
    let (Some(purl), Some(replacement)) = (rule["purl"].as_str(), rule["replacement"].as_str())
    else {
        return false;
    };
    ["deprecated", "end-of-support", "end-of-life"].contains(&event)
        && rule["replacements"].as_array().is_none_or(Vec::is_empty)
        && ["installable-package", "same-component-line"]
            .contains(&classify_successor(purl, js_trim(replacement)))
}
