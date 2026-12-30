//! Ported from `src/packed/packed-index.ts`: the npm package's verdict index, read with byte offsets.

use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde_json::Value;

use super::compact_registry::decode_registry_rule;
use crate::errors::{EbbError, EbbErrorCode};

#[derive(Debug, Default)]
pub struct PackedIndex {
    /// The verdict fields of each rule.
    pub rules: Vec<Value>,
    spans: Vec<(u64, usize)>,
    dictionary: Option<Vec<String>>,
    pub unmaintained: Option<Value>,
    pub runtime_support: Option<Value>,
}

impl PackedIndex {
    /// The original object of `rules[position]`, read from the registry file.
    pub fn full_rule(&self, position: usize, registry_path: &Path) -> Result<Value, EbbError> {
        let id = self.rules[position]["id"].as_str().unwrap_or_default();
        let fail = |message: String| EbbError::new(EbbErrorCode::DataUnavailable, message);
        let (offset, length) = self.spans[position];
        let mut file = std::fs::File::open(registry_path)?;
        file.seek(SeekFrom::Start(offset))?;
        let mut bytes = Vec::new();
        file.take(length as u64).read_to_end(&mut bytes)?;
        if bytes.len() < length {
            return Err(fail(format!("Incomplete packed registry record for {id}")));
        }
        let value: Value = serde_json::from_slice(&bytes)
            .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))?;
        let parsed = match &self.dictionary {
            Some(dictionary) => decode_registry_rule(&value, dictionary)?,
            None => value,
        };
        if parsed["id"] != id {
            return Err(fail(format!("Packed registry index mismatch for {id}")));
        }
        Ok(parsed)
    }
}

/// `None` when there is no index file.
pub fn read_packed_index(index_path: &Path) -> Result<Option<PackedIndex>, EbbError> {
    let text = match std::fs::read(index_path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    let mut index: Value = serde_json::from_slice(&text)
        .map_err(|error| EbbError::plain(EbbErrorCode::Internal, error.to_string()))?;
    let mut packed = PackedIndex {
        dictionary: serde_json::from_value(index["dictionary"].take()).unwrap_or_default(),
        unmaintained: index.get("unmaintained").cloned(),
        runtime_support: index.get("runtimeSupport").cloned(),
        ..PackedIndex::default()
    };
    for row in index["rows"].as_array().into_iter().flatten() {
        packed.rules.push(row[0].clone());
        let number = |i: usize| row[i].as_u64().unwrap_or_default();
        packed.spans.push((number(1), number(2) as usize));
    }
    Ok(Some(packed))
}
