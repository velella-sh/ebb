//! The Kubernetes version skew query of `src/compat.ts`.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

use super::{
    Compiled, Filters, can_use, invalid_version, is_stable_runtime, list, matches, pattern,
    sorted_compiled, text,
};
use crate::errors::EbbError;
use crate::purl::{js_cmp, js_trim, purl_identity};
use crate::registry::js_number;
use crate::vers::{js_sort, version_scheme};

const API_SERVER: &str = "pkg:generic/kube-apiserver";

struct Version {
    text: String,
    minor: f64,
    stable: bool,
}

fn normalize(raw: &str) -> Result<Version, EbbError> {
    static SHAPE: LazyLock<Regex> = LazyLock::new(|| {
        pattern(r"^v?([0-9]+)\.([0-9]+)(?:\.([0-9]+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$")
    });
    let found = SHAPE
        .captures(js_trim(raw))
        .ok_or_else(|| invalid_version(format!("Invalid Kubernetes version \"{raw}\".")))?;
    let number = |i: usize| {
        found
            .get(i)
            .map_or(0.0, |part| part.as_str().parse().unwrap_or(f64::INFINITY))
    };
    let prerelease = found
        .get(4)
        .map_or_else(String::new, |part| format!("-{}", part.as_str()));
    Ok(Version {
        text: format!(
            "{}.{}.{}{prerelease}",
            js_number(number(1)),
            js_number(number(2)),
            js_number(number(3))
        ),
        minor: number(1) * 1000.0 + number(2),
        stable: prerelease.is_empty(),
    })
}

fn interval(vers: &str) -> Option<(&str, &str)> {
    let (lower, upper) = vers.strip_prefix("vers:semver/>=")?.split_once("|<")?;
    let plain = |bound: &str| !bound.is_empty() && !bound.contains('|');
    (plain(lower) && plain(upper)).then_some((lower, upper))
}

fn intersect(ranges: &[&str]) -> Result<Option<String>, EbbError> {
    if ranges.is_empty() {
        return Ok(None);
    }
    let compare = version_scheme("semver")?.compare;
    let mut bounds: Option<(&str, &str)> = None;
    for range in ranges {
        let Some((lower, upper)) = interval(range) else {
            return Ok(None);
        };
        bounds = Some(match bounds {
            None => (lower, upper),
            Some((low, high)) => (
                if compare(lower, low)? > 0 { lower } else { low },
                if compare(upper, high)? < 0 {
                    upper
                } else {
                    high
                },
            ),
        });
    }
    let Some((lower, upper)) = bounds else {
        return Ok(None);
    };
    Ok((compare(lower, upper)? < 0).then(|| format!("vers:semver/>={lower}|<{upper}")))
}

/// One component against one row: the constraint and its status.
fn constrain(
    entry: &Compiled,
    purl: &str,
    version: &str,
) -> Result<(Value, String, &'static str), EbbError> {
    let (vers, status) = if entry.of(purl).next().is_none() {
        ("vers:generic/*".to_owned(), "missing")
    } else {
        let accepted = (entry.kind != "documented" || is_stable_runtime(purl, version))
            && can_use(&entry.row, purl, version)
            && entry.all_match(purl, version)?;
        (
            entry.range_text(purl),
            if accepted { "matched" } else { "mismatched" },
        )
    };
    let value = json!({ "purl": purl, "version": version, "vers": vers, "status": status });
    Ok((value, vers, status))
}

struct Candidate {
    row_id: String,
    status: &'static str,
    value: Value,
}

fn candidate(entry: &Compiled, constraints: Vec<(Value, String, &'static str)>) -> Candidate {
    let status = if constraints.iter().all(|c| c.2 == "matched") {
        "supported"
    } else if constraints.iter().any(|c| c.2 == "missing") {
        "unknown"
    } else {
        "not-supported"
    };
    let constraints: Vec<Value> = constraints.into_iter().map(|c| c.0).collect();
    let value = json!({
        "rowId": entry.id,
        "subject": entry.row["subject"],
        "subjectVers": entry.row["subjectVers"],
        "kind": entry.kind,
        "source": entry.row["source"],
        "status": status,
        "constraints": constraints,
    });
    Candidate {
        row_id: entry.id.clone(),
        status,
        value,
    }
}

fn unique<'a>(ids: impl Iterator<Item = &'a Candidate>) -> Vec<String> {
    let mut ids: Vec<String> = ids.map(|c| c.row_id.clone()).collect();
    ids.sort_by(|a, b| js_cmp(a, b));
    ids.dedup();
    ids
}

pub(super) fn supports(compiled: &[Compiled], query: &Value) -> Result<Value, EbbError> {
    let mut seen = HashSet::new();
    let mut servers = Vec::new();
    for entry in list(query, "apiServers") {
        let raw = entry.as_str().unwrap_or_else(|| text(entry, "version"));
        let server = normalize(raw)?;
        if seen.insert(server.text.clone()) {
            servers.push(server);
        }
    }
    let components = list(query, "components")
        .iter()
        .map(|entry| {
            let purl = purl_identity(text(entry, "purl"))?;
            Ok((purl, normalize(text(entry, "version"))?))
        })
        .collect::<Result<Vec<_>, EbbError>>()?;
    let filters = Filters::of(query);
    let normalized = {
        let components: Vec<Value> = components
            .iter()
            .map(|(purl, version)| json!({ "purl": purl, "version": version.text }))
            .collect();
        let servers: Vec<&str> = servers.iter().map(|s| s.text.as_str()).collect();
        let mut normalized = json!({ "apiServers": servers, "components": components });
        filters.write(&mut normalized);
        normalized
    };

    let mut ordered: Vec<(&str, f64)> =
        servers.iter().map(|s| (s.text.as_str(), s.minor)).collect();
    let compare = version_scheme("semver")?.compare;
    js_sort(&mut ordered, |a, b| compare(a.0, b.0))?;
    let newest = ordered.last().map_or("", |s| s.0).to_owned();
    let oldest = ordered.first().map_or("", |s| s.0).to_owned();
    let span = ordered
        .first()
        .zip(ordered.last())
        .map_or(0.0, |(low, high)| high.1 - low.1);
    let span_number: Value = serde_json::from_str(&js_number(span)).unwrap_or(Value::Null);
    let skew = |status: &str| json!({ "newest": newest, "oldest": oldest, "span": span_number, "status": status });
    let unknown = |reason: String, status: &str| {
        Ok(json!({
            "schemaVersion": "ebb.kubernetes-compatibility.v1",
            "query": normalized,
            "status": "unknown",
            "reason": reason,
            "acceptedRowIds": [],
            "rejectedRowIds": [],
            "apiServerSkew": skew(status),
            "intersections": [],
            "candidates": [],
        }))
    };
    if servers.is_empty() {
        return unknown(
            "no kube-apiserver version was supplied".to_owned(),
            "unknown",
        );
    }
    if servers.iter().any(|s| !s.stable) || components.iter().any(|(_, v)| !v.stable) {
        let reason = "prerelease versions have no stable documented version skew policy";
        return unknown(reason.to_owned(), "unknown");
    }
    let active = sorted_compiled(
        compiled
            .iter()
            .filter(|entry| {
                !entry.withdrawn()
                    && (filters.scope == "*" || entry.scope == filters.scope)
                    && (filters.evidence == "all" || entry.kind == filters.evidence)
                    && entry.effective_at(filters.as_of)
                    && filters
                        .observed_at
                        .is_none_or(|day| js_cmp(&entry.observed_at, day).is_le())
            })
            .collect(),
    );
    let rows_for = |purl: &str, version: &str| -> Result<Vec<&Compiled>, EbbError> {
        let mut rows = Vec::new();
        for &entry in &active {
            if entry.identity == purl && matches(&entry.subject, version)? {
                rows.push(entry);
            }
        }
        Ok(rows)
    };
    let api_rows = servers
        .iter()
        .map(|s| Ok((s.text.as_str(), rows_for(API_SERVER, &s.text)?)))
        .collect::<Result<Vec<_>, EbbError>>()?;
    if let Some((missing, _)) = api_rows.iter().find(|(_, rows)| rows.is_empty()) {
        let reason = if filters.evidence == "all" {
            format!("no version skew policy row covers kube-apiserver {missing}")
        } else {
            format!(
                "no applicable {} version skew policy row covers kube-apiserver {missing}",
                filters.evidence
            )
        };
        return unknown(reason, if span <= 1.0 { "matched" } else { "mismatched" });
    }

    let mut candidates = Vec::new();
    let mut conflict = false;
    for (_, rows) in &api_rows {
        let mut statuses = HashSet::new();
        for entry in rows {
            let constraints = components
                .iter()
                .map(|(purl, version)| constrain(entry, purl, &version.text))
                .collect::<Result<Vec<_>, _>>()?;
            let found = candidate(entry, constraints);
            statuses.insert(found.status);
            candidates.push(found);
        }
        conflict |= statuses.contains("supported") && statuses.contains("not-supported");
    }
    let mut intersections = Vec::new();
    let (mut mismatched, mut missing) = (false, false);
    for (purl, version) in &components {
        let mut per_server = Vec::new();
        let mut ranges = Vec::new();
        let mut statuses = Vec::new();
        for (server, rows) in &api_rows {
            let (_, vers, status) = constrain(rows[0], purl, &version.text)?;
            per_server.push(json!({ "apiServer": server, "vers": vers, "status": status }));
            statuses.push(status);
            ranges.push(vers);
        }
        let status = if statuses.contains(&"missing") {
            "missing"
        } else if statuses.contains(&"mismatched") {
            "mismatched"
        } else {
            "matched"
        };
        mismatched |= status == "mismatched";
        missing |= status == "missing";
        let ranges: Vec<&str> = ranges
            .iter()
            .map(String::as_str)
            .filter(|vers| *vers != "vers:generic/*")
            .collect();
        let vers = if status == "missing" {
            None
        } else {
            intersect(&ranges)?
        };
        intersections.push(json!({
            "purl": purl,
            "version": version.text,
            "vers": vers,
            "status": status,
            "apiServers": per_server,
        }));
    }
    for (purl, version) in &components {
        if purl == API_SERVER {
            continue;
        }
        for entry in rows_for(purl, &version.text)? {
            let constraints = components
                .iter()
                .filter(|(other, v)| {
                    !(other == purl && v.text == version.text) && entry.of(other).next().is_some()
                })
                .map(|(other, v)| constrain(entry, other, &v.text))
                .collect::<Result<Vec<_>, _>>()?;
            if !constraints.is_empty() {
                candidates.push(candidate(entry, constraints));
            }
        }
    }
    let self_ranges: Vec<_> = api_rows
        .iter()
        .flat_map(|(_, rows)| rows)
        .flat_map(|entry| entry.of(API_SERVER))
        .collect();
    let mut skew_status = "matched";
    for server in &servers {
        if self_ranges.is_empty() && span > 1.0 {
            skew_status = "mismatched";
        }
        for requirement in &self_ranges {
            if !matches(&requirement.range, &server.text)? {
                skew_status = "mismatched";
            }
        }
    }
    candidates.sort_by(|a, b| js_cmp(&a.row_id, &b.row_id));
    let any_not_supported = candidates.iter().any(|c| c.status == "not-supported")
        || mismatched
        || skew_status == "mismatched";
    let any_unknown = candidates.iter().any(|c| c.status == "unknown") || missing;
    let (status, reason) = if conflict {
        (
            "unresolved",
            "equally authoritative version skew policy rows disagree",
        )
    } else if any_not_supported {
        let reason = if skew_status == "mismatched" {
            "newest and oldest kube-apiserver instances differ by more than one minor version"
        } else {
            "at least one component violates the directional version skew policy"
        };
        ("not-supported", reason)
    } else if any_unknown {
        let reason = if missing {
            "no applicable version skew policy covers every supplied component"
        } else {
            "no authoritative version skew policy applies"
        };
        ("unknown", reason)
    } else {
        (
            "supported",
            "every supplied component satisfies the directional version skew policy for all supplied API servers",
        )
    };
    let accepted = if status == "supported" {
        unique(candidates.iter())
    } else {
        Vec::new()
    };
    let mut rejected = Vec::new();
    if status == "not-supported" {
        rejected = unique(candidates.iter().filter(|c| c.status != "supported"));
        if rejected.is_empty() {
            rejected = unique(candidates.iter());
        }
    }
    let candidates: Vec<&Value> = candidates.iter().map(|c| &c.value).collect();
    Ok(json!({
        "schemaVersion": "ebb.kubernetes-compatibility.v1",
        "query": normalized,
        "status": status,
        "reason": reason,
        "acceptedRowIds": accepted,
        "rejectedRowIds": rejected,
        "apiServerSkew": skew(skew_status),
        "intersections": intersections,
        "candidates": candidates,
    }))
}
