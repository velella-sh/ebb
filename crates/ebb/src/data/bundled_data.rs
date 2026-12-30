//! Ported from `src/data/bundled-data.ts`: the data shipped with this release, embedded gzipped by `build.rs`.

use std::io::Read;

include!(concat!(env!("OUT_DIR"), "/embedded.rs"));

/// The text of a bundled file, such as `registry/npm.json`.
pub fn bundled_text(path: &str) -> Option<String> {
    let mut text = String::new();
    flate2::read::GzDecoder::new(compressed(path)?)
        .read_to_string(&mut text)
        .expect("build.rs wrote this stream");
    Some(text)
}
