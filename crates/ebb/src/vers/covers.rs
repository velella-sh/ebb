//! Ported from `src/vers/covers.ts`.

use super::{Comparator, VersRange};
use crate::errors::EbbError;

/// Whether a VERS range covers an open interval immediately after the boundary.
pub fn covers_after(
    range: &VersRange,
    compare: impl Fn(&str, &str) -> Result<i32, EbbError>,
    boundary: Option<&str>,
) -> Result<bool, EbbError> {
    let mut covered = None;
    for constraint in &range.constraints {
        if matches!(
            constraint.comparator,
            Comparator::Equal | Comparator::NotEqual
        ) {
            continue;
        }
        let lower = constraint.comparator.is_lower();
        covered.get_or_insert(!lower);
        match boundary {
            Some(boundary) if compare(&constraint.version, boundary)? <= 0 => covered = Some(lower),
            _ => break,
        }
    }
    Ok(covered.unwrap_or_else(|| {
        range
            .constraints
            .iter()
            .all(|constraint| constraint.comparator == Comparator::NotEqual)
    }))
}
