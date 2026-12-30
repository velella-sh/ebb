//! Ported from `src/validate/semantic.ts`.

use serde_json::Value;

use super::declaration::{MILESTONE_NAMES, declaration_issue, https};
use super::issues::Issue;
use crate::errors::{EbbError, EbbErrorCode};
use crate::purl::{identity_of, parse_purl};
use crate::registry::{is_iso_date, js_string, schemes_for_purl_type};
use crate::vers::covers::covers_after;
use crate::vers::{VersRange, parse_vers, validate_vers_versions, vers_contains, version_scheme};

pub fn declaration_ranges_overlap(first: &VersRange, second: &VersRange) -> Result<bool, EbbError> {
    let scheme = version_scheme(&first.scheme)?;
    if scheme.names != version_scheme(&second.scheme)?.names {
        return Ok(false);
    }
    let compare = scheme.compare;
    // Coverage changes only at a constraint. Check the boundary itself and the open space after it.
    if covers_after(first, compare, None)? && covers_after(second, compare, None)? {
        return Ok(true);
    }
    for constraint in first.constraints.iter().chain(&second.constraints) {
        let version = constraint.version.as_str();
        if vers_contains(first, version)? && vers_contains(second, version)?
            || covers_after(first, compare, Some(version))?
                && covers_after(second, compare, Some(version))?
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn truthy_text(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.is_empty())
}

/// The checks the schema cannot express. `doc` passed the schema.
pub fn declaration_semantics(doc: &Value) -> Result<Vec<Issue>, EbbError> {
    let mut issues = Vec::new();
    let mut add = |code: &str, pointer: &str, message: &str| {
        issues.push(declaration_issue(code, pointer, message));
    };
    let mut kind = None;
    let component = doc["component"].as_str().unwrap_or_default();
    match parse_purl(component).and_then(|parsed| Ok((identity_of(&parsed)?, parsed.kind))) {
        Ok((identity, found)) if identity == component => kind = Some(found),
        _ => add(
            "01",
            "/component",
            "use a canonical, unversioned PURL without qualifiers or subpath",
        ),
    }
    if truthy_text(&doc["policy"]).is_some_and(|url| https(url).is_none()) {
        add("01", "/policy", "use an HTTPS URL without credentials");
    }
    if truthy_text(&doc["cle"]).is_some_and(|url| https(url).is_none()) {
        add("06", "/cle", "use an HTTPS URL without credentials");
    }

    let mut preceding: Vec<(VersRange, usize)> = Vec::new();
    for (index, line) in doc["lines"].as_array().into_iter().flatten().enumerate() {
        let path = format!("/lines/{index}");
        let parsed = parse_vers(line["versions"].as_str().unwrap_or_default()).and_then(|parsed| {
            validate_vers_versions(&parsed)?;
            if let Some(kind) = kind.as_deref()
                && let Some(allowed) = schemes_for_purl_type(kind)
                && !allowed.contains(&parsed.scheme.as_str())
            {
                return Err(EbbError::new(
                    EbbErrorCode::InvalidVersion,
                    format!("use {} for pkg:{kind}", allowed.join(" or ")),
                ));
            }
            Ok(parsed)
        });
        let released = line.get("released");
        match parsed {
            Err(error) => add("02", &format!("{path}/versions"), &error.message),
            Ok(range) => {
                let scheme = version_scheme(&range.scheme)?;
                for (prior, at) in &preceding {
                    if version_scheme(&prior.scheme)?.names != scheme.names {
                        add(
                            "02",
                            &format!("{path}/versions"),
                            "use the same version ordering for every line",
                        );
                        break;
                    }
                    if declaration_ranges_overlap(prior, &range)? {
                        let message = format!("version range overlaps line {}", at + 1);
                        add("02", &format!("{path}/versions"), &message);
                        break;
                    }
                }
                if let Some(released) = released {
                    let version = js_string(released.get("version"));
                    let inside = (scheme.compare)(&version, &version)
                        .and_then(|_| vers_contains(&range, &version));
                    if !inside.unwrap_or(false) {
                        add(
                            "02",
                            &format!("{path}/released/version"),
                            "use a released version within this line's range",
                        );
                    }
                }
                preceding.push((range, index));
            }
        }

        let mut previous: Option<String> = None;
        if let Some(released) = released {
            if is_iso_date(&released["date"]) {
                previous = released["date"].as_str().map(str::to_owned);
            } else {
                add(
                    "02",
                    &format!("{path}/released/date"),
                    "use a real UTC calendar date",
                );
            }
        }
        for key in MILESTONE_NAMES {
            let Some(milestone) = line.get(key) else {
                continue;
            };
            let (date, suffix) = if milestone.is_string() {
                (milestone, "")
            } else {
                (&milestone["date"], "/date")
            };
            let pointer = format!("{path}/{key}{suffix}");
            let Some(day) = date.as_str().filter(|_| is_iso_date(date)) else {
                add("02", &pointer, "use a real UTC calendar date");
                continue;
            };
            match &previous {
                Some(before) if day < before.as_str() => {
                    let message = format!("must be on or after the preceding milestone ({before})");
                    add("02", &pointer, &message);
                }
                _ => previous = Some(day.to_owned()),
            }
        }
    }
    Ok(issues)
}
