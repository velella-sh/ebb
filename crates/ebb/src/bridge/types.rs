//! Ported from `src/bridge/types.ts`.

use serde_json::{Map, Value};

/// A package or OS component extracted from a scanner report.
#[derive(Clone, Debug, PartialEq)]
pub struct BridgePackageItem {
    pub id: String,
    pub name: String,
    pub version: String,
    pub purl: Option<String>,
    pub target: String,
}

impl BridgePackageItem {
    /// The object TypeScript serializes, in its key order.
    pub fn to_value(&self) -> Value {
        let mut out = Map::new();
        out.insert("id".to_owned(), self.id.clone().into());
        out.insert("name".to_owned(), self.name.clone().into());
        out.insert("version".to_owned(), self.version.clone().into());
        if let Some(purl) = &self.purl {
            out.insert("purl".to_owned(), purl.clone().into());
        }
        out.insert("target".to_owned(), self.target.clone().into());
        out.into()
    }
}

/// Normalized input parsed from a scanner report.
#[derive(Clone, Debug, PartialEq)]
pub struct ScannerBridgeInput {
    /// `trivy` or `grype`.
    pub scanner: &'static str,
    pub scanner_version: String,
    pub target: String,
    pub items: Vec<BridgePackageItem>,
    pub warnings: Vec<String>,
    pub raw_report: Value,
}

impl ScannerBridgeInput {
    pub fn to_value(&self) -> Value {
        let items: Vec<Value> = self.items.iter().map(BridgePackageItem::to_value).collect();
        serde_json::json!({
            "scanner": self.scanner,
            "scannerVersion": self.scanner_version,
            "target": self.target,
            "items": items,
            "warnings": self.warnings,
            "rawReport": self.raw_report,
        })
    }
}
