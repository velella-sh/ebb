//! Embeds the data TypeScript reads from the package, gzipped, so the crate stands on its own.
//!
//! In the repository the files are read from its root. A packaged crate holds them under `embedded/`, which in the
//! repository is made of symlinks that `cargo package` follows. Some registries are kept in shards and assembled
//! by `npm run build`; they are assembled here the same way, so the Rust build needs no Node.

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};

use flate2::{Compression, write::GzEncoder};
use serde_json::{Value, json, value::RawValue};

include!("src/data/ecosystem_names.rs");

const TABLES: [&str; 4] = [
    "image-variants",
    "codenames",
    "release-metadata",
    "release-history",
];

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("set by Cargo"));
    let repository = manifest.join("../..");
    let root = if repository.join("registry/shards").is_dir() {
        repository
    } else {
        manifest.join("embedded")
    };
    let out = PathBuf::from(std::env::var("OUT_DIR").expect("set by Cargo"));
    let read = |path: &str| -> String {
        let file = root.join(path);
        println!("cargo::rerun-if-changed={}", file.display());
        std::fs::read_to_string(&file).unwrap_or_else(|error| panic!("{}: {error}", file.display()))
    };

    let mut arms = String::new();
    let mut embed = |path: &str, text: &str, out: &Path| {
        let name = path.replace('/', "_") + ".gz";
        let mut encoder = GzEncoder::new(Vec::new(), Compression::best());
        // Whitespace costs bytes even gzipped. The catalogue is not JSON and stays as it is.
        let minified = serde_json::from_str::<Value>(text).map(|value| value.to_string());
        encoder
            .write_all(minified.as_deref().unwrap_or(text).as_bytes())
            .expect("writing to memory");
        std::fs::write(
            out.join(&name),
            encoder.finish().expect("writing to memory"),
        )
        .expect("OUT_DIR is writable");
        writeln!(
            arms,
            "        {path:?} => include_bytes!(concat!(env!(\"OUT_DIR\"), \"/{name}\")),"
        )
        .expect("a string");
    };

    // `embedded/registry/shards` is excluded from the package, so a packaged crate has `embedded/shards`.
    let shards = [root.join("registry/shards"), root.join("shards")]
        .into_iter()
        .find(|directory| directory.is_dir())
        .expect("the registry shards");
    println!("cargo::rerun-if-changed={}", shards.display());

    // The WebAssembly build exports only `check`, `checkAll` and `rulesFor`, so it goes without what they never read.
    let wasm = std::env::var("CARGO_CFG_TARGET_ARCH").is_ok_and(|arch| arch == "wasm32");
    // Rule purls are canonical and version-less (the registry validation says so), so they are identities.
    let mut owners = serde_json::Map::new();
    let mut reviewed_through = String::new();
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let path = format!("registry/{ecosystem}.json");
        let parts = shards.join(ecosystem);
        let text = if parts.is_dir() {
            assemble(&parts)
        } else {
            read(&path)
        };
        let registry: Value =
            serde_json::from_str(&text).unwrap_or_else(|error| panic!("{path}: {error}"));
        for rule in registry["rules"].as_array().into_iter().flatten() {
            if let Some(reviewed) = rule["provenance"]["reviewedAt"].as_str()
                && reviewed > reviewed_through.as_str()
            {
                reviewed_through = reviewed.to_owned();
            }
            if let Some(purl) = rule["purl"].as_str() {
                let list = owners
                    .entry(purl)
                    .or_insert_with(|| Value::Array(Vec::new()));
                let list = list.as_array_mut().expect("an array was inserted");
                if list.last().is_none_or(|last| last != ecosystem) {
                    list.push(ecosystem.into());
                }
            }
        }
        // The verdict index stores byte offsets, so it has to read the bytes that are embedded.
        let text = registry.to_string();
        embed(&path, &text, &out);
        // WebAssembly reads the index out of the registry instead, so it is not downloaded twice.
        if !wasm {
            embed(
                &format!("verdict/{ecosystem}"),
                &verdict_index(&text, &registry),
                &out,
            );
        }
    }
    let other: &[&str] = if wasm {
        &[]
    } else {
        &[
            "data/sigstore-trusted-root.json",
            "registry/sources.lock.json",
            "registry/tables/predictions.json",
        ]
    };
    for path in ["registry/github-actions-shas.json"].iter().chain(other) {
        embed(path, &read(path), &out);
    }
    for table in TABLES {
        let path = format!("registry/tables/{table}.json");
        embed(&path, &read(&path), &out);
    }
    let routes = read("tools/site-data/public-rule-routes.ts");
    let catalogue = routes
        .split_once('`')
        .and_then(|(_, rest)| rest.rsplit_once('`'))
        .expect("the route catalogue is one template string")
        .0;
    embed("public-rule-routes", catalogue, &out);
    let lines = read("src/data-update/osv-lines.ts");
    embed("osv-lines", &as_json(&lines), &out);
    embed("registry-owners", &Value::Object(owners).to_string(), &out);

    let code = format!(
        "/// The latest `provenance.reviewedAt` of the bundled rules.\npub const BUNDLED_REVIEWED_THROUGH: &str = {reviewed_through:?};\n\nfn compressed(path: &str) -> Option<&'static [u8]> {{\n    Some(match path {{\n{arms}        _ => return None,\n    }})\n}}\n"
    );
    std::fs::write(out.join("embedded.rs"), code).expect("OUT_DIR is writable");
}

/// The fields a lookup needs before it has picked a rule, and where the whole rule lies in the registry text, as
/// TypeScript's packed index keeps them. `src/data/verdict_data.rs` reads it.
fn verdict_index(text: &str, registry: &Value) -> String {
    assert!(
        registry.get("encoding").is_none(),
        "the bundled registries are read by byte offset, so they cannot be compact"
    );
    let parts: std::collections::HashMap<&str, &RawValue> =
        serde_json::from_str(text).expect("parsed above");
    let spans: Vec<&RawValue> = parts
        .get("rules")
        .map(|rules| serde_json::from_str(rules.get()).expect("an array of rules"))
        .unwrap_or_default();
    let rules: Vec<Value> = spans
        .iter()
        .zip(registry["rules"].as_array().into_iter().flatten())
        .map(|(span, rule)| {
            let mut row = serde_json::Map::new();
            for key in [
                "purl",
                "ecosystem",
                "vers",
                "usageScope",
                "x-usage",
                "usage",
                "runtimeSupport",
            ] {
                if let Some(value) = rule.get(key) {
                    row.insert(key.to_owned(), value.clone());
                }
            }
            let start = span.get().as_ptr() as usize - text.as_ptr() as usize;
            row.insert("span".to_owned(), json!([start, span.get().len()]));
            row.into()
        })
        .collect();
    let list = |key| registry.get(key).cloned().unwrap_or_else(|| json!([]));
    json!({ "rules": rules, "unmaintained": list("unmaintained"), "runtimeSupport": list("runtimeSupport") })
        .to_string()
}

/// The one array literal of a generated TypeScript file, as JSON: keys quoted, trailing commas dropped.
fn as_json(source: &str) -> String {
    let start = source.find('[').expect("an array literal");
    let end = source.rfind(']').expect("an array literal");
    let mut json = String::new();
    for line in source[start..=end].lines().map(str::trim) {
        let line = match line.split_once(':') {
            Some((key, rest))
                if !key.is_empty() && key.chars().all(|c| c.is_ascii_alphabetic()) =>
            {
                format!("\"{key}\":{rest}")
            }
            _ => line.to_owned(),
        };
        if line.starts_with(['}', ']']) && json.ends_with(',') {
            json.pop();
        }
        json.push_str(&line);
    }
    json
}

/// One registry from its shards, in file name order, as `tools/build/registry-shards.ts` assembles it. That tool
/// (and `npm run check`) refuses inconsistent headers and duplicate ids.
fn assemble(directory: &Path) -> String {
    println!("cargo::rerun-if-changed={}", directory.display());
    let mut files: Vec<PathBuf> = std::fs::read_dir(directory)
        .unwrap_or_else(|error| panic!("{}: {error}", directory.display()))
        .map(|entry| entry.expect("a readable directory").path())
        .collect();
    files.sort();
    let mut document = serde_json::Map::new();
    // `rules`, `unmaintained`, `runtimeSupport`, `claims`, `fixes`.
    let mut lists: [Vec<Value>; 5] = Default::default();
    for file in files {
        println!("cargo::rerun-if-changed={}", file.display());
        let text = std::fs::read_to_string(&file)
            .unwrap_or_else(|error| panic!("{}: {error}", file.display()));
        let mut part: serde_json::Map<String, Value> = serde_json::from_str(&text)
            .unwrap_or_else(|error| panic!("{}: {error}", file.display()));
        let mut context = part.shift_remove("supportContext").unwrap_or_default();
        let found = [
            part.shift_remove("rules"),
            part.shift_remove("unmaintained"),
            part.shift_remove("runtimeSupport"),
            context.get_mut("claims").map(Value::take),
            context.get_mut("fixes").map(Value::take),
        ];
        for (list, items) in lists.iter_mut().zip(found) {
            if let Some(Value::Array(items)) = items {
                list.extend(items);
            }
        }
        if document.is_empty() {
            document = part;
        }
    }
    let [rules, unmaintained, runtime_support, claims, fixes] = lists;
    document.insert("rules".to_owned(), rules.into());
    for (key, list) in [
        ("unmaintained", unmaintained),
        ("runtimeSupport", runtime_support),
    ] {
        if !list.is_empty() {
            document.insert(key.to_owned(), list.into());
        }
    }
    if !claims.is_empty() {
        let mut context = serde_json::Map::from_iter([("claims".to_owned(), claims.into())]);
        if !fixes.is_empty() {
            context.insert("fixes".to_owned(), fixes.into());
        }
        document.insert("supportContext".to_owned(), context.into());
    }
    Value::Object(document).to_string()
}
