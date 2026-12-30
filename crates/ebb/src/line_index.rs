//! Ported from `src/line-index.ts`. Format: `docs/spec/line-index.md`.

use crate::errors::{EbbError, EbbErrorCode};
use crate::line_states::{ReleaseLineState, release_line_of};
use crate::purl::{decode_uri_component, js_cmp};
use flate2::{Decompress, FlushDecompress, Status};
use indexmap::IndexMap;
use serde_json::Value;

const MIB: usize = 1024 * 1024;
const CHUNK: usize = 16 * 1024;
const STATES: [&str; 3] = ["active", "quiet", "superseded"];

#[derive(Debug)]
struct Block {
    first: String,
    start: usize,
    end: usize,
    raw: usize,
}

/// The line states of many packages, read from one file.
#[derive(Debug)]
pub struct LineIndex {
    /// UTC observation day by package URL type. A type that is absent was not covered.
    pub observed: IndexMap<String, String>,
    file: Vec<u8>,
    /// `(url template, observation day)` by type.
    sources: IndexMap<String, (String, String)>,
    blocks: Vec<Block>,
}

fn reject(reason: &str) -> EbbError {
    EbbError::new(
        EbbErrorCode::DataUnavailable,
        format!("Invalid line index: {reason}."),
    )
}

/// Inflate one zlib stream, stopping as soon as it passes `limit` bytes.
/// shortcut: `serde_json` refuses lone surrogates and numbers out of range, which `JSON.parse` accepts.
fn inflate(bytes: &[u8], limit: usize) -> Result<(Value, usize), EbbError> {
    let broken = || reject("a part does not inflate to JSON");
    let mut decoder = Decompress::new(true);
    let mut data = Vec::new();
    let mut chunk = vec![0; CHUNK];
    // One output chunk per call, as the stream delivers them: corrupt data fails its own chunk, while a stream cut
    // short fails only after its output was checked.
    loop {
        let (read, written) = (decoder.total_in(), decoder.total_out());
        let status = decoder
            .decompress(&bytes[read as usize..], &mut chunk, FlushDecompress::None)
            .map_err(|_| broken())?;
        let size = (decoder.total_out() - written) as usize;
        data.extend_from_slice(&chunk[..size]);
        let ended = status == Status::StreamEnd;
        let stalled = size == 0 && decoder.total_in() == read;
        if data.len() > limit {
            return Err(reject("a part inflates past its length"));
        }
        if ended {
            break;
        }
        if stalled {
            return Err(broken());
        }
    }
    // DecompressionStream refuses bytes after the end of the stream.
    if decoder.total_in() != bytes.len() as u64 {
        return Err(broken());
    }
    let text = std::str::from_utf8(&data).map_err(|_| broken())?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let value = serde_json::from_str(text).map_err(|_| broken())?;
    Ok((value, data.len()))
}

fn length(value: Option<&Value>, limit: usize) -> Option<usize> {
    let number = value?.as_f64()?;
    (number.fract() == 0.0 && number > 0.0 && number <= limit as f64).then_some(number as usize)
}

/// `YYYY-MM-DD` of a day count since 1970-01-01.
fn iso_day(day: i64) -> String {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(m <= 2);
    format!("{year:04}-{m:02}-{d:02}")
}

/// Open a line index. Every length is checked before anything is inflated.
pub fn open_line_index(bytes: &[u8]) -> Result<LineIndex, EbbError> {
    if bytes.len() < 16 || bytes.len() > 64 * MIB {
        return Err(reject("wrong size"));
    }
    let word =
        |at: usize| u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
    if word(0) != 0x4542_4c49 {
        return Err(reject("not a line index"));
    }
    if bytes[4] != 1 {
        return Err(reject("unsupported major version"));
    }
    if bytes[6] != 0 || bytes[7] != 0 {
        return Err(reject("reserved bytes are set"));
    }
    let directory_length = word(8) as usize;
    if word(12) as usize != bytes.len() {
        return Err(reject("truncated or extended"));
    }
    if directory_length == 0 || directory_length > MIB.min(bytes.len() - 16) {
        return Err(reject("directory length"));
    }

    let directory = inflate(&bytes[16..16 + directory_length], 4 * MIB)?.0;
    let (Some(listed), Some(entries)) = (
        directory.get("sources").and_then(Value::as_object),
        directory.get("blocks").and_then(Value::as_array),
    ) else {
        return Err(reject("directory"));
    };
    let mut sources = IndexMap::new();
    for (kind, source) in listed {
        let text = |key: &str| source.get(key).and_then(Value::as_str).map(str::to_owned);
        let (Some(url), Some(observed)) = (text("url"), text("observed")) else {
            return Err(reject("source"));
        };
        sources.insert(kind.clone(), (url, observed));
    }
    let mut offset = 16 + directory_length;
    let mut previous = String::new();
    let mut blocks = Vec::with_capacity(entries.len());
    for entry in entries {
        let Some(entry) = entry.as_array() else {
            return Err(reject("block entry"));
        };
        let first = entry
            .first()
            .and_then(Value::as_str)
            .filter(|first| js_cmp(first, &previous).is_gt())
            .ok_or_else(|| reject("block order"))?;
        let (Some(compressed), Some(raw)) = (
            length(entry.get(1), MIB.min(bytes.len() - offset)),
            length(entry.get(2), 4 * MIB),
        ) else {
            return Err(reject("block length"));
        };
        previous = first.to_owned();
        blocks.push(Block {
            first: first.to_owned(),
            start: offset,
            end: offset + compressed,
            raw,
        });
        offset += compressed;
    }
    if offset != bytes.len() {
        return Err(reject("block lengths do not fill the file"));
    }
    Ok(LineIndex {
        observed: sources
            .iter()
            .map(|(kind, (_, observed))| (kind.clone(), observed.clone()))
            .collect(),
        file: bytes.to_vec(),
        sources,
        blocks,
    })
}

impl LineIndex {
    /// Every line state of a versionless package URL in canonical form; empty when the package is absent.
    pub fn lookup(&self, purl: &str) -> Result<Vec<ReleaseLineState>, EbbError> {
        let after = self
            .blocks
            .partition_point(|block| js_cmp(&block.first, purl).is_le());
        let Some(block) = after.checked_sub(1).map(|index| &self.blocks[index]) else {
            return Ok(Vec::new());
        };
        // shortcut: each lookup inflates its block again; cache blocks if callers look up a whole lockfile.
        let (value, size) = inflate(&self.file[block.start..block.end], block.raw)?;
        let records = value
            .as_object()
            .filter(|records| size == block.raw && records.contains_key(&block.first))
            .ok_or_else(|| reject("block content"))?;
        let Some(record) = records.get(purl) else {
            return Ok(Vec::new());
        };
        // `purl.slice(4, purl.indexOf("/"))`, where a missing slash is -1.
        let slash = purl.find('/');
        let end = slash.unwrap_or_else(|| purl.char_indices().last().map_or(0, |(at, _)| at));
        let kind = purl.get(4..end).unwrap_or_default();
        let (Some((url, observed)), Some(record)) = (self.sources.get(kind), record.as_array())
        else {
            return Err(reject("record"));
        };
        let Some(page_name) = record.first().and_then(Value::as_str) else {
            return Err(reject("record"));
        };
        let mut name = page_name.to_owned();
        if name.is_empty() {
            name = decode_uri_component(&purl[slash.map_or(0, |at| at + 1)..])
                .ok_or_else(|| reject("key encoding"))?;
        }
        let mut day = 0f64;
        let mut states = Vec::with_capacity(record.len() - 1);
        for entry in &record[1..] {
            let Some(entry) = entry.as_array() else {
                return Err(reject("line entry"));
            };
            let integer = |index: usize| {
                entry
                    .get(index)
                    .and_then(Value::as_f64)
                    .filter(|number| number.fract() == 0.0)
            };
            let state = integer(0)
                .filter(|code| (0.0..3.0).contains(code))
                .map(|code| STATES[code as usize]);
            let version = entry.get(2).and_then(Value::as_str);
            let (Some(state), Some(delta), Some(version)) = (state, integer(1), version) else {
                return Err(reject("line entry"));
            };
            let line = release_line_of(version).ok_or_else(|| reject("release version"))?;
            day += delta;
            if !(0.0..=2_932_896.0).contains(&day) {
                return Err(reject("line date"));
            }
            states.push(ReleaseLineState {
                purl: purl.to_owned(),
                line,
                state: state.to_owned(),
                date: iso_day(day as i64),
                url: url.replace("{name}", &name).replace("{version}", version),
                observed: observed.clone(),
            });
        }
        Ok(states)
    }
}
