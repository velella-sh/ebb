//! Ported from `src/confidence.ts`.

use std::sync::LazyLock;

use serde_json::Value;

use crate::evidence_gates::{GATE_VERSION, evidence_gate_names, previous_gate_versions};
use crate::purl::js_cmp;
use crate::types::registry::RuleConfidence;

const SECONDARY_AGGREGATOR_DOMAINS: [&str; 4] = [
    "endoflife.date",
    "wikipedia.org",
    "repology.org",
    "wikidata.org",
];

/// The hostname `new URL(url)` reads, or `None` when the text is not a URL.
/// shortcut: no punycode, percent decoding or IPv4 rewriting; registry URLs are plain https.
pub(crate) fn url_host(url: &str) -> Option<String> {
    let url = url.trim_matches(|c: char| c <= ' ');
    let (scheme, rest) = url.split_once(':')?;
    let valid = scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c));
    if !valid {
        return None;
    }
    let special = ["http", "https", "ws", "wss", "ftp"].contains(&&*scheme.to_lowercase());
    let authority = if special {
        rest.trim_start_matches(['/', '\\'])
    } else {
        match rest.strip_prefix("//") {
            Some(authority) => authority,
            None => return Some(String::new()),
        }
    };
    let authority = authority.split(['/', '\\', '?', '#']).next()?;
    let host = authority.rsplit('@').next()?;
    let host = match host.rsplit_once(':') {
        Some((name, port)) if port.bytes().all(|b| b.is_ascii_digit()) => name,
        _ => host,
    };
    if special && (host.is_empty() || host.contains([' ', '<', '>', '^', '|', '%', ':'])) {
        return None;
    }
    Some(host.to_lowercase())
}

/// Whether an evidence source is from a primary publisher rather than an aggregator.
pub fn is_official_source(url: &str) -> bool {
    url_host(url).is_some_and(|host| {
        !SECONDARY_AGGREGATOR_DOMAINS
            .iter()
            .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
    })
}

static GATE_VERSIONS: LazyLock<Vec<String>> = LazyLock::new(|| {
    std::iter::once(GATE_VERSION.to_owned())
        .chain(previous_gate_versions())
        .collect()
});

/// The level of one machine run, without borrowing passes from older runs.
pub fn gate_confidence(rule: &Value) -> Option<RuleConfidence> {
    let checks: &[Value] = rule["provenance"]["checks"]
        .as_array()
        .map_or(&[], Vec::as_slice);
    if checks
        .iter()
        .any(|c| c["tool"] == "ebb-precision@1" && c["result"] == "fail")
    {
        return Some(RuleConfidence::Tentative);
    }
    let tool = GATE_VERSIONS
        .iter()
        .find(|version| checks.iter().any(|c| c["tool"] == version.as_str()))?;
    // The authority release moved with the gates up to 15 and has stayed there since.
    let run_number: u32 = tool.rsplit('@').next()?.parse().ok()?;
    let authority_for_run = format!("ebb-gates-authority@{}", run_number.min(15));
    let machine: Vec<&Value> = checks
        .iter()
        .filter(|c| c["tool"] == tool.as_str())
        .collect();
    // `sort` puts a missing day last.
    let day = if machine.iter().any(|c| c["at"].is_null()) {
        None
    } else {
        machine
            .iter()
            .filter_map(|c| c["at"].as_str())
            .max_by(|a, b| js_cmp(a, b))
    };
    let run: Vec<&&Value> = machine.iter().filter(|c| c["at"].as_str() == day).collect();
    let passed = evidence_gate_names(rule).iter().all(|check| {
        let mut results = run.iter().filter(|c| c["check"] == *check);
        matches!((results.next(), results.next()), (Some(only), None) if only["result"] == "pass")
    });
    if !passed || run.iter().any(|c| c["result"] == "fail") {
        return Some(RuleConfidence::Tentative);
    }
    let authority: Vec<&Value> = checks
        .iter()
        .filter(|c| {
            c["tool"] == authority_for_run.as_str()
                && c["check"] == "claim-on-source"
                && c["at"].as_str() == day
        })
        .collect();
    Some(match authority.as_slice() {
        [only] if only["result"] == "pass" => RuleConfidence::Confirmed,
        [only] if only["result"] == "skipped" => RuleConfidence::Likely,
        _ => RuleConfidence::Tentative,
    })
}

/// The recorded gates, with a fallback for older data.
pub fn confidence_of(rule: &Value) -> RuleConfidence {
    gate_confidence(rule).unwrap_or_else(|| match rule["confidence"].as_str() {
        Some("confirmed") => RuleConfidence::Confirmed,
        Some("likely") => RuleConfidence::Likely,
        _ => RuleConfidence::Tentative,
    })
}
