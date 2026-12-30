//! Stub for `src/support-context.ts`.
//!
//! Types to port: SupportContextLayer, SupportContextStatus, SupportContextEntitlement, SupportContext, NormalizedSupportContext, SupportContextSource, SupportContextScope, SupportContextClaim, SupportContextFix, SupportContextData, SupportContextSnapshot, SupportContextFixReport, SupportContextLayerReport, SupportContextReport, ResolveSupportContextInput.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `normalizeSupportContext(purlOrName: string, explicit?: SupportContext): { requested: boolean; context: NormalizedSupportContext }`
pub fn normalize_support_context(
    _purl_or_name: &str,
    _explicit: Option<&Value>,
) -> Result<Value, EbbError> {
    todo!()
}

/// TS: `resolveSupportContext(input: ResolveSupportContextInput): SupportContextReport`
pub fn resolve_support_context(_input: &Value) -> Result<Value, EbbError> {
    todo!()
}
