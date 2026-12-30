//! Ported from `src/mcp/tools/first_clean_version.ts`.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};

use indexmap::IndexMap;
use serde_json::{Map, Value};

use super::{error, reply_json, trimmed};
use crate::dependency_graph::{DependencyGraphSource, open_dependency_graph};
use crate::dependency_tree::TreeAtDateOptions;
use crate::errors::{EbbError, EbbErrorCode};
use crate::first_clean_version::{FirstCleanVersionOptions, find_first_clean_version};
use crate::purl::js_trim;
use crate::upcoming::today;

struct GraphFile {
    file: File,
    size: usize,
}

impl DependencyGraphSource for GraphFile {
    fn size(&self) -> usize {
        self.size
    }

    fn read(&self, offset: usize, length: usize) -> Result<Vec<u8>, EbbError> {
        let mut file = &self.file;
        file.seek(SeekFrom::Start(offset as u64))?;
        let mut bytes = Vec::new();
        file.take(length as u64).read_to_end(&mut bytes)?;
        Ok(bytes)
    }
}

fn open(path: &str) -> Result<GraphFile, EbbError> {
    let file = File::open(path).map_err(|failure| {
        let mut error = EbbError::from(failure);
        // Node's words for the common case.
        if error.code == EbbErrorCode::PackageFileNotFound {
            error.message = format!("ENOENT: no such file or directory, open '{path}'");
        }
        error
    })?;
    let size = file.metadata()?.len() as usize;
    Ok(GraphFile { file, size })
}

pub(super) fn call(args: &Map<String, Value>) -> Result<Value, EbbError> {
    let required = |key: &str| {
        let value = trimmed(args, key);
        if value.is_empty() {
            let code = if key == "graph" {
                EbbErrorCode::DataUnavailable
            } else {
                EbbErrorCode::InvalidPurl
            };
            return Err(error(code, format!("{key} must be a non-empty string.")));
        }
        Ok(value)
    };
    let (purl, dependency, path) = (
        required("purl")?,
        required("dependency")?,
        required("graph")?,
    );
    let day = ["as_of", "asOf"]
        .iter()
        .find_map(|key| args.get(*key).filter(|value| !value.is_null()));
    let day = day
        .and_then(Value::as_str)
        .map_or_else(today, |day| js_trim(day).to_owned());
    let environment: IndexMap<String, String> = args
        .get("pythonEnvironment")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(key, value)| Some((key.clone(), value.as_str()?.to_owned())))
        .collect();

    let graph = open_dependency_graph(open(path)?)?;
    let result = find_first_clean_version(
        &graph,
        purl,
        &FirstCleanVersionOptions {
            dependency,
            tree: TreeAtDateOptions {
                as_of: &day,
                python_environment: Some(&environment),
                ..TreeAtDateOptions::default()
            },
        },
    )?;
    Ok(reply_json(&result, result.clone()))
}
