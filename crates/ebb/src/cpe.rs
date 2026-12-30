//! Ported from `src/cpe.ts`.

use crate::cpe_alias_data::CPE_ALIASES;
use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::LazyLock;

static FIELD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?:\\[!-~]|[^:\\])+").unwrap());
static ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r##"(?i-u)^(?:\*|-|(?:\*|\?+)?(?:[a-z0-9._-]|\\[!"#$%&'()*+,/:;<=>?@\[\]\\^`{|}~])+(?:\*|\?+)?)$"##,
    )
    .unwrap()
});
static LANGUAGE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i-u)^(?:\*|-|[a-z]{2,3}(?:-(?:[a-z]{2}|[0-9]{3}))?)$").unwrap()
});

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Cpe {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub purl: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

/// Split a CPE 2.3 formatted string without interpreting escaped separators.
pub fn cpe_fields(input: &str) -> Option<Vec<String>> {
    if !input.get(..8)?.eq_ignore_ascii_case("cpe:2.3:") {
        return None;
    }
    let attributes = &input[8..];
    if !attributes.bytes().all(|b| (b'!'..=b'~').contains(&b)) {
        return None;
    }
    let fields: Vec<String> = FIELD
        .find_iter(attributes)
        .map(|found| found.as_str().to_owned())
        .collect();
    let shaped = fields.len() == 11
        && fields.join(":") == attributes
        && ["a", "h", "o", "*", "-"]
            .iter()
            .any(|part| fields[0].eq_ignore_ascii_case(part));
    let ok = shaped
        && fields.iter().enumerate().all(|(index, value)| {
            if index == 6 {
                LANGUAGE.is_match(value)
            } else {
                ATTRIBUTE.is_match(value)
            }
        });
    ok.then_some(fields)
}

/// The CPE namespace includes unsupported bindings, which also report missing coverage.
pub fn is_cpe_input(input: &str) -> bool {
    input
        .get(..4)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("cpe:"))
}

/// `None` marks a product registered twice.
type Aliases = HashMap<String, Option<(&'static str, String)>>;

static ALIASES: LazyLock<Aliases> = LazyLock::new(|| {
    let mut aliases = Aliases::new();
    for (cpe, purl) in CPE_ALIASES {
        let fields = cpe_fields(cpe).expect("a registered CPE alias is well formed");
        let key = fields[..3].join(":").to_lowercase();
        let value =
            (!aliases.contains_key(&key)).then(|| (*purl, fields[4..].join(":").to_lowercase()));
        aliases.insert(key, value);
    }
    aliases
});

/// Drops each `\x` pair, or keeps only its `x`.
fn unescape(value: &str, keep: bool) -> String {
    let mut chars = value.chars();
    let mut out = String::new();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
        } else if let Some(next) = chars.next()
            && keep
        {
            out.push(next);
        }
    }
    out
}

/// Resolve a reviewed product alias and extract a concrete, unescaped version when present.
pub fn resolve_cpe(input: &str) -> Cpe {
    let Some(fields) = cpe_fields(input) else {
        return Cpe::default();
    };
    let key = fields[..3].join(":").to_lowercase();
    let scope = &fields[4..];
    let general = scope.iter().all(|value| value == "*" || value == "-");
    let purl = ALIASES
        .get(&key)
        .and_then(Option::as_ref)
        .filter(|(_, registered)| general || scope.join(":").to_lowercase() == *registered)
        .map(|(purl, _)| (*purl).to_owned());
    let bound = &fields[3];
    let version = (bound != "-" && !unescape(bound, false).contains(['*', '?']))
        .then(|| unescape(bound, true));
    Cpe { purl, version }
}
