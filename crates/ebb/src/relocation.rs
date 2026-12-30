//! Ported from `src/relocation.ts`: bounded traversal of evidenced package relocations.

use serde_json::{Value, json};

use crate::errors::EbbError;

const MAX_RELOCATION_HOPS: usize = 8;

pub struct RelocationStep {
    /// The replacement item as the rule writes it.
    pub item: Value,
    pub version: String,
    pub pom: String,
}

pub enum Step {
    Moved(RelocationStep),
    MissingPom,
    Resolved,
}

/// Follows relocations until none applies, a package repeats or the bound is hit. Returns the last item and
/// `{ hops, stop }`.
pub fn follow_relocations(
    purl: &str,
    version: &str,
    mut step: impl FnMut(&str, &str) -> Result<Step, EbbError>,
) -> Result<(Option<Value>, Value), EbbError> {
    let mut hops = Vec::new();
    let mut visited = vec![format!("{purl}@{version}")];
    let (mut purl, mut version) = (purl.to_owned(), version.to_owned());
    let mut item = None;
    let mut stop = "depth-limit";
    while hops.len() < MAX_RELOCATION_HOPS {
        let next = match step(&purl, &version)? {
            Step::Moved(next) => next,
            Step::MissingPom => {
                stop = "missing-pom";
                break;
            }
            Step::Resolved => {
                stop = "resolved";
                break;
            }
        };
        let target = next.item["purl"].as_str().unwrap_or_default().to_owned();
        hops.push(json!({
            "from": format!("{purl}@{version}"),
            "to": format!("{target}@{}", next.version),
            "pom": next.pom,
        }));
        item = Some(next.item);
        (purl, version) = (target, next.version);
        let seen = format!("{purl}@{version}");
        if visited.contains(&seen) {
            stop = "cycle";
            break;
        }
        visited.push(seen);
    }
    Ok((item, json!({ "hops": hops, "stop": stop })))
}
