//! Ported from `src/dependency-graph.ts`.

use std::io::Read;
use std::sync::{Arc, LazyLock};

use flate2::read::ZlibDecoder;
use regex::Regex;
use serde_json::{Value, json};

use crate::errors::{EbbError, EbbErrorCode};
use crate::line_states::release_line_of;
use crate::purl::js_cmp;
use crate::registry::parse_day;

/// Sizes in bytes, shared with the release writer.
pub mod dependency_graph_limits {
    pub const FILE: usize = 64 * 1024 * 1024;
    pub const HISTORY_FILE: usize = 256 * 1024 * 1024;
    pub const COMPRESSED: usize = 1024 * 1024;
    pub const RAW: usize = 4 * 1024 * 1024;
    pub const HEADER: usize = 16;
}
use dependency_graph_limits as limits;

/// Random-access bytes of one immutable snapshot.
pub trait DependencyGraphSource {
    fn size(&self) -> usize;
    fn read(&self, offset: usize, length: usize) -> Result<Vec<u8>, EbbError>;
}

impl DependencyGraphSource for Vec<u8> {
    fn size(&self) -> usize {
        self.len()
    }

    fn read(&self, offset: usize, length: usize) -> Result<Vec<u8>, EbbError> {
        let end = offset.saturating_add(length).min(self.len());
        Ok(self.get(offset..end).unwrap_or_default().to_vec())
    }
}

/// Direct requirements and, when recorded, release history.
pub trait DependencyGraph {
    /// `{ version, requirements }` for a versionless purl and release line.
    fn lookup(&self, purl: &str, line: &str) -> Result<Option<Value>, EbbError>;

    fn has_releases(&self) -> bool {
        false
    }

    /// Recorded releases of a versionless purl. Only called when [`has_releases`](Self::has_releases).
    fn releases(&self, _purl: &str) -> Result<Arc<Vec<Value>>, EbbError> {
        Ok(Arc::default())
    }
}

fn key_shaped(key: &str) -> bool {
    static KEY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^pkg:(npm|pypi|gem|cargo|composer|nuget)/[\x21-\x7e]+\t(?:[0-9]+|0\.[0-9]+)$")
            .expect("a constant pattern")
    });
    KEY.is_match(key)
}

fn reject(reason: &str) -> EbbError {
    EbbError::new(
        EbbErrorCode::DataUnavailable,
        format!("Invalid dependency graph: {reason}."),
    )
}

fn all_strings(value: &Value) -> bool {
    value
        .as_array()
        .is_some_and(|items| items.iter().all(Value::is_string))
}

fn is_requirements(value: &Value) -> bool {
    value
        .as_object()
        .is_some_and(|map| map.values().all(Value::is_string))
}

/// One line entry of a block.
pub fn is_dependency_record(key: &Value, version: &Value, requirements: &Value) -> bool {
    let (Some(key), Some(version)) = (key.as_str(), version.as_str()) else {
        return false;
    };
    if !key_shaped(key) || release_line_of(version).as_deref() != key.split_once('\t').map(|k| k.1)
    {
        return false;
    }
    if key.starts_with("pkg:pypi/") {
        return all_strings(requirements);
    }
    if key.starts_with("pkg:nuget/") {
        return requirements
            .as_object()
            .is_some_and(|groups| groups.values().all(is_requirements));
    }
    is_requirements(requirements)
}

fn is_cargo_feature_data(value: &Value) -> bool {
    value["features"]
        .as_object()
        .is_some_and(|features| features.values().all(all_strings))
        && value["dependencies"].as_array().is_some_and(|items| {
            items.iter().all(|item| {
                item.as_array().is_some_and(|item| {
                    item.len() == 7
                        && item[..3].iter().all(Value::is_string)
                        && item[3..6].iter().all(Value::is_boolean)
                        && all_strings(&item[6])
                })
            })
        })
}

/// The historical catalog at the end of a line block entry.
pub fn is_dependency_history(value: &Value) -> bool {
    value.as_array().is_some_and(|releases| {
        releases.iter().all(|release| {
            let published = release.get("published").is_some_and(|day| {
                day.is_null() || day.as_str().is_some_and(|day| parse_day(day).is_some())
            });
            let requirements = release.get("requirements").is_some_and(|value| {
                value.is_null() || is_requirements(value) || all_strings(value)
            });
            let omissions = release.get("omissions").is_none_or(|value| {
                value.as_array().is_some_and(|items| {
                    items.iter().all(|item| {
                        all_strings(item) && item.as_array().is_some_and(|i| i.len() == 2)
                    })
                })
            });
            release.is_object()
                && release["version"].is_string()
                && release.get("cargo").is_none_or(is_cargo_feature_data)
                && published
                && requirements
                && omissions
        })
    })
}

/// A zlib stream of UTF-8 JSON no longer than `limit`.
fn inflate(bytes: &[u8], limit: usize, exact: bool) -> Result<Value, EbbError> {
    let unreadable = || reject("a part does not inflate to UTF-8 JSON");
    let mut decoder = ZlibDecoder::new(bytes);
    let mut raw = Vec::new();
    // Node inflates a chunk at a time, so damage just past the limit is reported as damage, not as size.
    let read = (&mut decoder)
        .take(limit as u64 + 16 * 1024)
        .read_to_end(&mut raw);
    if read.is_err() {
        return Err(unreadable());
    }
    if raw.len() > limit {
        return Err(reject("a part inflates past its size limit"));
    }
    // A `DecompressionStream` also refuses bytes after the end of the stream.
    if decoder.total_in() != bytes.len() as u64 {
        return Err(unreadable());
    }
    if exact && raw.len() != limit {
        return Err(reject("block size mismatch"));
    }
    let text = std::str::from_utf8(&raw).map_err(|_| unreadable())?;
    serde_json::from_str(text.strip_prefix('\u{feff}').unwrap_or(text)).map_err(|_| unreadable())
}

struct Block {
    first: String,
    start: usize,
    compressed: usize,
    raw: usize,
}

struct Entry {
    key: String,
    version: String,
    requirements: Value,
    history: Option<Value>,
}

/// A graph read from its header and directory.
pub struct OpenedDependencyGraph<S> {
    source: S,
    blocks: Vec<Block>,
    minor: u8,
}

fn read_exact<S: DependencyGraphSource>(
    source: &S,
    offset: usize,
    length: usize,
) -> Result<Vec<u8>, EbbError> {
    let bytes = source.read(offset, length)?;
    if bytes.len() != length {
        return Err(reject("short read"));
    }
    Ok(bytes)
}

fn length_of(value: &Value, maximum: usize) -> Option<usize> {
    let number = value.as_f64()?;
    (number.fract() == 0.0 && number > 0.0 && number <= maximum as f64).then_some(number as usize)
}

/// Opens the dependency graph by reading its header and compressed directory.
pub fn open_dependency_graph<S: DependencyGraphSource>(
    source: S,
) -> Result<OpenedDependencyGraph<S>, EbbError> {
    let size = source.size();
    if !(limits::HEADER..=limits::HISTORY_FILE).contains(&size) {
        return Err(reject("file size"));
    }
    let header = read_exact(&source, 0, limits::HEADER)?;
    let word = |at: usize| u32::from_be_bytes([0, 1, 2, 3].map(|i| header[at + i]));
    if word(0) != 0x4542_4447 {
        return Err(reject("file signature"));
    }
    if header[4] != 1 {
        return Err(reject("unsupported major version"));
    }
    let minor = header[5];
    if minor == 0 && size > limits::FILE {
        return Err(reject("file size"));
    }
    if header[6] != 0 || header[7] != 0 {
        return Err(reject("reserved bytes"));
    }
    if word(12) as usize != size {
        return Err(reject("truncated or extended file"));
    }
    let directory_length = word(8) as usize;
    if directory_length == 0 || directory_length > limits::COMPRESSED.min(size - limits::HEADER) {
        return Err(reject("directory length"));
    }
    let directory = inflate(
        &read_exact(&source, limits::HEADER, directory_length)?,
        limits::RAW,
        false,
    )?;
    let Some(entries) = directory["blocks"].as_array() else {
        return Err(reject("directory"));
    };

    let mut offset = limits::HEADER + directory_length;
    let mut previous = String::new();
    let mut blocks = Vec::new();
    for entry in entries {
        let Some(entry) = entry.as_array() else {
            return Err(reject("directory entry"));
        };
        let part = |i: usize| entry.get(i).unwrap_or(&Value::Null);
        let first = part(0)
            .as_str()
            .filter(|first| key_shaped(first) && js_cmp(first, &previous).is_gt())
            .ok_or_else(|| reject("directory key order"))?;
        let compressed = length_of(part(1), limits::COMPRESSED.min(size.saturating_sub(offset)));
        let (Some(compressed), Some(raw)) = (compressed, length_of(part(2), limits::RAW)) else {
            return Err(reject("block length"));
        };
        previous = first.to_owned();
        blocks.push(Block {
            first: first.to_owned(),
            start: offset,
            compressed,
            raw,
        });
        offset += compressed;
    }
    if offset != size {
        return Err(reject("block lengths do not fill the file"));
    }
    Ok(OpenedDependencyGraph {
        source,
        blocks,
        minor,
    })
}

impl<S: DependencyGraphSource> OpenedDependencyGraph<S> {
    /// The index of the block that can hold `key`, when one can.
    fn block_for(&self, key: &str) -> Option<usize> {
        self.blocks
            .partition_point(|block| js_cmp(&block.first, key).is_le())
            .checked_sub(1)
    }

    fn read_block(&self, index: usize) -> Result<Vec<Entry>, EbbError> {
        let block = &self.blocks[index];
        let end = self.blocks.get(index + 1).map(|next| next.first.as_str());
        let bytes = read_exact(&self.source, block.start, block.compressed)?;
        let entries = inflate(&bytes, block.raw, true)?;
        let entries = entries
            .as_array()
            .filter(|entries| {
                entries
                    .first()
                    .is_some_and(|entry| entry[0] == block.first.as_str())
            })
            .ok_or_else(|| reject("block start"))?;
        let mut previous = "";
        let mut found = Vec::new();
        for entry in entries {
            let line = || reject("line entry");
            let key = entry[0].as_str().ok_or_else(line)?;
            let version = entry[1].as_str().ok_or_else(line)?;
            if js_cmp(key, previous).is_le()
                || end.is_some_and(|end| js_cmp(key, end).is_ge())
                || !is_dependency_record(&entry[0], &entry[1], &entry[2])
            {
                return Err(line());
            }
            previous = key;
            found.push(Entry {
                key: key.to_owned(),
                version: version.to_owned(),
                requirements: entry[2].clone(),
                history: entry.get(3).filter(|_| self.minor >= 1).cloned(),
            });
        }
        Ok(found)
    }
}

impl<S: DependencyGraphSource> DependencyGraph for OpenedDependencyGraph<S> {
    fn lookup(&self, purl: &str, line: &str) -> Result<Option<Value>, EbbError> {
        let key = format!("{purl}\t{line}");
        let Some(index) = self.block_for(&key).filter(|_| key_shaped(&key)) else {
            return Ok(None);
        };
        Ok(self
            .read_block(index)?
            .into_iter()
            .find(|entry| entry.key == key)
            .map(|entry| json!({ "version": entry.version, "requirements": entry.requirements })))
    }

    fn has_releases(&self) -> bool {
        self.minor >= 1
    }

    fn releases(&self, purl: &str) -> Result<Arc<Vec<Value>>, EbbError> {
        let prefix = format!("{purl}\t");
        let mut releases = Vec::new();
        if !key_shaped(&format!("{prefix}0")) {
            return Ok(Arc::default());
        }
        for index in self.block_for(&prefix).unwrap_or(0)..self.blocks.len() {
            let first = &self.blocks[index].first;
            if js_cmp(first, &prefix).is_gt() && !first.starts_with(&prefix) {
                break;
            }
            for entry in self.read_block(index)? {
                let Some(history) = entry.history.filter(|_| entry.key.starts_with(&prefix)) else {
                    continue;
                };
                if !is_dependency_history(&history) {
                    return Err(reject("release history"));
                }
                if let Value::Array(history) = history {
                    releases.extend(history);
                }
            }
        }
        Ok(Arc::new(releases))
    }
}
