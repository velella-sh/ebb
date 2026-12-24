# `@velella/ebb` API Reference

This document provides a concise reference for all public functions and types exported by `@velella/ebb`.

## Main Entry Points

### `checkRange(purlOrName, range, options?)`

Judges a declared [VERS](https://github.com/package-url/vers-spec) range instead of one version. `status` is `affected`, `partly-affected`, `unaffected` or `no-data`. Each match carries `overlap: "full" | "partial"`. `ebb check <purl> <vers:...>` and the MCP `check` tool give the same answer. See [decision 0014](https://github.com/velella-sh/ebb/blob/main/records/decisions/0014-range-verdicts.md).

```js
import { checkRange } from "@velella/ebb";

checkRange("pkg:npm/request", "vers:npm/>=2.0.0|<3.0.0").status; // "affected"
```

### `check(purlOrName, version?, options?)`
Checks a package against the active lifecycle rules without network access.

- **Parameters:**
  - `purlOrName`: A valid Package URL (e.g. `pkg:npm/left-pad`) or a recognized product name (e.g. `node`).
  - `version` *(optional)*: The version to evaluate. An explicit version overrides a version in the PURL.
  - `options` *(optional)*: `{ asOf?: string }` with a UTC reference day (`YYYY-MM-DD`) for deadlines. Pass `undefined` for `version` to use the PURL's version with these options.
- **Returns:** [`CheckResult`](../TYPES.md#checkresult) when a version is available, or [`VersionlessCheckResult`](../TYPES.md#versionlesscheckresult) when it is unknown.

The root, browser, and scoped `createEbb()` checks all support an embedded or unknown version. For example, `check("pkg:npm/request@2.88.2")` checks that release, and `check("pkg:npm/request")` reports the package-wide deprecation. If only version-specific rules exist, the verdict is `version-dependent`. If no component rules exist, the verdict is `no-data`.

### `checkAll(items)`
Batch evaluation of multiple package URLs and versions.

- **Parameters:**
  - `items`: An array or iterable of [`CheckAllItem`](../TYPES.md#checkallitem) objects.
- **Returns:** [`CheckAllResult`](../TYPES.md#checkallresult)

### `replacementFor(purlOrName, version)`
Returns the modern replacement guidance string for a deprecated or end-of-life component, or `null` if none is recorded.

- **Parameters:**
  - `purlOrName`: Package URL or product name.
  - `version`: Component version.
- **Returns:** `string | null`

### `rulesFor(purl, options?)`
Returns all registered lifecycle rules matching the given component purl.

- **Parameters:**
  - `purl`: Package URL string.
  - `options` *(optional)*: Filter options `{ event?: RuleEvent }`.
- **Returns:** `Rule[]`

### `createEbb(options)`
Factory to create an isolated Ebb instance containing lifecycle rules for specific ecosystems only. Perfect for bundlers (esbuild, Vite), Edge functions (Cloudflare Workers), and browser applications where loading the entire multi-megabyte catalog is unnecessary.

- **Parameters:**
  - `options`: `{ ecosystems: (string | EcosystemDataInput | RegistryV2Rule[])[], asOf?: string }`
- **Returns:** [`EbbInstance`](../TYPES.md#ebbinstance) exposing scoped `check`, `checkAll`, `replacementFor`, and `rulesFor`.

Example:
```ts
import { createEbb } from "@velella/ebb";
import npmRules from "@velella/ebb/data/ecosystems/npm";

const ebb = createEbb({ ecosystems: [npmRules] });
const result = ebb.check("pkg:npm/request", "2.88.2");
```

### `preload(ecosystems?)`
Preloads ecosystem data in memory asynchronously. Useful for long-running servers and background services to eliminate cold-start lookup latency on subsequent synchronous calls.

- **Parameters:**
  - `ecosystems` *(optional)*: List of ecosystem names to preload (e.g. `["npm", "python"]`). When omitted, preloads all {{numbers.registries}} bundled ecosystems.
- **Returns:** `Promise<void>`

Example:
```ts
import { preload, check } from "@velella/ebb";

// Server startup hook:
await preload(["npm", "python"]);

// Subsequent synchronous checks are served from memory:
const result = check("pkg:npm/left-pad", "1.3.0");
```

## Data Loading Model

Ebb utilizes on-demand lazy loading:
- The root module loads ecosystem data on first use. See the [Node.js measurements](https://velella.sh/ebb/benchmarks/).
- Checking a package (e.g. `check("pkg:npm/left-pad", "1.3.0")`) loads and indexes only the relevant ecosystem data (`npm.json` and `osv.json`). Other ecosystems remain unloaded.
- Concurrent calls to load the same ecosystem share a single in-flight asynchronous promise.
- Servers can call `await preload()` at startup to pre-warm the in-memory cache.

## Subpath Exports

- `@velella/ebb/data/ecosystems/<ecosystem>`: Standalone static data modules for each of the {{numbers.registries}} ecosystems (e.g. `@velella/ebb/data/ecosystems/npm`, `@velella/ebb/data/ecosystems/python`). Exports `rules`, `data`, and `ecosystem`. Supports full bundler tree-shaking.
- `@velella/ebb/data/load`: Lazy loading and preloading primitives (`loadEcosystem`, `loadEcosystemSync`, `preload`, `purlToEcosystems`).
- `@velella/ebb/create`: Scoped instance factory (`createEbb`).
- `@velella/ebb/api`: Static JSON API client helpers (`fetchRule`, `fetchComponent`, `purlToApiPath`). See [Static API Reference](../static-api.md).
- `@velella/ebb/purl`: Package URL parser and normalizer (`parsePurl`, `normalizePurl`).
- `@velella/ebb/purl`: Native VERS range evaluator (`parseVers`, `satisfiesVers`).
- `@velella/ebb/errors`: Error taxonomy and stable error codes (`EbbErrorCode`).
