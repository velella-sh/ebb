//! The framework and database driver queries of `src/compat.ts`: every constraint from one complete row.

use serde_json::{Value, json};

use super::{
    Compiled, Filters, can_use, invalid_date, invalid_version, is_calendar_date, is_stable_runtime,
    list, matches, text,
};
use crate::errors::EbbError;
use crate::purl::{js_cmp, purl_identity};

struct Candidate<'a> {
    entry: &'a Compiled,
    status: &'static str,
    complete: bool,
    value: Value,
}

fn row_id(candidate: &&Candidate) -> Value {
    candidate.entry.id.clone().into()
}

fn ids(candidates: &[&Candidate]) -> Vec<Value> {
    candidates.iter().map(row_id).collect()
}

fn axes(values: &[&Value]) -> Result<Vec<(String, Value)>, EbbError> {
    values
        .iter()
        .map(|axis| Ok((purl_identity(text(axis, "purl"))?, axis["version"].clone())))
        .collect()
}

fn entries_for<'a>(
    rows: &[&'a Compiled],
    subject: &str,
    version: &str,
    filters: &Filters,
) -> Result<Vec<&'a Compiled>, EbbError> {
    let mut entries = Vec::new();
    for &entry in rows {
        if matches(&entry.subject, version)?
            && !entry.withdrawn()
            && (filters.scope == "*" || entry.scope == filters.scope)
            && (filters.evidence == "all" || entry.kind == filters.evidence)
            && (entry.kind != "documented" || is_stable_runtime(subject, version))
            && entry.effective_at(filters.as_of)
            && filters
                .observed_at
                .is_none_or(|day| js_cmp(&entry.observed_at, day).is_le())
        {
            entries.push(entry);
        }
    }
    Ok(entries)
}

/// Each row judged against every axis. `documented_missing` is how the driver profile reads prereleases.
fn judge<'a>(
    entries: Vec<&'a Compiled>,
    runtimes: &[(String, Value)],
    driver: bool,
) -> Result<Vec<Candidate<'a>>, EbbError> {
    let mut candidates = Vec::new();
    for entry in entries {
        let mut constraints = Vec::new();
        let mut statuses = Vec::new();
        for (purl, version) in runtimes {
            let text = version.as_str().unwrap_or_default();
            let (vers, status) = if entry.of(purl).next().is_none() {
                ("vers:generic/*".to_owned(), "missing")
            } else {
                let stable = entry.kind != "documented" || is_stable_runtime(purl, text);
                let status = if driver && !stable {
                    "missing"
                } else if stable
                    && can_use(&entry.row, purl, text)
                    && entry.all_match(purl, text)?
                {
                    "matched"
                } else {
                    "mismatched"
                };
                (entry.range_text(purl), status)
            };
            statuses.push(status);
            constraints
                .push(json!({ "purl": purl, "version": version, "vers": vers, "status": status }));
        }
        let all = statuses.iter().all(|status| *status == "matched");
        // The framework profile reads a missing axis first, the driver profile a mismatch.
        let status = if all {
            "supported"
        } else if driver {
            if statuses.contains(&"mismatched") {
                "not-supported"
            } else {
                "unknown"
            }
        } else if statuses.contains(&"missing") {
            "unknown"
        } else {
            "not-supported"
        };
        let value = json!({
            "rowId": entry.id,
            "subject": entry.row["subject"],
            "subjectVers": entry.row["subjectVers"],
            "kind": entry.kind,
            "source": entry.row["source"],
            "status": status,
            "constraints": constraints,
        });
        candidates.push(Candidate {
            entry,
            status,
            complete: !statuses.contains(&"missing"),
            value,
        });
    }
    candidates.sort_by(|a, b| js_cmp(&a.entry.id, &b.entry.id));
    Ok(candidates)
}

/// `specificityOf`: of the first filtered row with this id.
fn specificity(candidates: &[Candidate], candidate: &Candidate) -> u8 {
    candidates
        .iter()
        .find(|found| found.entry.id == candidate.entry.id)
        .map_or(0, |found| found.entry.specificity())
}

fn result(
    schema: &str,
    query: &Value,
    status: &str,
    reason: &str,
    accepted: Vec<Value>,
    rejected: Vec<Value>,
    candidates: &[Candidate],
) -> Value {
    let candidates: Vec<&Value> = candidates.iter().map(|c| &c.value).collect();
    json!({
        "schemaVersion": schema,
        "query": query,
        "status": status,
        "reason": reason,
        "acceptedRowIds": accepted,
        "rejectedRowIds": rejected,
        "candidates": candidates,
    })
}

fn normalized(
    subject: &str,
    query: &Value,
    runtimes: &[(String, Value)],
    filters: &Filters,
) -> Value {
    let runtimes: Vec<Value> = runtimes
        .iter()
        .map(|(purl, version)| json!({ "purl": purl, "version": version }))
        .collect();
    let mut normalized =
        json!({ "subject": subject, "version": query["version"], "runtimes": runtimes });
    filters.write(&mut normalized);
    normalized
}

pub(super) fn javascript(rows: &[&Compiled], query: &Value) -> Result<Value, EbbError> {
    let subject = purl_identity(text(query, "subject"))?;
    let runtimes = axes(&list(query, "runtimes").iter().collect::<Vec<_>>())?;
    let filters = Filters::of(query);
    let normalized = normalized(&subject, query, &runtimes, &filters);
    let entries = entries_for(rows, &subject, text(query, "version"), &filters)?;
    let candidates = judge(entries, &runtimes, false)?;
    let complete: Vec<&Candidate> = candidates.iter().filter(|c| c.complete).collect();
    let documented: Vec<&Candidate> = complete
        .iter()
        .copied()
        .filter(|c| c.entry.kind == "documented")
        .collect();
    let authoritative = if filters.evidence == "all" && !documented.is_empty() {
        documented
    } else if !complete.is_empty() {
        complete
    } else {
        candidates.iter().collect()
    };
    let of = |candidate: &Candidate| specificity(&candidates, candidate);
    let answer = |status, reason, accepted, rejected| {
        Ok(result(
            "ebb.javascript-compatibility.v1",
            &normalized,
            status,
            reason,
            accepted,
            rejected,
            &candidates,
        ))
    };
    let supported: Vec<&Candidate> = authoritative
        .iter()
        .copied()
        .filter(|c| c.status == "supported")
        .collect();
    if let Some(top) = supported.iter().map(|c| of(c)).max() {
        let accepted: Vec<&Candidate> =
            supported.iter().copied().filter(|c| of(c) == top).collect();
        let same_top = authoritative.iter().filter(|c| of(c) == top).count();
        if accepted.len() != same_top {
            let rejected = authoritative
                .iter()
                .filter(|c| c.status != "supported")
                .map(row_id)
                .collect();
            let reason = "equally specific framework rows disagree";
            return answer("unresolved", reason, ids(&accepted), rejected);
        }
        let rejected = authoritative
            .iter()
            .filter(|c| {
                c.status != "supported"
                    || of(c) != top
                    || !accepted.iter().any(|a| a.entry.id == c.entry.id)
            })
            .map(row_id)
            .collect();
        let reason = "one framework row satisfies every queried runtime constraint";
        return answer("supported", reason, ids(&accepted), rejected);
    }
    if !authoritative.is_empty() {
        let reason = "no complete framework row satisfies all constraints; constraints from different rows cannot be combined";
        return answer("not-supported", reason, Vec::new(), ids(&authoritative));
    }
    let reason = if candidates.is_empty() {
        "no framework row matches the queried subject version"
    } else {
        "no authoritative row applies"
    };
    answer("unknown", reason, Vec::new(), Vec::new())
}

pub(super) fn database_driver(rows: &[&Compiled], query: &Value) -> Result<Value, EbbError> {
    let subject = purl_identity(text(query, "subject"))?;
    let mut given: Vec<&Value> = match query["runtimes"].as_array() {
        Some(runtimes) => runtimes.iter().collect(),
        None => [query.get("runtime"), query.get("server")]
            .into_iter()
            .flatten()
            .filter(|axis| !axis.is_null())
            .collect(),
    };
    given.extend(list(query, "extraAxes"));
    if given.is_empty() {
        return Err(invalid_version(
            "At least one runtime axis is required.".to_owned(),
        ));
    }
    let runtimes = axes(&given)?;
    let filters = Filters::of(query);
    for (name, day) in [("asOf", filters.as_of), ("observedAt", filters.observed_at)] {
        if let Some(day) = day.filter(|day| !is_calendar_date(day)) {
            return Err(invalid_date(format!("Invalid {name} date \"{day}\".")));
        }
    }
    let normalized = normalized(&subject, query, &runtimes, &filters);
    let entries = entries_for(rows, &subject, text(query, "version"), &filters)?;
    let candidates = judge(entries, &runtimes, true)?;
    let complete: Vec<&Candidate> = candidates.iter().filter(|c| c.complete).collect();
    let documented: Vec<&Candidate> = complete
        .iter()
        .copied()
        .filter(|c| c.entry.kind == "documented")
        .collect();
    let authoritative = if filters.evidence == "all" && !documented.is_empty() {
        documented
    } else {
        complete
    };
    let of = |candidate: &Candidate| specificity(&candidates, candidate);
    let answer = |status, reason: &str, accepted, rejected| {
        Ok(result(
            "ebb.database-driver-compatibility.v1",
            &normalized,
            status,
            reason,
            accepted,
            rejected,
            &candidates,
        ))
    };
    let supported: Vec<&Candidate> = authoritative
        .iter()
        .copied()
        .filter(|c| c.status == "supported")
        .collect();
    if let Some(top) = supported.iter().map(|c| of(c)).max() {
        let accepted: Vec<&Candidate> =
            supported.iter().copied().filter(|c| of(c) == top).collect();
        let same_top = authoritative.iter().filter(|c| of(c) == top).count();
        let rejected = authoritative
            .iter()
            .filter(|c| !accepted.iter().any(|a| a.entry.id == c.entry.id))
            .map(row_id)
            .collect();
        return if accepted.len() != same_top {
            let reason = "equally specific driver compatibility rows disagree";
            answer("unresolved", reason, ids(&accepted), rejected)
        } else {
            let reason = "one driver row satisfies every queried runtime and server constraint";
            answer("supported", reason, ids(&accepted), rejected)
        };
    }
    if !authoritative.is_empty() {
        let reason = "no complete driver compatibility row satisfies all constraints; constraints from different rows cannot be combined";
        return answer("not-supported", reason, Vec::new(), ids(&authoritative));
    }
    let blocked: Vec<&Candidate> = candidates
        .iter()
        .filter(|c| c.status == "not-supported")
        .collect();
    if !blocked.is_empty() {
        let reason = "a documented driver constraint mismatch blocks the queried tuple";
        return answer("not-supported", reason, Vec::new(), ids(&blocked));
    }
    let reason = if !candidates.is_empty() {
        "applicable driver rows do not document every queried axis".to_owned()
    } else if filters.evidence == "all" {
        "no driver compatibility row matches the queried subject version".to_owned()
    } else {
        format!(
            "no applicable {} driver compatibility evidence",
            filters.evidence
        )
    };
    answer("unknown", &reason, Vec::new(), Vec::new())
}
