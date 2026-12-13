---
title: Error Handling
description: Structured and typed error handling in Ebb.
layout: doc
permalink: /errors/
---

# Ebb error codes

An Ebb diagnostic has three lines. The first names the cause and the input or operation that failed. The second gives a fix. The last links to the entry for that code.

With `--json`, these same details appear as `code`, `message`, `fix`, and `docs`. MCP tool failures set `isError` to true and include the same fields in `structuredContent`. An unknown lifecycle rule for a valid package remains a successful MCP result. Library callers can use `EbbError.code` to handle typed failures.

## Handle a typed library error

```ts
import { check } from "@velella/ebb";
import { EbbError } from "@velella/ebb/errors";

try {
  check("pkg:1npm/request", "2.88.2");
} catch (error) {
  if (!(error instanceof EbbError) || error.code !== "invalid-purl") throw error;
  console.error(error.message);
}
```

## Codes

### `invalid-purl`

- **Cause:** A package URL is malformed or required input is missing.
- **Fix:** Supply a valid package URL such as `pkg:npm/request`.
- **Example:** `Error: Invalid PURL type "1npm".`
- **CLI exit:** `2`.

### `invalid-version`

- **Cause:** A required version is missing or fails the package's version syntax.
- **Fix:** Supply a version in the scheme used by the package, either separately or in the PURL.
- **Example:** `Error: Invalid semver version "v2.invalid".`
- **CLI exit:** `2`.

### `invalid-data-version`

- **Cause:** A requested version does not match the data release format.
- **Fix:** Supply a published data version such as `2026.12.04`.
- **Example:** `Error: Invalid data version "January".`
- **CLI exit:** `1` for `ebb update`. `2` for other commands.

### `data-unavailable`

- **Cause:** The requested rules, input data, or bundle cannot be loaded.
- **Fix:** For rule lookups, use bundled data or run `ebb update` to populate the local cache.
- **Example:** `Error: Version "9999.99.99" is not in the data release log.`
- **CLI exit:** `1` for a failed `ebb update` or MCP self-test. `2` for a command error.

### `data-update-failed`

- **Cause:** A data update failed while downloading, verifying, parsing, or applying the bundle.
- **Fix:** Check the update source or signature and retry.
- **Example:** `Error: Cannot roll back because no previous bundle is available.`
- **CLI exit:** `1` for `ebb update`. `2` for a verification command error.

### `invalid-date`

- **Cause:** The supplied date is malformed or impossible on the UTC calendar.
- **Fix:** Supply a real UTC calendar date in `YYYY-MM-DD` format.
- **Example:** `Error: 'as_of' must be a valid date (YYYY-MM-DD), got "2026-02-29".`
- **CLI exit:** `2`.

### `package-file-not-found`

- **Cause:** A required input or bundled file could not be opened.
- **Fix:** Check the path. Reinstall `@velella/ebb` if a bundled file is missing.
- **Example:** `Error: Bundle file not found: scratch/bundle.json.`
- **CLI exit:** `2` for unreadable command inputs. `1` when the error occurs during an update.

### `rule-not-found`

- **Cause:** No rule with the requested ID exists for the selected date.
- **Fix:** Use `ebb rules` with the package identifier to find a rule ID.
- **Example:** `Error: No rule found for "unknown.package.id".`
- **CLI exit:** `2`.

### `internal`

- **Cause:** The command received unsupported arguments or encountered an unclassified error.
- **Fix:** Follow the command-specific remedy. Report unexpected errors at the [issue tracker](https://github.com/velella-sh/ebb/issues/new).
- **Example:** `Error: Unknown command "invented".`
- **CLI exit:** `2` for command errors. `1` for operational failures during an update or cache operation.

### `offline`

- **Cause:** `--offline` or `EBB_OFFLINE` blocks the network request.
- **Fix:** Remove the offline setting, or update from a local bundle with `ebb update --from`.
- **Example:** `Error: Cannot update data: Ebb is running in offline mode (EBB_OFFLINE=1).`
- **CLI exit:** `1` for `ebb update`.

### `no-network`

- **Cause:** The connection to the update host failed or timed out.
- **Fix:** Restore network access or run `ebb update --from` with a local bundle.
- **Example:** `Error: Connection to the update host was refused.`
- **CLI exit:** `1` for `ebb update`.

### `dns-failure`

- **Cause:** DNS could not resolve the update host.
- **Fix:** Verify DNS and the hostname in the configured update URL.
- **Example:** `Error: Could not resolve api.github.com.`
- **CLI exit:** `1` for `ebb update`.

### `proxy-error`

- **Cause:** The proxy connection failed or requires authentication.
- **Fix:** Check the configured proxy URL and authentication.
- **Example:** `Error: The update host returned HTTP 407.`
- **CLI exit:** `1` for `ebb update`.

### `rate-limited`

- **Cause:** The update host limited the request rate.
- **Fix:** Wait for the update host's rate limit to reset.
- **Example:** `Error: The update host returned HTTP 429.`
- **CLI exit:** `1` for `ebb update`.

### `cache-read-only`

- **Cause:** Ebb cannot write to the chosen cache directory.
- **Fix:** Set `EBB_DATA_DIR` to a writable cache directory.
- **Example:** `Error: Cache directory "/data/ebb" is read-only.`
- **CLI exit:** `1` for `ebb update`.
