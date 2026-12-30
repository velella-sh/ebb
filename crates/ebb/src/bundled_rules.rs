//! Ported from `src/bundled-rules.ts`.

use crate::data_source::load_data_file;
use crate::errors::EbbError;
use crate::registry::validate_registry_v2;
use crate::types::registry::RegistryRule;

/// The lifecycle rules in use for the registries a dependency is looked up in, validated.
pub fn bundled_rules() -> Result<Vec<RegistryRule>, EbbError> {
    let mut rules = Vec::new();
    for name in ["github-actions", "nodejs", "npm", "python"] {
        let document = load_data_file(&format!("registry/{name}.json"))?;
        rules.extend(validate_registry_v2(&document)?.rules);
    }
    Ok(rules)
}
