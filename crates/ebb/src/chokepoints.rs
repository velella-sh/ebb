//! Ported from `src/chokepoints.ts`.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::{Value, json};

use crate::line_states::{ReleaseLineState, release_line_of};
use crate::purl::js_cmp;

fn text<'a>(node: &'a Value, key: &str) -> &'a str {
    node[key].as_str().unwrap_or_default()
}

fn release(node: &Value) -> String {
    format!("{}\t{}", text(node, "purl"), text(node, "version"))
}

fn children(node: &Value) -> &[Value] {
    node["dependencies"]
        .as_array()
        .map_or(&[][..], Vec::as_slice)
}

fn step(node: &Value) -> Value {
    json!({ "purl": node["purl"], "version": node["version"] })
}

/// The direct parents that bring old release lines into a tree, those with the most first.
pub fn old_line_introducers(root: &Value, lines: &[ReleaseLineState]) -> Vec<Value> {
    let states: HashMap<String, &ReleaseLineState> = lines
        .iter()
        .map(|row| (format!("{}\t{}", row.purl, row.line), row))
        .collect();
    // A repeated release has its dependencies at one occurrence only.
    let mut dependencies: HashMap<String, &[Value]> = HashMap::new();
    let mut nodes = vec![root];
    let mut next = 0;
    while let Some(&node) = nodes.get(next) {
        next += 1;
        let key = release(node);
        if children(node).len() > dependencies.get(&key).map_or(0, |found| found.len()) {
            dependencies.insert(key, children(node));
        }
        nodes.extend(children(node));
    }

    type Introducer = (String, String, IndexMap<String, Value>);
    let mut introducers: IndexMap<String, Introducer> = IndexMap::new();
    let mut walked = HashSet::new();
    // Breadth first, so the first path to a release is a shortest one.
    let mut queue = vec![(root, vec![step(root)])];
    let mut next = 0;
    while next < queue.len() {
        let (node, path) = (queue[next].0, queue[next].1.clone());
        next += 1;
        let repeated = node["repeated"] == true;
        let key = release(node);
        if repeated && walked.contains(&key) {
            continue;
        }
        let below = if repeated {
            dependencies.get(&key).copied().unwrap_or_default()
        } else {
            children(node)
        };
        walked.insert(key);
        let parent_line = release_line_of(text(node, "version"));
        for child in below {
            let mut child_path = path.clone();
            child_path.push(step(child));
            queue.push((child, child_path.clone()));
            let (Some(parent_line), Some(line)) =
                (&parent_line, release_line_of(text(child, "version")))
            else {
                continue;
            };
            let Some(row) = states.get(&format!("{}\t{line}", text(child, "purl"))) else {
                continue;
            };
            if row.state == "active" {
                continue;
            }
            let purl = text(node, "purl");
            let introducer = introducers
                .entry(format!("{purl}\t{parent_line}"))
                .or_insert_with(|| (purl.to_owned(), parent_line.clone(), IndexMap::new()));
            introducer.2.entry(release(child)).or_insert_with(|| {
                json!({
                    "purl": child["purl"],
                    "version": child["version"],
                    "line": line,
                    "state": row.state,
                    "date": row.date,
                    "url": row.url,
                    "path": child_path,
                })
            });
        }
    }
    let mut found: Vec<Introducer> = introducers.into_values().collect();
    found.sort_by(|a, b| {
        b.2.len()
            .cmp(&a.2.len())
            .then_with(|| js_cmp(&a.0, &b.0))
            .then_with(|| js_cmp(&a.1, &b.1))
    });
    found
        .into_iter()
        .map(|(purl, line, mut entries)| {
            entries.sort_by(|a, _, b, _| js_cmp(a, b));
            let introduces: Vec<Value> = entries.into_values().collect();
            json!({ "purl": purl, "line": line, "introduces": introduces })
        })
        .collect()
}
