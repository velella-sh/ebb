//! The candidate cache and scan checkpoint. Ported from `tools/importers/kit/{cache,checkpoint}.ts`.

use super::{Context, FetchOptions, noon};
use crate::recording::sha256;
use crate::{Error, Result, output};
use chrono::{DateTime, SecondsFormat, Utc};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub fn read_cache<T: DeserializeOwned>(file: &Path) -> Result<Option<T>> {
    match std::fs::read_to_string(file) {
        Ok(text) => Ok(Some(serde_json::from_str(&text)?)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

pub fn write_cache(file: &Path, value: &impl Serialize) -> Result<()> {
    output::write_file(file, serde_json::to_string(value)?)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CandidateEntry {
    pub url: String,
    pub sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<String>,
    pub cursor: i64,
    pub week: i64,
    pub status: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fields: Option<Value>,
}

/// Keeps an unchanged candidate until its deterministic rotation or the maximum age.
pub fn candidate_is_current(
    entry: &CandidateEntry,
    marker: i64,
    week: i64,
    rotation_weeks: i64,
) -> bool {
    let digits = sha256(entry.url.as_bytes());
    let rotation = i64::from_str_radix(&digits[..6], 16).unwrap_or(0) % rotation_weeks;
    let rotate = entry.week < week
        && (week % rotation_weeks == rotation || week - entry.week >= rotation_weeks);
    entry.cursor >= marker && !rotate
}

#[derive(Serialize, Deserialize)]
struct Saved {
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

/// A checkpoint belongs to one scan and one candidate pin. A resumed run reads the same responses.
pub struct Checkpoint<'a> {
    inner: &'a dyn Context,
    path: PathBuf,
    now: DateTime<Utc>,
    cap: u64,
    requests: AtomicU64,
}

impl<'a> Checkpoint<'a> {
    pub fn new(inner: &'a dyn Context, directory: &Path, key: &str, cap: u64) -> Result<Self> {
        let path = directory.join(sha256(key.as_bytes()));
        std::fs::create_dir_all(&path)?;
        let date_file = path.join("started-at");
        match std::fs::File::create_new(&date_file) {
            Ok(mut file) => file.write_all(
                inner
                    .now()
                    .to_rfc3339_opts(SecondsFormat::Millis, true)
                    .as_bytes(),
            )?,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
        let started = std::fs::read_to_string(&date_file)?;
        let now = DateTime::parse_from_rfc3339(&started)
            .map(|at| at.to_utc())
            .or_else(|_| noon(&started))?;
        Ok(Self {
            inner,
            path,
            now,
            cap,
            requests: AtomicU64::new(0),
        })
    }
}

fn unpack(bytes: Vec<u8>) -> Result<Saved> {
    if bytes.first() != Some(&0x1f) {
        return Ok(serde_json::from_slice(&bytes)?);
    }
    let mut text = String::new();
    GzDecoder::new(bytes.as_slice()).read_to_string(&mut text)?;
    Ok(serde_json::from_str(&text)?)
}

impl Context for Checkpoint<'_> {
    fn now(&self) -> DateTime<Utc> {
        self.now
    }

    fn fetch_text(&self, url: &str, options: &FetchOptions) -> Result<String> {
        let file = self
            .path
            .join(sha256(serde_json::to_string(&(url, options))?.as_bytes()));
        if !options.refresh {
            match std::fs::read(&file) {
                Ok(bytes) => {
                    let saved = unpack(bytes)?;
                    return match saved.error {
                        Some(error) => Err(Error(error)),
                        None => Ok(saved.body.unwrap_or_default()),
                    };
                }
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        if self.requests.fetch_add(1, Ordering::Relaxed) >= self.cap {
            return Err(Error(format!(
                "Registry scan paused: request cap ({}) reached.",
                self.cap
            )));
        }
        let saved = match self.inner.fetch_text(url, options) {
            Ok(body) => Saved {
                body: Some(body),
                error: None,
            },
            // Only a missing document is an answer; anything else pauses the scan.
            Err(error) if error.0.contains("HTTP 404") || error.0.contains("HTTP 410") => Saved {
                body: None,
                error: Some(error.0),
            },
            Err(error) => return Err(Error(format!("Registry scan paused: {error}"))),
        };
        let text = serde_json::to_string(&saved)?;
        if text.len() >= 4096 {
            let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
            encoder.write_all(text.as_bytes())?;
            output::write_file(&file, encoder.finish()?)?;
        } else {
            output::write_file(&file, text)?;
        }
        match saved.error {
            Some(error) => Err(Error(error)),
            None => Ok(saved.body.unwrap_or_default()),
        }
    }
}
