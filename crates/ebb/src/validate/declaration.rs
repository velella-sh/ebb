//! Stub for `src/validate/declaration.ts`.
//!
//! Types to port: Declaration, DeclarationError (an error: use EbbError or a local type).
//!
//! Data to port: declarationSchemaId, milestoneNames.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `declarationIssue(requirement: string, pointer: string, message: string): Issue`
pub fn declaration_issue(
    _requirement: &str,
    _pointer: &str,
    _message: &str,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `https(value: string)`
pub fn https(_value: &str) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `declarationStructure(input: unknown, validate: SchemaValidator): Issue[]`
pub fn declaration_structure(_input: &Value, _validate: &Value) -> Result<Vec<Value>, EbbError> {
    todo!()
}

/// TS: `manifestComponent(format: "npm" | "pypi", name: unknown): string`
pub fn manifest_component(_format: &str, _name: &Value) -> Result<String, EbbError> {
    todo!()
}

/// TS: `declarationReference(value: string): string`
pub fn declaration_reference(_value: &str) -> Result<String, EbbError> {
    todo!()
}

/// TS: `expandDeclaration(component: string, value: unknown, pointer: string): unknown`
pub fn expand_declaration(
    _component: &str,
    _value: &Value,
    _pointer: &str,
) -> Result<Value, EbbError> {
    todo!()
}
