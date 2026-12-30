//! The verdict index `build.rs` writes must say what the validated registry says, rule by rule.

use velella_ebb::data::bundled_data::bundled_text;
use velella_ebb::data::load::{BUNDLED_ECOSYSTEMS, load_ecosystem};
use velella_ebb::data::verdict_data::{index_of, verdict_registry};

#[test]
fn every_bundled_rule_is_where_the_index_says() {
    for ecosystem in BUNDLED_ECOSYSTEMS {
        let full = load_ecosystem(ecosystem).unwrap();
        let index = verdict_registry(ecosystem).unwrap().unwrap();
        let text = bundled_text(&format!("registry/{ecosystem}.json")).unwrap();
        // WebAssembly builds the index at run time; it has to be the one `build.rs` writes.
        let read = index_of(&text).unwrap();
        assert_eq!(format!("{read:?}"), format!("{index:?}"), "{ecosystem}");
        assert_eq!(index.unmaintained, full.unmaintained, "{ecosystem}");
        assert_eq!(index.runtime_support, full.runtime_support, "{ecosystem}");
        assert_eq!(index.rules.len(), full.rules.len(), "{ecosystem}");
        for (at, (row, rule)) in index.rules.iter().zip(&full.rules).enumerate() {
            let (start, length) = row.span;
            let raw: serde_json::Value =
                serde_json::from_str(&text[start..start + length]).unwrap();
            // As text: the output keeps the key order of the file.
            assert_eq!(
                raw.to_string(),
                full.document["rules"][at].to_string(),
                "{}",
                rule.id
            );
            assert_eq!(
                (&row.purl, &row.ecosystem, &row.vers),
                (&rule.purl, &rule.ecosystem, &rule.vers)
            );
            assert_eq!(row.usage_scope, rule.usage_scope, "{}", rule.id);
            assert_eq!(
                row.x_usage.as_ref(),
                rule.extensions.get("x-usage"),
                "{}",
                rule.id
            );
            assert_eq!(row.usage, rule.usage, "{}", rule.id);
            assert_eq!(
                row.runtime_support,
                full.document["rules"][at].get("runtimeSupport").cloned(),
                "{}",
                rule.id
            );
        }
    }
}
