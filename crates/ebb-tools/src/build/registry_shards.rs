//! Ported from `tools/build/registry-shards.ts`.

use crate::js::{self, re};
use crate::{Error, Result};
use indexmap::{IndexMap, IndexSet};
use serde_json::{Map, Value, json};
use std::path::Path;
use velella_ebb::validate::js::{locale_compare, parse, stringify};

pub const SHARD_LIMIT: usize = 900 * 1024;

/// Whether a repository path names a shard file.
pub fn is_shard_path(path: &str) -> bool {
    js::test(
        re!(r"^registry/shards/([a-z0-9-]+)/\d{2}-[a-z0-9-]+\.json$"),
        path,
    )
}

/// Shard files by path.
pub type Parts = IndexMap<String, String>;

fn read_json(text: &str) -> Result<Value> {
    parse(text).map_err(|error| Error(error.message))
}

fn document(value: &Value) -> String {
    stringify(value, 2) + "\n"
}

fn items<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> {
    value[key].as_array().into_iter().flatten()
}

fn id(value: &Value, key: &str) -> String {
    value[key].as_str().unwrap_or_default().to_owned()
}

/// One registry document from its shards.
pub fn assemble(name: &str, parts: &Parts) -> Result<String> {
    let mut header: Option<Map<String, Value>> = None;
    let mut ids = IndexSet::new();
    let [
        mut rules,
        mut unmaintained,
        mut support,
        mut claims,
        mut fixes,
    ] = [const { Vec::<Value>::new() }; 5];
    let mut sorted: Vec<_> = parts.iter().collect();
    sorted.sort_by(|(a, _), (b, _)| locale_compare(a, b));
    for (path, text) in sorted {
        if text.len() > SHARD_LIMIT {
            return Err(Error(format!("Registry shard exceeds 900 KiB: {path}")));
        }
        let Value::Object(mut part) = read_json(text)? else {
            return Err(Error(format!("Inconsistent registry header: {path}")));
        };
        let own_rules = part.shift_remove("rules").unwrap_or_default();
        let evidence = part.shift_remove("unmaintained").unwrap_or_default();
        let runtime = part.shift_remove("runtimeSupport").unwrap_or_default();
        let context = part.shift_remove("supportContext").unwrap_or_default();
        claims.extend(items(&context, "claims").cloned());
        fixes.extend(items(&context, "fixes").cloned());
        let expected = header.get_or_insert_with(|| part.clone());
        unmaintained.extend(evidence.as_array().into_iter().flatten().cloned());
        support.extend(runtime.as_array().into_iter().flatten().cloned());
        if part.get("ecosystem").and_then(Value::as_str) != Some(name)
            || part.get("schemaVersion").and_then(Value::as_str) != Some("ebb.registry.v2")
            || part != *expected
        {
            return Err(Error(format!("Inconsistent registry header: {path}")));
        }
        let Value::Array(own_rules) = own_rules else {
            return Err(Error::new("rules is not iterable"));
        };
        for rule in own_rules {
            let rule_id = id(&rule, "id");
            if rule["ecosystem"] != name || !ids.insert(rule_id.clone()) {
                return Err(Error(format!(
                    "Invalid or duplicate rule in {path}: {rule_id}"
                )));
            }
            rules.push(rule);
        }
    }
    let Some(header) = header else {
        return Err(Error(format!("Empty shard directory: {name}")));
    };
    let mut out = Value::Object(header);
    out["rules"] = Value::Array(rules);
    if !unmaintained.is_empty() {
        out["unmaintained"] = Value::Array(unmaintained);
    }
    if !support.is_empty() {
        out["runtimeSupport"] = Value::Array(support);
    }
    if !claims.is_empty() {
        out["supportContext"] = json!({ "claims": claims });
        if !fixes.is_empty() {
            out["supportContext"]["fixes"] = Value::Array(fixes);
        }
    }
    Ok(document(&out))
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn read_parts(directory: &Path) -> Result<Parts> {
    let mut names = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        names.push(entry?.file_name().to_string_lossy().into_owned());
    }
    names.sort_by(|a, b| js::cmp(a, b));
    let mut parts = Parts::new();
    for file in names {
        let path = directory.join(&file);
        if !is_shard_path(&format!("registry/shards/{}/{file}", file_name(directory))) {
            return Err(Error(format!("Invalid shard path: {}", path.display())));
        }
        let text = std::fs::read_to_string(&path)?;
        parts.insert(path.to_string_lossy().into_owned(), text);
    }
    Ok(parts)
}

/// Writes the one document per ecosystem that a source tree's shards make.
pub fn build_registries(root: &Path) -> Result<()> {
    let directory = root.join("registry").join("shards");
    if !directory.exists() {
        return Ok(());
    }
    for entry in std::fs::read_dir(&directory)? {
        let name = entry?.file_name().to_string_lossy().into_owned();
        let path = root.join("registry").join(format!("{name}.json"));
        let text = assemble(&name, &read_parts(&directory.join(&name))?)?;
        if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            std::fs::write(&path, text)?;
        }
    }
    Ok(())
}

fn shard_directory(path: &Path) -> (String, std::path::PathBuf) {
    let file = file_name(path);
    let name = file.strip_suffix(".json").unwrap_or(&file).to_owned();
    let directory = path
        .parent()
        .unwrap_or(Path::new(""))
        .join("shards")
        .join(&name);
    (name, directory)
}

/// Whether a registry file is assembled from shards.
pub fn is_sharded(path: &Path) -> bool {
    shard_directory(path).1.exists()
}

/// `azure-functions` of `serverless.azure-functions.node-18`.
fn product(id: &str) -> String {
    id.split('.').take(2).collect::<Vec<_>>().join(".")
}

/// Writes a registry and its shards. Corrections stay in their part; new IDs go to the last one.
pub fn write_registry(path: &Path, text: &str) -> Result<()> {
    let (name, directory) = shard_directory(path);
    if !directory.exists() {
        return Ok(std::fs::write(path, text)?);
    }
    let parts = read_parts(&directory)?;
    let Value::Object(mut header) = read_json(text)? else {
        return Err(Error(format!("Update would reorder {}", path.display())));
    };
    let rules = header.shift_remove("rules").unwrap_or_default();
    let unmaintained = header.shift_remove("unmaintained").unwrap_or_default();
    let runtime = header.shift_remove("runtimeSupport");
    let context = header.shift_remove("supportContext").unwrap_or_default();

    let mut owners: IndexMap<String, String> = IndexMap::new();
    let mut evidence_owners = IndexMap::new();
    let mut claim_owners = IndexMap::new();
    let mut buckets: IndexMap<&String, Vec<Value>> = IndexMap::new();
    for (file, raw) in &parts {
        buckets.insert(file, Vec::new());
        let part = read_json(raw)?;
        for rule in items(&part, "rules") {
            owners.insert(id(rule, "id"), file.clone());
        }
        for row in items(&part, "unmaintained") {
            evidence_owners.insert(id(row, "purl"), file.clone());
        }
        for claim in items(&part["supportContext"], "claims") {
            claim_owners.insert(id(claim, "id"), file.clone());
        }
    }
    let Some(last) = parts.keys().last() else {
        return Err(Error(format!("Empty shard directory: {name}")));
    };
    for rule in rules.as_array().into_iter().flatten() {
        let owner = owners.get(&id(rule, "id")).unwrap_or(last);
        if let Some(bucket) = buckets.get_mut(owner) {
            bucket.push(rule.clone());
        }
    }
    let mut evidence: IndexMap<&String, Vec<Value>> = IndexMap::new();
    for row in unmaintained.as_array().into_iter().flatten() {
        let owner = evidence_owners.get(&id(row, "purl")).unwrap_or(last);
        evidence.entry(owner).or_default().push(row.clone());
    }
    // A new claim joins the part that owns rules of the same product.
    let product_owners: IndexMap<String, &String> = owners
        .iter()
        .map(|(id, file)| (product(id), file))
        .collect();
    let mut claims: IndexMap<&String, Vec<Value>> = IndexMap::new();
    for claim in items(&context, "claims") {
        let claim_id = id(claim, "id");
        let owner = claim_owners
            .get(&claim_id)
            .or_else(|| product_owners.get(&product(&claim_id)).copied())
            .unwrap_or(last);
        claims.entry(owner).or_default().push(claim.clone());
    }
    let mut next = Parts::new();
    for (file, group) in buckets {
        let mut out = Value::Object(header.clone());
        out["rules"] = Value::Array(group);
        if let Some(evidence) = evidence.get(file) {
            out["unmaintained"] = json!(evidence);
        }
        if file == last
            && let Some(runtime) = runtime.as_ref().filter(|r| !r.is_null())
        {
            out["runtimeSupport"] = runtime.clone();
        }
        if let Some(claims) = claims.get(file) {
            out["supportContext"] = json!({ "claims": claims });
            if file == last
                && let Some(fixes) = context.get("fixes")
            {
                out["supportContext"]["fixes"] = fixes.clone();
            }
        }
        next.insert(file.clone(), document(&out));
    }
    if read_json(&assemble(&name, &next)?)? != read_json(text)? {
        return Err(Error(format!("Update would reorder {}", path.display())));
    }
    for (file, raw) in &next {
        if parts.get(file) != Some(raw) {
            std::fs::write(file, raw)?;
        }
    }
    Ok(std::fs::write(path, text)?)
}

/// `registry-shards <registry file>`: rewrites the file and its shards.
pub fn main(arguments: &[String]) -> Result<u8> {
    let path = Path::new(arguments.first().map_or("", String::as_str));
    write_registry(path, &std::fs::read_to_string(path)?)?;
    Ok(0)
}
