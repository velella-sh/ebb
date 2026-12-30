//! Stub for `src/data/load.ts`.

use crate::errors::EbbError;
use serde_json::Value;

/// TS: `setNodeLoaderProvider(provider: (() => DataLoader) | undefined): void`
pub fn set_node_loader_provider(_provider: Option<&Value>) -> Result<(), EbbError> {
    todo!()
}

/// TS: `setDataLoader(loader: DataLoader): void`
pub fn set_data_loader(_loader: &Value) -> Result<(), EbbError> {
    todo!()
}

/// TS: `getDataLoader(): DataLoader`
pub fn get_data_loader() -> Result<Value, EbbError> {
    todo!()
}

/// TS: `getDataLoaderVersion(): number`
pub fn get_data_loader_version() -> Result<f64, EbbError> {
    todo!()
}

/// TS: `purlToEcosystems(purlOrName: string): readonly string[]`
pub fn purl_to_ecosystems(_purl_or_name: &str) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `ruleEcosystems(identity: string, alias?: string): readonly string[]`
pub fn rule_ecosystems(_identity: &str, _alias: Option<&str>) -> Result<Vec<String>, EbbError> {
    todo!()
}

/// TS: `isEcosystemLoaded(ecosystem: string): boolean`
pub fn is_ecosystem_loaded(_ecosystem: &str) -> Result<bool, EbbError> {
    todo!()
}

/// TS: `clearLoadedEcosystems(): void`
pub fn clear_loaded_ecosystems() -> Result<(), EbbError> {
    todo!()
}

/// TS: `loadEcosystem(ecosystem: string): Promise<readonly RegistryV2Rule[]>`
pub fn load_ecosystem(
    _ecosystem: &str,
) -> Result<Vec<crate::types::registry::RegistryRule>, EbbError> {
    todo!()
}

/// TS: `loadEcosystemSync(ecosystem: string): readonly RegistryV2Rule[]`
pub fn load_ecosystem_sync(
    _ecosystem: &str,
) -> Result<Vec<crate::types::registry::RegistryRule>, EbbError> {
    todo!()
}

/// TS: `loadSupportContextData(ecosystem: string): SupportContextData | undefined`
pub fn load_support_context_data(_ecosystem: &str) -> Result<Option<Value>, EbbError> {
    todo!()
}

/// TS: `preload(ecosystems?: readonly string[]): Promise<void>`
pub fn preload(_ecosystems: Option<&[String]>) -> Result<(), EbbError> {
    todo!()
}
