//! Ported from `src/support-context.ts`. Claims, fixes and reports stay `Value`s, in TypeScript's key order.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use regex::Regex;
use serde_json::{Map, Value, json};

use crate::check_core::{lock, put};
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{
    js_cmp, js_trim, locale_compare, normalize_purl, parse_purl, purl_identity,
    support_context_qualifiers,
};
use crate::rule_match::RAW_VERSION_SCHEMES;
use crate::vers::{parse_vers_lenient, vers_contains};

const LAYERS: [&str; 4] = ["upstream", "distribution", "managed-service", "commercial"];

const CONTEXT_KEYS: [&str; 8] = [
    "distribution",
    "release",
    "stream",
    "provider",
    "plan",
    "build",
    "repository",
    "architecture",
];

fn invalid(message: String) -> EbbError {
    EbbError::new(EbbErrorCode::InvalidPurl, message)
}

fn normalized_value(key: &str, raw: &Value, source: &str) -> Result<String, EbbError> {
    let Some(raw) = raw.as_str() else {
        return Err(invalid(format!(
            "Support context {key} from {source} must be a string."
        )));
    };
    let value = js_trim(raw).to_lowercase();
    if value.is_empty() {
        return Err(invalid(format!(
            "Support context {key} from {source} must not be empty."
        )));
    }
    Ok(value)
}

fn normalize_entitlement(raw: Option<&Value>) -> Result<String, EbbError> {
    let Some(raw) = raw else {
        return Ok("unknown".to_owned());
    };
    let Some(raw) = raw.as_str() else {
        return Err(invalid(
            "Support context entitlement must be active, inactive or unknown.".to_owned(),
        ));
    };
    let value = js_trim(raw).to_lowercase();
    if ["active", "inactive", "unknown"].contains(&value.as_str()) {
        return Ok(value);
    }
    Err(invalid(format!(
        "Support context entitlement \"{raw}\" must be active, inactive or unknown."
    )))
}

/// Merge explicit context with support qualifiers on the PURL; `(requested, context)`.
pub fn normalize_support_context(
    purl_or_name: &str,
    explicit: Option<&Value>,
) -> Result<(bool, Value), EbbError> {
    static ENTITLEMENT: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?i)^\s*(active|inactive|unknown)\s*$").expect("a constant pattern")
    });
    let explicit = match explicit {
        None => None,
        Some(Value::Object(fields)) => Some(fields),
        Some(_) => {
            return Err(invalid(
                "CheckOptions.context must be an object.".to_owned(),
            ));
        }
    };
    let mut qualifiers: HashMap<String, Value> = HashMap::new();
    if purl_or_name.to_lowercase().starts_with("pkg:") {
        let parsed = parse_purl(&normalize_purl(purl_or_name)?)?;
        // PURLs come from other tools: an unreadable qualifier is ignored, not an error.
        for (key, value) in support_context_qualifiers(&parsed).into_iter().flatten() {
            let usable = if key == "entitlement" {
                ENTITLEMENT.is_match(&value)
            } else {
                !js_trim(&value).is_empty()
            };
            if usable {
                qualifiers.insert(key, value.into());
            }
        }
    }
    let mut context = Map::new();
    for key in CONTEXT_KEYS {
        let from_context = explicit
            .and_then(|fields| fields.get(key))
            .map(|raw| normalized_value(key, raw, "context"))
            .transpose()?;
        let from_purl = qualifiers
            .get(key)
            .map(|raw| normalized_value(key, raw, "qualifier"))
            .transpose()?;
        if let (Some(context), Some(purl)) = (&from_context, &from_purl)
            && context != purl
        {
            return Err(invalid(format!(
                "Conflicting support context for \"{key}\": PURL qualifier \"{purl}\" differs from explicit \"{context}\"."
            )));
        }
        put(&mut context, key, from_context.or(from_purl));
    }
    for key in explicit.into_iter().flat_map(Map::keys) {
        if !CONTEXT_KEYS.contains(&key.as_str()) && key != "entitlement" {
            return Err(invalid(format!("Unknown support context field \"{key}\".")));
        }
    }
    let from_context = explicit.and_then(|fields| fields.get("entitlement"));
    let mut entitlement = normalize_entitlement(from_context)?;
    if let Some(from_purl) = qualifiers.get("entitlement") {
        let from_purl = normalize_entitlement(Some(from_purl))?;
        if from_context.is_some() && entitlement != from_purl {
            return Err(invalid(format!(
                "Conflicting support context for \"entitlement\": PURL qualifier \"{from_purl}\" differs from explicit \"{entitlement}\"."
            )));
        }
        entitlement = from_purl;
    }
    context.insert("entitlement".to_owned(), entitlement.into());
    let requested = explicit.is_some() || !qualifiers.is_empty();
    Ok((requested, context.into()))
}

fn version_matches(vers: &Value, version: &str, normalized_version: &str) -> bool {
    let Ok(range) = parse_vers_lenient(vers.as_str().unwrap_or_default()) else {
        return false;
    };
    let version = if RAW_VERSION_SCHEMES.contains(&range.scheme.as_str()) {
        version
    } else {
        normalized_version
    };
    vers_contains(&range, version).unwrap_or(false)
}

fn scope_matches(scope: &Value, context: &Value) -> bool {
    CONTEXT_KEYS.iter().all(|key| {
        scope[key]
            .as_str()
            .is_none_or(|value| context[key] == js_trim(value).to_lowercase().as_str())
    })
}

fn date_matches(claim: &Value, as_of: Option<&str>) -> bool {
    let day = |key: &str| claim[key].as_str();
    if let Some(withdrawn) = day("withdrawnOn")
        && as_of.is_none_or(|as_of| !js_cmp(as_of, withdrawn).is_lt())
    {
        return false;
    }
    let Some(as_of) = as_of else { return true };
    day("effectiveFrom").is_none_or(|from| !js_cmp(as_of, from).is_lt())
        && day("effectiveTo").is_none_or(|to| !js_cmp(as_of, to).is_gt())
}

fn unique_sources<'a>(sources: impl IntoIterator<Item = &'a Value>) -> Vec<Value> {
    let mut seen = Vec::new();
    let mut result = Vec::new();
    for source in sources {
        let key = [
            "title",
            "url",
            "accessedAt",
            "archiveUrl",
            "archivedAt",
            "pointer",
        ]
        .map(|key| source[key].as_str().unwrap_or_default())
        .join("\0");
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        let mut out = Map::new();
        for key in ["title", "url", "accessedAt"] {
            put(&mut out, key, source.get(key).cloned());
        }
        for key in ["archiveUrl", "archivedAt", "pointer"] {
            put(&mut out, key, source.get(key).cloned());
        }
        result.push(out.into());
    }
    result
}

fn items<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

fn unique<'a>(values: impl IntoIterator<Item = &'a str>) -> Vec<&'a str> {
    let mut seen = Vec::new();
    for value in values {
        if !seen.contains(&value) {
            seen.push(value);
        }
    }
    seen
}

fn pick_status(claims: &[&Value]) -> &'static str {
    ["end-of-life", "unsupported", "supported"]
        .into_iter()
        .find(|status| claims.iter().any(|claim| claim["status"] == *status))
        .unwrap_or("supported")
}

fn layer_report(layer: &str, input: &ResolveSupportContextInput) -> Value {
    let applies = |record: &Value| {
        let identity = record["purl"]
            .as_str()
            .and_then(|purl| normalize_purl(purl).ok())
            .and_then(|purl| purl_identity(&purl).ok());
        record["layer"] == layer
            && identity.as_deref() == Some(input.purl)
            && version_matches(&record["vers"], input.version, input.normalized_version)
    };
    let by_id = |a: &&Value, b: &&Value| {
        locale_compare(
            a["id"].as_str().unwrap_or_default(),
            b["id"].as_str().unwrap_or_default(),
        )
    };
    let mut matching: Vec<&Value> = input
        .claims
        .iter()
        .filter(|claim| {
            applies(claim)
                && scope_matches(&claim["scope"], input.context)
                && date_matches(claim, input.as_of)
        })
        .collect();
    matching.sort_by(by_id);
    let truthy = |value: &Value| !matches!(value, Value::Null | Value::Bool(false));
    let free: Vec<&Value> = matching
        .iter()
        .copied()
        .filter(|claim| !truthy(&claim["requiresEntitlement"]))
        .collect();
    let entitled: Vec<&Value> = matching
        .iter()
        .copied()
        .filter(|claim| {
            claim["requiresEntitlement"] == true
                || layer == "managed-service"
                || layer == "commercial"
        })
        .collect();
    let mut fixes: Vec<&Value> = input
        .fixes
        .iter()
        .filter(|fix| {
            let build = js_trim(fix["build"].as_str().unwrap_or_default()).to_lowercase();
            applies(fix)
                && input.context["build"] == build.as_str()
                && scope_matches(&fix["scope"], input.context)
        })
        .collect();
    fixes.sort_by(by_id);
    let mut extra = None;
    let (status, active) = if !free.is_empty() {
        (pick_status(&free), free)
    } else if entitled.is_empty() {
        ("unknown", Vec::new())
    } else if input.context["entitlement"] == "active" {
        (pick_status(&entitled), entitled)
    } else if input.context["entitlement"] == "inactive" {
        extra = Some("Entitlement is inactive; paid support coverage is not active.");
        ("not-covered", entitled)
    } else {
        extra = Some("Entitlement is unknown; paid support coverage was not activated.");
        ("unknown", entitled)
    };
    let conditions = unique(
        active
            .iter()
            .flat_map(|claim| items(claim, "conditions").filter_map(Value::as_str))
            .chain(extra),
    );
    let sources = unique_sources(
        active
            .iter()
            .chain(&fixes)
            .flat_map(|record| items(record, "sources")),
    );
    let ids = unique(
        matching
            .iter()
            .chain(&fixes)
            .map(|record| record["id"].as_str().unwrap_or_default()),
    );
    let mut report = Map::new();
    report.insert("layer".to_owned(), layer.into());
    report.insert("status".to_owned(), status.into());
    report.insert("conditions".to_owned(), json!(conditions));
    report.insert("sources".to_owned(), sources.into());
    report.insert("claims".to_owned(), json!(ids));
    if !fixes.is_empty() {
        let reports: Vec<Value> = fixes
            .iter()
            .map(|fix| {
                json!({
                    "id": fix["id"],
                    "layer": fix["layer"],
                    "build": fix["build"],
                    "advisory": { "id": fix["advisory"]["id"], "url": fix["advisory"]["url"] },
                    "conditions": items(fix, "conditions").collect::<Vec<_>>(),
                    "sources": unique_sources(items(fix, "sources")),
                })
            })
            .collect();
        report.insert("fixes".to_owned(), reports.into());
    }
    report.into()
}

pub struct ResolveSupportContextInput<'a> {
    pub purl: &'a str,
    pub version: &'a str,
    pub normalized_version: &'a str,
    pub as_of: Option<&'a str>,
    pub context: &'a Value,
    pub snapshot: &'a Value,
    pub snapshot_key: &'a str,
    pub claims: &'a [Value],
    pub fixes: &'a [Value],
}

/// Resolve the four layers offline.
pub fn resolve_support_context(input: &ResolveSupportContextInput) -> Value {
    static CACHE: LazyLock<Mutex<HashMap<String, Value>>> = LazyLock::new(Mutex::default);
    // As TypeScript, the key leaves out the claims.
    let key = json!([
        input.snapshot_key,
        input.purl,
        input.version,
        input.as_of,
        input.context
    ])
    .to_string();
    let mut cache = lock(&CACHE);
    if let Some(cached) = cache.get(&key) {
        return cached.clone();
    }
    let layers: Vec<Value> = LAYERS
        .iter()
        .map(|layer| layer_report(layer, input))
        .collect();
    let report = json!({
        "schemaVersion": "ebb.support-context.v1",
        "query": {
            "purl": input.purl,
            "version": input.version,
            "asOf": input.as_of,
            "context": input.context,
        },
        "snapshot": input.snapshot,
        "layers": layers,
    });
    if cache.len() >= 512 {
        cache.clear();
    }
    cache.insert(key, report.clone());
    report
}
