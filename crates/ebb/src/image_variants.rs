//! Stub for `src/image-variants.ts`.
//!
//! Types to port: CodenameFamily, BaseOsFamily, CodenameRow, CodenameSuccessor, NextCodenameResult, BaseOs, ImageVariantRow, DigestEvidence, ImageVariantTable, ImageVariantSnapshot, BaseImageResult.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `baseImageOf(purl: string, tag: string): BaseImageResult`
pub fn base_image_of(_purl: &str, _tag: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `codename(family: CodenameFamily, name: string): CodenameRow | undefined`
pub fn codename(_family: &Value, _name: &str) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `codenamesOf(family: CodenameFamily): readonly CodenameRow[]`
pub fn codenames_of(_family: &Value) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `nextCodename(family: CodenameFamily, name: string): NextCodenameResult`
pub fn next_codename(_family: &Value, _name: &str) -> Result<Value, EbbError> {
    todo!()
}
