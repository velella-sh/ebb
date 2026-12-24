# Public surface review for 0.2.7

**Superseded in part for 0.3.1** ([velella-sh/ebb#2961](https://github.com/velella-sh/ebb/issues/2961)): the four CLI aliases, `optimizeSupport`, `upgradePaths`, the xeol output, the pre-commit hooks and the Action `fail-on` input are removed without a deprecation period. The decisions below record the 0.2.7 review.

The owner delegated the decisions for [#2413](https://github.com/velella-sh/ebb/issues/2413). Keep every entry below callable in 0.2.7. Announce four CLI aliases for removal in 0.4.0. Preserve prior notices, including the [CI migration window](../docs/ci-surface-migration.md) and [legacy import commitments](../docs/API-STABILITY.md). The baseline is main at `faaf1434`, after the announced v1 removals.

## Evidence and scope

The linked contracts enumerate individual flags, defaults, exit codes, schemas, export conditions and runtime names. Each member inherits the decision for its command or import, including wildcard matches. Cost estimates describe work per change. Low means shared dispatch or re-export, medium means separate rendering or fixture coverage, high means independent parser, protocol, distribution or compatibility tests.

A public GitHub code search for [package references outside this repository](https://github.com/search?q=%22%40velella%2Febb%22+-repo%3Avelella-sh%2Febb&type=code) found root references in [Offing](https://github.com/velella-sh/offing/tree/main/src) and [Evergreen](https://github.com/arminazimi/evergreen/tree/main/src), `/data-status` in Offing, and `/data-source` and `/data/load` in the [Go](https://github.com/velella-sh/ebb-go/blob/main/scripts/pin.mjs) and [Python](https://github.com/velella-sh/ebb-python/blob/main/tools/pin.mjs) pin scripts. Other rows rely on repository evidence. No usage counts are available. Private scripts and clients may depend on any entry.

## [CLI](cli.contract.json)

The [dispatcher](../src/cli/contract.ts), [help](../src/cli/help.ts) and [output fixtures](../tests/contracts/json-outputs.test.ts) establish the following obligations.

| Commands | Decision and maintenance evidence |
| --- | --- |
| `check`, implicit PURL, `as-of`, `check-all` | Keep. Shared verdicts serve distinct single, historical and batch inputs. High cost for file, stdin, SBOM, threshold and date handling. |
| `replacement`, `versions`, `rules`, `sources` | Keep. Medium cost for separate successor, release line, rule and provenance responses. A verdict alone cannot supply each view. |
| `replace`, `sources-of`, `status`, `freshness` | Deprecate. Low runtime cost but four duplicate contract entries and compatibility tests. Each uses the identical handler and has no separate help example. [Migration](../docs/API-STABILITY.md#cli-aliases-in-027) |
| `upcoming`, `forecast`, `recent`, `stale` | Keep. Medium cost for future events, monthly grouping, past events and overdue reviews. Preserve date boundaries and filters. |
| `data-status`, `cache info`, `cache path`, `cache clear` | Keep. Medium cost for freshness exits, cache location and mutation. Clearing data cannot be replaced by inspection. |
| `update`, `verify`, `release-log`, `diff` | Keep. High cost for signed downloads, offline verification, log history and comparisons. Each serves a separate stage. |
| `bridge trivy`, `bridge grype`, `sbom enrich` | Keep. High cost for scanner inputs and writing annotated documents. Batch verdicts do not round-trip either format. |
| `validate`, `conformance producer`, `conformance consumer` | Keep. High cost for source locations, producer checks and adapter vectors. Preserve standalone parsers and reports. |
| `mcp`, `help`, `version` | Keep. High cost for stdio, config and self-test, low for usage and version discovery. Preserve flag shortcuts. |

## [MCP](mcp.contract.json)

Keep each registration, including input and structured output schemas. The [live registration tests](../tests/contracts/mcp.test.ts) and [example calls](../tests/contracts/json-outputs.test.ts) cover these clients.

| Registration | Overlap and maintenance evidence |
| --- | --- |
| `check`, `check_all`, `check_install` | Medium for shared verdicts and batch validation, high for install-command parsing. Preserve the three argument shapes. |
| `replacement_for`, `sources_of`, `diff` | Medium. Share CLI queries but expose typed successor, evidence and comparison objects over RPC. |
| `pick_version`, `predict_eol`, `runtime_support` | High. Maintain separate recommendation, estimate and compatibility data. A current verdict cannot answer these queries. |
| `upcoming`, `ebb://upcoming` | Low shared event loading. Keep parameterized tool calls and URI-based JSON resource reads for distinct client capabilities. |

## Outputs

| Surface | Decision and evidence |
| --- | --- |
| Text, Markdown, countdown | Keep. Medium cost for terminal styling, interactive updates and report tables in [CLI renderers](../src/cli/format). |
| JSON, JSON errors, MCP text and structured content | Keep. High cost for [schema fixtures](../tests/contracts/json-outputs.test.ts). Preserve stdout, stderr and protocol boundaries. |
| iCalendar, OpenMetrics | Keep. Medium cost for calendar event identities and metric labels. Neither consumer accepts a generic JSON report. |
| CycloneDX, SPDX, GitHub annotations, conformance reports | Keep. High cost for [SBOM](../src/sbom), [validation](../src/validate) and [conformance](../src/conformance) readers and writers. Preserve downstream formats. |
| xeol-json, pre-commit hooks, Action fail-on | Retain existing 0.4.0 notices. High cost for parallel scanner shape and CI policy tests. Use check-all JSON and consumer-owned gates. |
| Signed bundle v2, compact npm data, static API v1 | Keep. High cost for signature, expansion and HTTP compatibility. See [distribution obligations](../docs/API-STABILITY.md). |

## [Package imports](subpaths.contract.json)

Keep all 231 resolved paths and their named exports. Preserve null exclusions and the ESM-only root. The [packed import test](../tests/contracts/subpaths.test.ts) checks all paths. The [0.1.0 list](../tests/exports/legacy.test.ts) retains its existing 1.0 window wherever it intersects these groups.

| Imports | Overlap and maintenance evidence |
| --- | --- |
| `.`, `./api`, `./bin`, `./browser`, `./create`, `./edge`, `./index`, `./package.json`, `./version` | High. Preserve the [root report](ebb.api.md), environment-specific builds, factory and metadata. The index alias costs little and has no separate removal notice. |
| `./data/android`, `./data/bundled-data`, `./data/bundled-loader`, `./data/ci-images`, `./data/container`, `./data/cpp`, `./data/dart`, `./data/database`, `./data/deno`, `./data/distro`, `./data/dotnet`, `./data/ecosystems`, `./data/ecosystems/android`, `./data/ecosystems/ci-images`, `./data/ecosystems/container`, `./data/ecosystems/cpp`, `./data/ecosystems/dart`, `./data/ecosystems/database`, `./data/ecosystems/deno`, `./data/ecosystems/distro`, `./data/ecosystems/dotnet`, `./data/ecosystems/elixir`, `./data/ecosystems/github-actions`, `./data/ecosystems/go`, `./data/ecosystems/helm-charts`, `./data/ecosystems/index`, `./data/ecosystems/infrastructure`, `./data/ecosystems/java`, `./data/ecosystems/kubernetes`, `./data/ecosystems/nodejs`, `./data/ecosystems/npm`, `./data/ecosystems/osv`, `./data/ecosystems/php`, `./data/ecosystems/python`, `./data/ecosystems/ruby`, `./data/ecosystems/rust`, `./data/ecosystems/scala`, `./data/ecosystems/serverless`, `./data/ecosystems/shell`, `./data/ecosystems/swift`, `./data/ecosystems/terraform`, `./data/elixir`, `./data/github-actions`, `./data/go`, `./data/helm-charts`, `./data/index`, `./data/infrastructure`, `./data/java`, `./data/kubernetes`, `./data/load`, `./data/loader`, `./data/nodejs`, `./data/npm`, `./data/osv`, `./data/php`, `./data/python`, `./data/ruby`, `./data/rust`, `./data/scala`, `./data/serverless`, `./data/shell`, `./data/swift`, `./data/terraform` | Medium. Loader and generated ecosystem modules share data but expose lazy and direct reads. Keep named and default exports. |
| `./registry/aliases.json`, `./registry/android.json`, `./registry/ci-images.json`, `./registry/container.json`, `./registry/cpp.json`, `./registry/dart.json`, `./registry/database.json`, `./registry/deno.json`, `./registry/distro.json`, `./registry/dotnet.json`, `./registry/elixir.json`, `./registry/github-actions-shas.json`, `./registry/github-actions.json`, `./registry/go.json`, `./registry/helm-charts.json`, `./registry/infrastructure.json`, `./registry/java.json`, `./registry/kubernetes.json`, `./registry/nodejs.json`, `./registry/npm.json`, `./registry/osv.json`, `./registry/php.json`, `./registry/python.json`, `./registry/ruby.json`, `./registry/rust.json`, `./registry/scala.json`, `./registry/serverless.json`, `./registry/shell.json`, `./registry/swift.json`, `./registry/tables/build-tools.compat.json`, `./registry/tables/codenames.json`, `./registry/tables/image-variants.json`, `./registry/tables/predictions.json`, `./registry/tables/release-metadata.json`, `./registry/tables/runtime-support-declared.compat.json`, `./registry/tables/runtime-support.compat.json`, `./registry/terraform.json` | High. Raw JSON and lookup tables back offline readers. Preserve compact encoding and file resolution. |
| `./bundled-rules`, `./cache-lock`, `./cache-paths`, `./data-bundle`, `./data-release-log`, `./data-signature`, `./data-source`, `./data-status`, `./data-update`, `./index-build`, `./packed/compact-registry`, `./packed/packed-index`, `./packed/verdict-rules`, `./registry`, `./verify`, `./verify/index` | High. Loading, cache, distribution and verification share internals. External pin scripts and legacy imports depend on these paths. |
| `./bridge/grype`, `./bridge/index`, `./bridge/merge`, `./bridge/trivy`, `./bridge/types`, `./cli`, `./cli/cache`, `./cli/ci-notices`, `./cli/contract`, `./cli/errors`, `./cli/format/color`, `./cli/format/index`, `./cli/format/markdown`, `./cli/format/openmetrics`, `./cli/format/sources`, `./cli/format/text`, `./cli/format/versions`, `./cli/format/xeol`, `./cli/help`, `./cli/mcp-config`, `./cli/release-log`, `./countdown`, `./mcp`, `./xeol/index`, `./xeol/options`, `./xeol/output`, `./xeol/syft` | Medium. Thin wrappers share the command implementations. Keep module identity and formatter exports independently of CLI alias notices. |
| `./cle`, `./cle/index`, `./conformance/cli`, `./conformance/consumer`, `./conformance/producer`, `./export/cle`, `./export/ical`, `./lifecycle-docs`, `./openeox`, `./openeox/index`, `./sbom`, `./sbom/check`, `./sbom/cyclonedx`, `./sbom/detect`, `./sbom/index`, `./sbom/model`, `./sbom/predictions`, `./sbom/read`, `./sbom/spdx`, `./sbom/spdx-annotations`, `./validate/cli`, `./validate/declaration`, `./validate/discover`, `./validate/issues`, `./validate/locations`, `./validate/report`, `./validate/semantic`, `./validate/toml` | High. Format-specific parsers and serializers have separate document fixtures even where they share the rule model. |
| `./compat`, `./image-variants`, `./product-name`, `./purl`, `./purl-alias`, `./purl-alias-data`, `./vers`, `./vers/apk`, `./vers/compile`, `./vers/deb`, `./vers/errors`, `./vers/gem`, `./vers/index`, `./vers/maven`, `./vers/nuget`, `./vers/pep440`, `./vers/rpm`, `./vers/schemes`, `./vers/semver` | High. Each scheme or identifier mapping has distinct comparison or normalization behavior. |
| `./as-of`, `./check`, `./check-all`, `./check-all-core`, `./check-core`, `./diff`, `./forecast`, `./lookup`, `./predict`, `./recent`, `./replacement`, `./replacement-core`, `./result`, `./result-compat`, `./rules-for`, `./rules-for-core`, `./sources-of`, `./stale`, `./upcoming` | Low for root re-exports, medium for query cores and result adapters. Keep legacy resolution and helper names absent from the root. |
| `./confidence`, `./domain`, `./errors`, `./evidence-gates`, `./min-support`, `./package-files`, `./release-metadata`, `./required`, `./rule-guards`, `./rule-lint`, `./rule-versions`, `./site-routes`, `./successor-text` | Medium. Shared model, policy and metadata helpers resolve via wildcard. Keep import compatibility while internal callers evolve. |
