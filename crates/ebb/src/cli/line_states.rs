//! Ported from `src/cli/line-states.ts`.

use indexmap::IndexSet;

use crate::check_core::support_context_identity;
use crate::cli::read_file;
use crate::cpe::{is_cpe_input, resolve_cpe};
use crate::errors::EbbError;
use crate::line_index::open_line_index;
use crate::line_states::ReleaseLineState;

/// The line states of the given components, read from a local line index file.
pub fn read_line_states(file: &str, subjects: &[&str]) -> Result<Vec<ReleaseLineState>, EbbError> {
    let index = open_line_index(&read_file(file)?)?;
    let mut identities = IndexSet::new();
    for subject in subjects {
        let cpe = is_cpe_input(subject).then(|| resolve_cpe(subject));
        // The check reports an invalid component; it has no line state.
        if let Ok(Some(identity)) = support_context_identity(subject, cpe.as_ref()) {
            identities.insert(identity);
        }
    }
    let mut rows = Vec::new();
    for identity in identities {
        rows.extend(index.lookup(&identity)?);
    }
    Ok(rows)
}
