//! The GPU query of `src/compat.ts`.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Value, json};

use super::{Compiled, invalid_version, list, pattern, text};
use crate::errors::EbbError;
use crate::purl::purl_identity;
use crate::registry::js_string;
use crate::vers::{parse_vers, vers_contains};

const CUDA: &str = "pkg:generic/nvidia/cuda";
const CUDNN: &str = "pkg:generic/nvidia/cudnn";
const DRIVER: &str = "pkg:generic/nvidia/driver";
const HARDWARE: &str = "GPU architecture and hardware support are not evaluated.";
const MINOR: [&str; 2] = [
    "Minor version compatibility has a limited feature set; newer features can require a newer driver.",
    "Applications that compile to PTX need the driver that ships with their toolkit or newer.",
];

fn requirement<'a>(row: &'a Value, purl: &str) -> Option<&'a str> {
    list(row, "requires")
        .iter()
        .find(|entry| entry["purl"] == purl)
        .and_then(|entry| entry["vers"].as_str())
}

/// The exact version of an equality requirement such as `vers:intdot/12.1`.
fn exact<'a>(row: &'a Value, purl: &str) -> Option<&'a str> {
    requirement(row, purl).map(|vers| vers.strip_prefix("vers:intdot/").unwrap_or(vers))
}

fn vers_matches(vers: &str, version: &str) -> Result<bool, EbbError> {
    vers_contains(&parse_vers(vers)?, version)
}

fn check_version(value: Option<&Value>, label: &str) -> Result<(), EbbError> {
    static DOTTED: LazyLock<Regex> = LazyLock::new(|| pattern(r"^[0-9]+(?:\.[0-9]+){0,3}$"));
    if value.is_some() && !DOTTED.is_match(&js_string(value)) {
        return Err(invalid_version(format!(
            "Invalid {label} version \"{}\".",
            js_string(value)
        )));
    }
    Ok(())
}

pub(super) fn supports(compiled: &[Compiled], query: &Value) -> Result<Value, EbbError> {
    let subject = purl_identity(text(query, "subject"))?;
    let version = text(query, "version");
    let os = text(query, "os");
    if os != "linux" && os != "windows" {
        return Err(invalid_version(format!(
            "Invalid os \"{}\"; expected linux or windows.",
            js_string(query.get("os"))
        )));
    }
    check_version(query.get("driver"), "driver")?;
    check_version(query.get("cuda"), "CUDA")?;
    check_version(query.get("cudnn"), "cuDNN")?;
    let build = query["build"].as_str();
    let driver = query["driver"].as_str();
    let echo = json!({
        "subject": subject,
        "version": query["version"],
        "os": os,
        "build": build,
        "driver": driver,
        "cuda": query["cuda"].as_str(),
        "cudnn": query["cudnn"].as_str(),
    });
    let mut evidence: Vec<Value> = Vec::new();
    let cite = |evidence: &mut Vec<Value>, row: &Value| {
        evidence.push(json!({ "rowId": row["id"], "source": row["source"] }));
    };
    let answer = |status: &str,
                  reason: String,
                  requirement: Option<&Value>,
                  minimum: Option<Value>,
                  caveats: Vec<&str>,
                  evidence: Vec<Value>| {
        Ok(json!({
            "schemaVersion": "ebb.gpu-compatibility.v1",
            "query": echo,
            "status": status,
            "reason": reason,
            "requirement": requirement,
            "driver": minimum,
            "caveats": caveats,
            "evidence": evidence,
        }))
    };
    let unknown = |reason: &str| {
        answer(
            "unknown",
            reason.to_owned(),
            None,
            None,
            Vec::new(),
            Vec::new(),
        )
    };

    if build == Some("cpu") {
        let reason = "a CPU-only build has no CUDA or driver requirement".to_owned();
        return answer("not-required", reason, None, None, Vec::new(), Vec::new());
    }

    let live: Vec<&Compiled> = compiled
        .iter()
        .filter(|entry| {
            !entry.withdrawn() && text(&entry.row, "id").starts_with("gpu-compatibility.")
        })
        .collect();
    let mut framework: Vec<&Value> = Vec::new();
    for entry in &live {
        if entry.identity == subject && vers_matches(text(&entry.row, "subjectVers"), version)? {
            framework.push(&entry.row);
        }
    }
    if framework.is_empty() {
        return unknown("no official CUDA build or tested configuration covers this release");
    }
    let torch = subject == "pkg:pypi/torch";
    let mut tuple: Vec<&Value> = Vec::new();
    // A torch scope is the build variant; its wheels cover Linux and Windows. A TensorFlow scope is the OS.
    for row in framework {
        let scope = row["scope"].as_str();
        let matching = if torch {
            build.is_none() || scope == build
        } else {
            scope == Some(os) && build.is_none()
        };
        if !matching {
            continue;
        }
        if let Some(cuda) = query["cuda"].as_str()
            && !vers_matches(requirement(row, CUDA).unwrap_or_default(), cuda)?
        {
            continue;
        }
        if let Some(cudnn) = query["cudnn"].as_str() {
            match requirement(row, CUDNN) {
                Some(vers) if vers_matches(vers, cudnn)? => {}
                _ => continue,
            }
        }
        tuple.push(row);
    }
    let row = match tuple.as_slice() {
        [row] => *row,
        [] => {
            return unknown(
                "this combination is not listed; an absent tested combination is inconclusive",
            );
        }
        _ => return unknown("several builds exist for this release; specify build or cuda"),
    };
    cite(&mut evidence, row);
    let cuda = exact(row, CUDA).unwrap_or_default();
    let needs = json!({
        "cuda": cuda,
        "cudnn": exact(row, CUDNN),
        "runtime": if torch { "bundled" } else { "tested-configuration" },
    });

    let mut nvidia: Vec<&Value> = Vec::new();
    for entry in &live {
        if entry.identity == CUDA && vers_matches(text(&entry.row, "subjectVers"), cuda)? {
            nvidia.push(&entry.row);
        }
    }
    let scoped = |kind: &str| {
        let scope = format!("{os}-{kind}");
        nvidia
            .iter()
            .copied()
            .find(|row| row["scope"] == scope.as_str())
    };
    let toolkit = scoped("toolkit");
    let minor = scoped("minor");
    let floor_of = |row: &Value| {
        let vers = requirement(row, DRIVER).unwrap_or_default();
        vers.strip_prefix("vers:intdot/>=")
            .unwrap_or(vers)
            .to_owned()
    };
    let Some(floor) = minor.or(toolkit) else {
        let reason = format!("no NVIDIA driver minimum is documented for CUDA {cuda}");
        return answer("unknown", reason, Some(&needs), None, Vec::new(), evidence);
    };
    let mode = if minor.is_some() {
        "minor-version"
    } else {
        "toolkit"
    };
    let fallback = json!({ "minimum": floor_of(floor), "mode": mode });
    let needs = Some(&needs);

    let Some(driver) = driver else {
        cite(&mut evidence, floor);
        let reason = "no driver version was supplied".to_owned();
        return answer(
            "unknown",
            reason,
            needs,
            Some(fallback),
            Vec::new(),
            evidence,
        );
    };
    let meets = |row: &Value| vers_matches(requirement(row, DRIVER).unwrap_or_default(), driver);
    if let Some(toolkit) = toolkit
        && meets(toolkit)?
    {
        cite(&mut evidence, toolkit);
        let reason = "the driver meets the toolkit's documented minimum".to_owned();
        let minimum = json!({ "minimum": floor_of(toolkit), "mode": "toolkit" });
        return answer(
            "supported",
            reason,
            needs,
            Some(minimum),
            vec![HARDWARE],
            evidence,
        );
    }
    cite(&mut evidence, floor);
    if let Some(minor) = minor
        && meets(minor)?
    {
        let reason =
            "the driver meets the minor version compatibility minimum of the CUDA release family";
        let caveats = vec![MINOR[0], MINOR[1], HARDWARE];
        return answer(
            "supported",
            reason.to_owned(),
            needs,
            Some(fallback),
            caveats,
            evidence,
        );
    }
    let reason = format!(
        "the driver is older than the documented minimum {}",
        floor_of(floor)
    );
    answer(
        "not-supported",
        reason,
        needs,
        Some(fallback),
        Vec::new(),
        evidence,
    )
}
