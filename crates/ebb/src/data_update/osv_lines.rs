//! Ported from `src/data-update/osv-lines.ts`. An importer rewrites that file, so `build.rs` embeds it.

use std::sync::LazyLock;

use serde::Deserialize;

use crate::data::bundled_data::bundled_text;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OsvLine {
    pub rule_id: String,
    pub vers: String,
    pub deadline: String,
    pub observed_at: String,
    pub ids: Vec<String>,
}

pub fn osv_lines() -> &'static [OsvLine] {
    static LINES: LazyLock<Vec<OsvLine>> = LazyLock::new(|| {
        let text = bundled_text("osv-lines").expect("build.rs embeds it");
        serde_json::from_str(&text).expect("build.rs wrote the lines as JSON")
    });
    &LINES
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_generated_file_parses() {
        assert!(!super::osv_lines().is_empty());
    }
}
