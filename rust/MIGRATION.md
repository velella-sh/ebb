# Moving from the TypeScript package to the Rust build

What happens to every export of `@velella/ebb` 0.3 when the Rust build takes over (package E13). Until then the
TypeScript package stays on npm `latest` and nothing here applies.

## Browsers and Workers

`check`, `checkAll` and `rulesFor` run as WebAssembly, built from `crates/ebb-wasm` by `sh crates/ebb-wasm/build.sh`.
`js/worker.js` is the Workers entry and `js/browser.js` the page entry; both call them as before. The data is the one
bundled with the build: there are no data loaders, so `preload` is not needed. `lineStates` and `context` still work.

Everything else is either a `velella-ebb` Rust path, an `ebb` command, or removed. Rust paths are relative to
`velella_ebb::`; their signatures take and return Rust types, not the TypeScript shapes.

## Types

The TypeScript types leave with the functions. The WebAssembly build declares `CheckStatus`, `CheckOptions`,
`CheckMatch`, `CheckResult`, `CheckAllError`, `CheckAllResult` and `Rule`, with fewer named fields than before. All
other types are removed; Rust users have the types in `velella_ebb::types`.

## `./package.json` and `./registry/*`

`./package.json` stays. The `./registry/*` JSON files are removed from the npm package: read them from the
[repository](https://github.com/velella-sh/ebb/tree/main/registry) or the static API.

## `./data/ecosystems/*`

The per-ecosystem modules are removed.

## `@velella/ebb` (the root)

| Export | Replacement |
| --- | --- |
| `asOf` | `--as-of`; Rust `as_of::as_of` |
| `check` | `check` from the WebAssembly build; Rust `check_core::check` |
| `checkAll` | `checkAll` from the WebAssembly build; Rust `check_all_core::check_all` |
| `checkRange` | Rust `check_core::check_range` |
| `classifyPackageMaintenance` | Rust `package_maintenance::classify_package_maintenance` |
| `createEbb` | Rust `create::create_ebb` |
| `decisionDiff` | `ebb decision-diff`; Rust `decision_diff::decision_diff` |
| `findFirstCleanVersion` | Rust `first_clean_version::find_first_clean_version` |
| `oldLineIntroducers` | Rust `chokepoints::old_line_introducers` |
| `openDependencyGraph` | Rust `dependency_graph::open_dependency_graph` |
| `openLineIndex` | Rust `line_index::open_line_index` |
| `preload` | Rust `data::load::preload` |
| `recent` | `ebb recent`; Rust `recent::recent` |
| `replacementFor` | `check().matches[].replacement` (as the registry writes it, not normalised) |
| `replacementsFor` | `check().matches[].replacements` |
| `resolveTreeAtDate` | Rust `dependency_tree::resolve_tree_at_date` |
| `rulesFor` | `rulesFor` from the WebAssembly build; Rust `rules_for_core::rules_for` |
| `sourcesOf` | `ebb sources`; Rust `sources_of::sources_of` |
| `stale` | `ebb stale`; Rust `stale::stale` |
| `supportedVersions` | `ebb versions`; Rust `pick_version::supported_versions` |
| `timeline` | `ebb timeline`; Rust `timeline::timeline` |
| `toICal` | Rust `export::ical::to_ical` |
| `upcoming` | `ebb upcoming`; Rust `upcoming::upcoming` |

## `./browser`

Exports named in a section above have the same answer.

| Export | Replacement |
| --- | --- |
| `BUNDLED_ECOSYSTEMS` | Rust `data::ecosystem_names::BUNDLED_ECOSYSTEMS` |
| `DEFAULT_STATIC_API_BASE_URL` | Rust `export::ical::DEFAULT_STATIC_API_BASE_URL` |
| `createBundledLoader` | Rust `data::bundled_loader::create_bundled_loader` |
| `createFetchLoader` | Rust `data::loader::create_fetch_loader` |
| `createJsonLoader` | Rust `data::loader::create_json_loader` |
| `fetchComponent` | removed: read the static API files with `fetch` |
| `fetchRule` | removed: read the static API files with `fetch` |
| `getDataLoader` | Rust `data::load::get_data_loader` |
| `getDataLoaderVersion` | Rust `data::load::get_data_loader_version` |
| `isEcosystemLoaded` | Rust `data::load::is_ecosystem_loaded` |
| `loadEcosystem` | Rust `data::load::load_ecosystem` |
| `purlToApiPath` | Rust `export::ical::purl_to_api_path` |
| `setDataLoader` | Rust `data::load::set_data_loader` |

## `./edge`

The same exports as `./browser`.

## `./create`

Exports named in a section above have the same answer.

## `./diff`

| Export | Replacement |
| --- | --- |
| `DATA_DIFF_SCHEMA_VERSION` | Rust `diff::DATA_DIFF_SCHEMA_VERSION` |
| `DiffError` | removed |
| `diff` | `ebb diff`; Rust `diff::diff` |
| `diffRules` | Rust `diff::diff_rules` |
| `formatDiffMarkdown` | Rust `diff::format_diff_markdown` |
| `formatDiffText` | Rust `diff::format_diff_text` |

## `./mcp`

| Export | Replacement |
| --- | --- |
| `McpServer` | `ebb mcp`; Rust `mcp::server::McpServer` |
| `checkAllTool` | removed: call it through `ebb mcp` |
| `checkInstallTool` | removed: call it through `ebb mcp` |
| `checkTool` | removed: call it through `ebb mcp` |
| `diffTool` | removed: call it through `ebb mcp` |
| `extractPurlAndVersion` | Rust `cli::input::extract_purl_and_version` |
| `formatCheckAllResult` | Rust `mcp::format::format_check_all_result` |
| `formatCheckResult` | Rust `mcp::format::format_check_result` |
| `listenStdio` | `ebb mcp`; Rust `mcp::transport::listen_stdio` |
| `loadUpcomingEvents` | Rust `mcp::resources::upcoming::load_upcoming_events` |
| `normalizeBatchItems` | Rust `mcp::tools::check_all::normalize_batch_items` |
| `parseInstallCommand` | Rust `mcp::tools::check_install::parse_install_command` |
| `pickVersionTool` | removed: call it through `ebb mcp` |
| `replacementForTool` | removed: call it through `ebb mcp` |
| `sourcesTool` | removed: call it through `ebb mcp` |
| `upcomingResource` | removed: call it through `ebb mcp` |
| `upcomingTool` | removed: call it through `ebb mcp` |

## `./api`

Exports named in a section above have the same answer.

| Export | Replacement |
| --- | --- |
| `fetchMeta` | removed: read the static API files with `fetch` |
| `fetchSingleRule` | removed: read the static API files with `fetch` |
| `fetchUpcoming` | removed: read the static API files with `fetch` |

## `./purl`

| Export | Replacement |
| --- | --- |
| `PurlError` | the `code` of the thrown error, `invalid-purl` |
| `SUPPORTED_SCHEMES` | Rust `vers::schemes::SUPPORTED_SCHEMES` |
| `SUPPORT_CONTEXT_QUALIFIER_KEYS` | Rust `purl::SUPPORT_CONTEXT_QUALIFIER_KEYS` |
| `VersError` | the `code` of the thrown error, `invalid-version` |
| `createCanonicalAliases` | removed |
| `formatPurl` | Rust `purl::format_purl` |
| `formatVers` | Rust `vers::format_vers` |
| `hasVersionScheme` | Rust `vers::has_version_scheme` |
| `intdotScheme` | removed |
| `normalizePurl` | Rust `purl::normalize_purl` |
| `normalizeVers` | Rust `vers::normalize_vers` |
| `parsePurl` | Rust `purl::parse_purl` |
| `parseVers` | Rust `vers::parse_vers` |
| `parseVersLenient` | Rust `vers::parse_vers_lenient` |
| `pep440Matches` | Rust `vers::pep440::pep440_matches` |
| `pep440Scheme` | removed |
| `purlIdentity` | Rust `purl::purl_identity` |
| `registerVersionScheme` | Rust `vers::register_version_scheme` |
| `ruleCovers` | Rust `rule_match::rule_covers` |
| `ruleCoversRange` | Rust `rule_match::rule_covers_range` |
| `supportContextQualifiers` | Rust `purl::support_context_qualifiers` |
| `validateVersVersions` | Rust `vers::validate_vers_versions` |
| `versContains` | Rust `vers::vers_contains` |
| `versionScheme` | Rust `vers::version_scheme` |

## `./data`

Exports named in a section above have the same answer.

| Export | Replacement |
| --- | --- |
| `ACTIVE_FILE` | Rust `data_source::ACTIVE_FILE` |
| `BUNDLE_FILE` | Rust `data_source::BUNDLE_FILE` |
| `CacheLockError` | removed |
| `DATA_BUNDLE_SCHEMA_VERSION` | Rust `data_bundle::DATA_BUNDLE_SCHEMA_VERSION` |
| `DATA_BUNDLE_V2_SCHEMA_VERSION` | Rust `data_bundle::DATA_BUNDLE_V2_SCHEMA_VERSION` |
| `DATA_DELTA_SCHEMA_VERSION` | Rust `data_update::delta::DATA_DELTA_SCHEMA_VERSION` |
| `DATA_SIGNER` | removed |
| `DATA_STATUS_SCHEMA_VERSION` | Rust `data_status::DATA_STATUS_SCHEMA_VERSION` |
| `DATA_UPDATE_SCHEMA_VERSION` | Rust `data_update::types::DATA_UPDATE_SCHEMA_VERSION` |
| `DEFAULT_RELEASES_URL` | Rust `data_update::download::DEFAULT_RELEASES_URL` |
| `DataBundleError` | removed |
| `DataDeltaError` | removed |
| `DataPinError` | Rust `data_source::DataPinError` |
| `DataSignatureError` | Rust `data_signature::DataSignatureError` |
| `DataUpdateError` | removed |
| `LEGACY_BUNDLE_BEFORE` | Rust `data_bundle::LEGACY_BUNDLE_BEFORE` |
| `MAXIMUM_DELTA_BYTES` | Rust `data_update::download::MAXIMUM_DELTA_BYTES` |
| `MAX_DELTA_MEMORY_BYTES` | Rust `data_update::delta::MAX_DELTA_MEMORY_BYTES` |
| `MAX_DELTA_OPERATIONS` | Rust `data_update::delta::MAX_DELTA_OPERATIONS` |
| `MAX_DELTA_OUTPUT_BYTES` | Rust `data_update::delta::MAX_DELTA_OUTPUT_BYTES` |
| `PREVIOUS_FILE` | Rust `data_update::cache::PREVIOUS_FILE` |
| `REGISTRY_DIGEST_WIDTH` | removed |
| `RELEASES_ETAG_FILE` | Rust `data_update::cache::RELEASES_ETAG_FILE` |
| `REQUIRED_BUNDLE_PATHS` | removed |
| `ReleaseLogError` | removed |
| `SIGNATURE_FILE` | Rust `data_source::SIGNATURE_FILE` |
| `STALE_AFTER_DAYS` | Rust `data_status::STALE_AFTER_DAYS` |
| `SUPPORTED_BUNDLE_SCHEMA_VERSIONS` | Rust `data_bundle::SUPPORTED_BUNDLE_SCHEMA_VERSIONS` |
| `TrustedRoot` | removed |
| `buildDataBundle` | Rust `data_bundle::build_data_bundle` |
| `bundleVersion` | Rust `data_bundle::bundle_version` |
| `cacheLockPath` | Rust `cache_lock::cache_lock_path` |
| `cachedBundleDirectory` | Rust `data_source::cached_bundle_directory` |
| `canonicalJson` | Rust `data_bundle::canonical_json` |
| `checkDeltaTargetSignature` | Rust `data_update::delta::check_delta_target_signature` |
| `checkRollbackGuard` | Rust `data_bundle::check_rollback_guard` |
| `compareBundleVersions` | Rust `data_bundle::compare_bundle_versions` |
| `compressBundle` | Rust `data_bundle::compress_bundle` |
| `computeContentDigest` | Rust `data_bundle::compute_content_digest` |
| `configureActiveData` | Rust `data_source::configure_active_data` |
| `createDataDelta` | Rust `data_update::delta::create_data_delta` |
| `dataBundleIntegrityProblems` | Rust `data_bundle::data_bundle_integrity_problems` |
| `dataBundleShapeProblems` | Rust `data_bundle::data_bundle_shape_problems` |
| `dataInfoFrom` | Rust `data_status::data_info_from` |
| `dataStatus` | `ebb data-status`; Rust `data_status::data_status` |
| `dataStatusFrom` | Rust `data_status::data_status_from` |
| `decompressBundle` | Rust `data_bundle::decompress_bundle` |
| `defaultCacheDirectory` | Rust `cache_paths::default_cache_directory` |
| `deltaBaseMatches` | Rust `data_update::delta::delta_base_matches` |
| `getActiveData` | removed |
| `getActiveDataSync` | Rust `data_source::get_active_data_sync` |
| `getDataStatus` | removed |
| `getTrustedRoot` | Rust `data_signature::get_trusted_root` |
| `hasLoadedBundledRule` | removed |
| `isLegacyBundle` | Rust `data_bundle::is_legacy_bundle` |
| `latestDataRelease` | Rust `data_update::download::latest_data_release` |
| `loadBundle` | Rust `verify::load_bundle` |
| `loadDataFile` | Rust `data_source::load_data_file` |
| `loadDataFileSync` | removed |
| `normalizeLegacyBundle` | Rust `data_bundle::normalize_legacy_bundle` |
| `parseDataDelta` | Rust `data_update::delta::parse_data_delta` |
| `readPackedRoutes` | removed |
| `reconstructDataDelta` | Rust `data_update::delta::reconstruct_data_delta` |
| `refreshTrustedRoot` | Rust `data_signature::refresh_trusted_root` |
| `resetTrustedRoot` | Rust `data_signature::reset_trusted_root` |
| `resolveActiveData` | removed |
| `resolveActiveDataSync` | Rust `data_source::resolve_active_data_sync` |
| `reviewedThrough` | Rust `data_source::reviewed_through` |
| `rollback` | Rust `data_update::apply::rollback` |
| `routeIdsDigest` | Rust `site_routes::route_ids_digest` |
| `serializeDataBundle` | Rust `data_bundle::serialize_data_bundle` |
| `serializeDataDelta` | Rust `data_update::delta::serialize_data_delta` |
| `sha256Hex` | Rust `data_bundle::sha256_hex` |
| `update` | `ebb update`; Rust `data_update::update` |
| `updateData` | removed |
| `validateDataDeltaManifest` | Rust `data_update::delta::validate_data_delta_manifest` |
| `verify` | `ebb verify`; Rust `verify::verify` |
| `verifyArtifactSignature` | Rust `data_signature::verify_artifact_signature` |
| `verifyDataArtifact` | Rust `data_source::verify_data_artifact` |
| `verifyDataBundle` | Rust `data_source::verify_data_bundle` |
| `writeAtomically` | Rust `data_update::cache::write_atomically` |

## `./data/load`

Exports named in a section above have the same answer.

| Export | Replacement |
| --- | --- |
| `clearLoadedEcosystems` | Rust `data::load::clear_loaded_ecosystems` |
| `loadEcosystemSync` | removed |
| `loadSupportContextData` | Rust `data::load::load_support_context_data` |
| `purlToEcosystems` | Rust `data::load::purl_to_ecosystems` |
| `ruleEcosystems` | Rust `data::load::rule_ecosystems` |
| `setNodeLoaderProvider` | removed |

## `./data/ecosystems`

Exports named in a section above have the same answer.

## `./forecast`

Exports named in a section above have the same answer.

| Export | Replacement |
| --- | --- |
| `COUNTDOWN_BAR_WIDTH` | Rust `countdown::COUNTDOWN_BAR_WIDTH` |
| `COUNTDOWN_MAX_TICKS` | Rust `countdown::COUNTDOWN_MAX_TICKS` |
| `COUNTDOWN_TICK_MS` | Rust `countdown::COUNTDOWN_TICK_MS` |
| `COUNTDOWN_WINDOW_DAYS` | Rust `countdown::COUNTDOWN_WINDOW_DAYS` |
| `COUNTDOWN_WINDOW_MONTHS` | Rust `countdown::COUNTDOWN_WINDOW_MONTHS` |
| `DEFAULT_COUNTDOWN_LIMIT` | Rust `countdown::DEFAULT_COUNTDOWN_LIMIT` |
| `DEFAULT_FORECAST_MONTHS` | Rust `forecast::DEFAULT_FORECAST_MONTHS` |
| `MAX_FORECAST_MONTHS` | Rust `forecast::MAX_FORECAST_MONTHS` |
| `addDays` | Rust `upcoming::add_days` |
| `addMonths` | Rust `upcoming::add_months` |
| `applyAsOf` | Rust `as_of::apply_as_of` |
| `applyMinSupport` | Rust `min_support::apply_min_support` |
| `buildCountdownRows` | Rust `countdown::build_countdown_rows` |
| `buildCountdownRowsFromUpcoming` | Rust `countdown::build_countdown_rows_from_upcoming` |
| `buildForecast` | `ebb forecast`; Rust `forecast::build_forecast` |
| `countdownColor` | Rust `countdown::countdown_color` |
| `formatCountdown` | Rust `countdown::format_countdown` |
| `isDatedEnd` | Rust `predict::is_dated_end` |
| `parseMinSupportDays` | Rust `min_support::parse_min_support_days` |
| `predictEol` | Rust `predict::predict_eol` |
| `predictionForVersion` | Rust `predict::prediction_for_version` |
| `predictions` | Rust `predict::predictions` |
| `renderCountdown` | Rust `countdown::render_countdown` |
| `renderCountdownJson` | Rust `countdown::render_countdown_json` |
| `renderForecastText` | Rust `forecast::render_forecast_text` |
| `runCountdown` | Rust `countdown::run_countdown` |

## `./registry`

| Export | Replacement |
| --- | --- |
| `DEFAULT_MAX_REVIEW_AGE_DAYS` | Rust `types::registry::DEFAULT_MAX_REVIEW_AGE_DAYS` |
| `REGISTRY_V2_SCHEMA_VERSION` | Rust `types::registry::REGISTRY_V2_SCHEMA_VERSION` |
| `RegistryValidationError` | removed |
| `SCHEMES_BY_PURL_TYPE` | removed |
| `bundledRules` | Rust `bundled_rules::bundled_rules` |
| `clearRegistryCache` | Rust `registry::clear_registry_cache` |
| `deadlineForVersion` | Rust `registry::deadline_for_version` |
| `decodeRegistry` | Rust `packed::compact_registry::decode_registry` |
| `decodeRegistryRule` | Rust `packed::compact_registry::decode_registry_rule` |
| `defaultRuleFiles` | Rust `rule_lint::default_rule_files` |
| `isBrowserSymbolRule` | Rust `registry::is_browser_symbol_rule` |
| `isCalendarSequence` | Rust `registry::is_calendar_sequence` |
| `isComponentRule` | Rust `registry::is_component_rule` |
| `isIsoDate` | Rust `registry::is_iso_date` |
| `isMigrationGuidance` | Rust `rule_guards::is_migration_guidance` |
| `isRegistryFile` | Rust `rule_lint::is_registry_file` |
| `isSourceUsageRule` | Rust `registry::is_source_usage_rule` |
| `isUsageMatcher` | Rust `rule_guards::is_usage_matcher` |
| `legacyRule` | Rust `registry::legacy_rule` |
| `lifecycleEventPrecedence` | removed |
| `lifecycleEvents` | removed |
| `lintRuleFiles` | Rust `rule_lint::lint_rule_files` |
| `loadRegistryRules` | Rust `registry::load_registry_rules` |
| `provenanceMethods` | removed |
| `registryV2Issues` | Rust `registry::registry_v2_issues` |
| `renderRuleLintText` | Rust `rule_lint::render_rule_lint_text` |
| `staleRules` | Rust `registry::stale_rules` |
| `validateRegistry` | Rust `rule_guards::validate_registry` |
| `validateRegistryV2` | Rust `registry::validate_registry_v2` |
| `withoutSymbolRules` | Rust `registry::without_symbol_rules` |

## `./sbom`

| Export | Replacement |
| --- | --- |
| `CLE_SCHEMA` | Rust `export::cle::CLE_SCHEMA` |
| `LifecycleDocumentError` | removed |
| `checkSbom` | `ebb sbom`; Rust `sbom::check::check_sbom` |
| `detectSbom` | Rust `sbom::detect::detect_sbom` |
| `enrichSbom` | `ebb sbom`; Rust `sbom::index::enrich_sbom` |
| `exportActiveCle` | Rust `export::cle::export_active_cle` |
| `exportCle` | Rust `export::cle::export_cle` |
| `readCle` | Rust `cle::index::read_cle` |
| `readOpenEox` | Rust `openeox::index::read_open_eox` |
| `readSbom` | Rust `sbom::read::read_sbom` |

## `./compat`

| Export | Replacement |
| --- | --- |
| `baseImageOf` | Rust `image_variants::base_image_of` |
| `bundledCompatibilityTables` | Rust `compat::bundled_compatibility_tables` |
| `codename` | Rust `image_variants::codename` |
| `codenamesOf` | Rust `image_variants::codenames_of` |
| `createCompatibilityReader` | Rust `compat::create_compatibility_reader` |
| `daysBetween` | Rust `release_metadata::days_between` |
| `documentedSupport` | Rust `compat::documented_support` |
| `firstSupporting` | Rust `compat::first_supporting` |
| `nextCodename` | Rust `image_variants::next_codename` |
| `releaseMetadata` | Rust `release_metadata::release_metadata` |
| `replayEvidence` | Rust `compat::replay_evidence` |
| `requirementsOf` | Rust `compat::requirements_of` |
| `resolveBundledEvidence` | Rust `compat::resolve_bundled_evidence` |
| `resolveEvidence` | Rust `compat::resolve_evidence` |
| `supports` | Rust `compat::supports` |

## `./lookup`

| Export | Replacement |
| --- | --- |
| `LOOKUP_SCHEMA_VERSION` | Rust `lookup::LOOKUP_SCHEMA_VERSION` |
| `LookupError` | removed |
| `lookupProduct` | Rust `lookup::lookup_product` |
| `renderLookupText` | Rust `lookup::render_lookup_text` |

## `./domain`

| Export | Replacement |
| --- | --- |
| `consequenceEventValues` | removed |
| `consequenceOperationValues` | removed |
| `consequencePrecisionValues` | removed |
| `consequenceProjectionValues` | removed |
| `consequenceScopeValues` | removed |
| `consequenceStatusValues` | removed |
| `severityValues` | removed |
| `sourceLanguageValues` | removed |
| `symbolShapeValues` | removed |

## `./errors`

| Export | Replacement |
| --- | --- |
| `EBB_ERROR_CODES` | removed |
| `EbbError` | an `Error` with a `code`; Rust `errors::EbbError` |
| `RulesForError` | an `Error` with a `code` |
| `docsLink` | Rust `errors::docs_link` |
| `errorDetails` | Rust `errors::error_details` |
| `errorText` | Rust `errors::error_text` |
| `isCheckAllError` | Rust `check_all_core::is_check_all_error` |
