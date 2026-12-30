//! Ported from `tools/importers/readable.ts`.

use super::{Context, Importer, Output};
use crate::Result;

struct ReadableWhenEmpty {
    importer: Box<dyn Importer>,
    rows: u64,
}

impl Importer for ReadableWhenEmpty {
    fn id(&self) -> &str {
        self.importer.id()
    }
    fn ecosystem(&self) -> &str {
        self.importer.ecosystem()
    }
    fn description(&self) -> &str {
        self.importer.description()
    }
    fn provenance_method(&self) -> &str {
        self.importer.provenance_method()
    }
    fn request_cap(&self) -> u64 {
        self.importer.request_cap()
    }
    fn import(&self, context: &dyn Context) -> Result<Output> {
        let mut output = self.importer.import(context)?;
        if let Output::Drafts(drafted) = &mut output
            && drafted.rules.is_empty()
        {
            drafted.source_rows = Some(self.rows);
        }
        Ok(output)
    }
}

/// A run that read every selected row and drafted nothing is an answer, not a broken source.
pub fn readable_when_empty(importer: Box<dyn Importer>, rows: u64) -> Box<dyn Importer> {
    Box::new(ReadableWhenEmpty { importer, rows })
}
