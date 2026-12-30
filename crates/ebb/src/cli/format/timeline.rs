//! Stub for `src/cli/format/timeline.ts`.

use crate::errors::EbbError;

/// TS: `formatTimelineView(items: readonly CheckAllItem[], results: readonly CheckAllEntry[]): string`
pub fn format_timeline_view(
    _items: &[crate::types::result::CheckAllItem],
    _results: &[crate::types::result::CheckAllEntry],
) -> Result<String, EbbError> {
    todo!()
}
