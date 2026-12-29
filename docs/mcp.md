---
title: "Model Context Protocol (MCP) server"
description: "Equip AI coding agents with lifecycle checks, deprecation alerts, and migration guidance via Ebb's MCP server (`ebb mcp`)."
layout: doc
permalink: /mcp/
---

# Model Context Protocol (MCP) server

Ebb ships an official [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) server inside `@velella/ebb`. Start it with:

```bash
npx -y @velella/ebb mcp
```

The server speaks stdio JSON-RPC 2.0, runs offline, and adds no runtime dependencies to the core package.

Print a ready-to-paste snippet for your agent (does not write config files):

```bash
npx -y @velella/ebb mcp --print-config claude-code
```

Supported agents: `claude-code`, `cursor`, `codex`, `gemini`, `vscode`, `windsurf`, `zed`.

## Agent setup

Snippets below are generated from `ebb mcp --print-config <agent>` (copyable body only). The config path or command scope for each client is listed in the table, not inside the tab body.

| Agent | Config path / command scope |
|---|---|
| Claude Code | claude CLI (`claude mcp add`) |
| Cursor | ~/.cursor/mcp.json (or project .cursor/mcp.json) |
| Codex | ~/.codex/config.toml |
| Gemini CLI | gemini CLI (`gemini mcp add`) |
| VS Code | .vscode/mcp.json |
| Windsurf | ~/.codeium/windsurf/mcp_config.json |
| Zed | Zed settings.json (`context_servers`; open via `zed: open settings file`) |

:::code-tabs{labels='["Claude Code","Cursor","Codex","Gemini CLI","VS Code","Windsurf","Zed"]'}
<!-- mcp-print-config:claude-code -->
<!-- example: illustrative requires an installed Claude Code client -->
```bash
claude mcp add ebb -- npx -y @velella/ebb mcp
```
<!-- /mcp-print-config:claude-code -->
<!-- mcp-print-config:cursor -->
```json
{
  "mcpServers": {
    "ebb": {
      "command": "npx",
      "args": [
        "-y",
        "@velella/ebb",
        "mcp"
      ]
    }
  }
}
```
<!-- /mcp-print-config:cursor -->
<!-- mcp-print-config:codex -->
```toml
[mcp_servers.ebb]
command = "npx"
args = ["-y","@velella/ebb","mcp"]
```
<!-- /mcp-print-config:codex -->
<!-- mcp-print-config:gemini -->
<!-- example: illustrative requires an installed Gemini CLI client -->
```bash
gemini mcp add ebb -- npx -y @velella/ebb mcp
```
<!-- /mcp-print-config:gemini -->
<!-- mcp-print-config:vscode -->
```json
{
  "servers": {
    "ebb": {
      "command": "npx",
      "args": [
        "-y",
        "@velella/ebb",
        "mcp"
      ]
    }
  }
}
```
<!-- /mcp-print-config:vscode -->
<!-- mcp-print-config:windsurf -->
```json
{
  "mcpServers": {
    "ebb": {
      "command": "npx",
      "args": [
        "-y",
        "@velella/ebb",
        "mcp"
      ]
    }
  }
}
```
<!-- /mcp-print-config:windsurf -->
<!-- mcp-print-config:zed -->
```json
{
  "context_servers": {
    "ebb": {
      "command": "npx",
      "args": [
        "-y",
        "@velella/ebb",
        "mcp"
      ],
      "env": {}
    }
  }
}
```
<!-- /mcp-print-config:zed -->
:::

## Ask before you install

Before running an install command, updating `package.json` / `requirements.txt`, or choosing a runtime version, coding agents should consult Ebb over MCP:

1. **Before running a package install command:** Call `check_install` with the exact command (e.g. `npm install request@2.88.2` or `pip install flask`). Ebb parses the packages, extracts version constraints, and checks all of them against authoritative lifecycle rules without executing shell commands or resolving dependencies.
2. **Before installing or upgrading a specific package:** Call `check` with a PURL or product name and version. If the package is deprecated or past end-of-life, Ebb returns the deadline, authoritative evidence URLs, review dates, confidence tiers, and recommended replacement.
3. **Before picking a runtime or major version:** Call `pick_version` (e.g. `{ "purl": "node" }`) to inspect known release lines and any recommendation.
4. **Before planning maintenance or sprint cycles:** Call `upcoming` to see upcoming scheduled end-of-life events within a lookahead window (e.g. 90 days).

## Tools

The server provides these tools over JSON-RPC 2.0:

| Tool | Description |
|---|---|
| `check` | Call before installing or upgrading a specific version. Pass a versioned PURL or supply version separately. Matches include sources and available migration guidance. Unknown coverage does not establish support. |
| `check_all` | Call to audit multiple versions. Supply versioned PURLs or objects with purl and version. Results preserve input order, including individual errors. |
| `check_install` | Call before running an install command. Checks packages parsed from npm, pnpm, yarn, bun, pip, cargo or go commands without executing them or resolving dependencies. |
| `decision_diff` | Call to explain why a lifecycle verdict differs: elapsed time, revised evidence, or both. Evaluates one version on two days against two local snapshots, offline. |
| `diff` | Call to compare lifecycle datasets. Reports added, changed, renamed and removed rules. Text defaults to Markdown. Use format json for JSON text. |
| `pick_version` | Call before choosing a runtime or a major version. Compare known release lines, sources and coverage gaps. A recommendation may be absent. |
| `predict_eol` | Call for a planning estimate when no end date has been announced. Returns a range with confidence and sources, or null if no estimate applies. |
| `runtime_support` | Call to check a framework version against a runtime. Omit version to find the lowest known compatible release. Missing evidence yields unknown. |
| `replacement_for` | Call for migration options for a specific version. Distinguishes successors, alternatives, upgrades and documented absence. Inspect structured matches for sources and migration steps. |
| `sources_of` | Call with a rule ID to inspect citations, recorded source health, available archives, review history and migration guidance. |
| `timeline` | Call to inspect the operational consequences of lifecycle milestones for one component version. Returns evidence-linked milestones and per-operation statuses as of a UTC day. |
| `first_clean_version` | Call to find the first release of a package that no longer brings in a dependency. Reads a verified local dependency history file, offline. npm, PyPI and Cargo. |
| `upcoming` | Call to plan upgrades within a window (default 90 days). Returns dated events and sources. When datePrecision is month, display the year and month only. |

### Common structured fields

Every successful built-in tool reports `asOf` and `dataVersion` in `structuredContent`. `asOf` is the input reference day for date-aware queries. For queries without a date input, it is the UTC day of the request. `dataVersion` identifies the dataset in the response. `diff` uses the destination version or `null` for an unversioned file, and compatibility and prediction tools identify their bundled evidence.

Where available, `sourceUrls` lists evidence URLs as strings. Detailed `sources`, `evidence` and `provenance` objects retain their existing fields. Lifecycle matches in `check`, `check_all` and `check_install` use `deadline`, with the old `date` alias kept for compatibility. Older clients can continue parsing text results.

For `check`, `check_all`, `check_install` and structured `replacement_for`, read each match by `ruleId`. The same rule details can appear on `pick_version.lines`, `upcoming.events` and `sources_of`. Each rule can supply structured `replacements`, a cited `noSuccessor` reason, and `migration` constraints, steps and verification commands. Missing guidance alone says nothing about whether a successor exists. The text response from `replacement_for` keeps the compact replacement result.

When `datePrecision` is `month`, display only `YYYY-MM`. The last calendar day is used for countdowns. Undated matches keep a null deadline.

### `check`
Call before installing or upgrading a specific version. Pass a versioned PURL or supply version separately. Matches include sources and available migration guidance. Unknown coverage does not establish support.

- **Parameters**:
  - `purl` *(string, required)*: Package URL (e.g. `pkg:npm/request@2.88.2`, `pkg:npm/request`) or bare product name (e.g. `node`).
  - `version` *(string, optional)*: Component version (if omitted, extracted from the PURL).
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD` for time-travel evaluation.
- **Example call**:
  ```json
  {
    "name": "check",
    "arguments": {
      "purl": "pkg:npm/request@2.88.2"
    }
  }
  ```
- **Example answer (excerpt)**:
  ```json
  {
    "schemaVersion": 1,
    "status": "deprecated",
    "version": "2.88.2",
    "dataVersion": "0.2.7",
    "matches": [
      {
        "ruleId": "npm.package.request.deprecated",
        "canonicalUrl": "https://velella.sh/ebb/rules/npm-package-request-deprecated/",
        "event": "deprecated",
        "date": "2020-02-11",
        "daysLeft": null,
        "replacement": "Native fetch or a maintained HTTP client",
        "sources": [
          { "url": "https://www.npmjs.com/package/request" }
        ],
        "reviewedAt": "2026-12-06",
        "confidence": "likely"
      }
    ],
    "provenance": {
      "sources": ["https://www.npmjs.com/package/request"],
      "reviewers": ["claude-agent"]
    }
  }
  ```

### `check_all`
Call to audit multiple versions. Supply versioned PURLs or objects with purl and version. Results preserve input order, including individual errors.

- **Parameters**:
  - `items` *(array, optional)*: Array of PURL strings or `{ purl, version? }` objects.
  - `purls` *(array, optional)*: Alias for `items`.
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`.
- **Example call**:
  ```json
  {
    "name": "check_all",
    "arguments": {
      "items": ["pkg:npm/request@2.88.2", { "purl": "pkg:npm/left-pad", "version": "1.3.0" }]
    }
  }
  ```
- **Example answer (abridged)**:
  ```json
  {
    "summary": { "total": 2, "byStatus": { "deprecated": 2 } },
    "dataVersion": "0.3.0",
    "results": [
      { "status": "deprecated", "version": "2.88.2", "matches": [] },
      { "status": "deprecated", "version": "1.3.0", "matches": [] }
    ],
    "provenance": { "sources": [], "reviewers": [] }
  }
  ```

### `check_install`
Call before running an install command. Checks packages parsed from npm, pnpm, yarn, bun, pip, cargo or go commands without executing them or resolving dependencies.

- **Parameters**:
  - `command` *(string, required)*: Raw shell install command string.
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`.
- **Example call**:
  ```json
  {
    "name": "check_install",
    "arguments": {
      "command": "npm install request@2.88.2 express@4.18.2"
    }
  }
  ```
- **Example answer (abridged)**:
  ```json
  {
    "command": "npm install request@2.88.2 express@4.18.2",
    "packages": [
      { "purl": "pkg:npm/request", "version": "2.88.2" },
      { "purl": "pkg:npm/express", "version": "4.18.2" }
    ],
    "summary": { "total": 2, "byStatus": { "deprecated": 1, "ok": 1 } },
    "results": []
  }
  ```

### `decision_diff`
Call to explain why a lifecycle verdict differs: elapsed time, revised evidence, or both. Evaluates one version on two days against two local snapshots, offline.

- **Parameters**:
  - `purl` *(string, required)*: Package URL or product name.
  - `version` *(string, optional)*: Exact version, unless embedded in the PURL.
  - `from`, `to` *(string, required)*: The two days (YYYY-MM-DD).
  - `fromData`, `toData` *(string, required)*: `bundled`, a cached data version, or an `ebb.registry.v2` JSON file.
  - `context` *(object, optional)*: Support context, as for `check()`.
  - `format` *(string, optional)*: `text` (default) or `json`.
- **Example call**:
  ```json
  {
    "name": "decision_diff",
    "arguments": {
      "purl": "pkg:npm/request",
      "version": "2.88.2",
      "from": "2026-06-01",
      "to": "2026-07-01",
      "fromData": "bundled",
      "toData": "bundled"
    }
  }
  ```
- **Example answer (abridged)**:
  ```json
  { "effect": "unchanged", "interaction": false, "reasons": [] }
  ```

### `diff`
Call to compare lifecycle datasets. Reports added, changed, renamed and removed rules. Text defaults to Markdown. Use format json for JSON text.

- **Parameters**:
  - `since` *(string, optional)*: Data release version to compare against active data (e.g. `2026.10.16`).
  - `from` *(string, optional)*: Starting version, date, file path, `bundled`, or `active` (default `bundled`).
  - `to` *(string, optional)*: Target version, date, file path, or `active` (default `active`).
  - `ecosystem` *(string, optional)*: Ecosystem filter.
  - `format` *(string, optional)*: `markdown` (default) or `json`.
- **Example call**:
  ```json
  {
    "name": "diff",
    "arguments": {
      "since": "2026.10.16",
      "format": "json"
    }
  }
  ```
- **Example answer (abridged)**:
  ```json
  {
    "from": "cached version 2026.10.16",
    "to": "active",
    "summary": { "added": 12, "changed": 3, "removed": 0, "renamed": 1 },
    "counts": { "added": 12, "changed": 3, "removed": 0, "renamed": 1, "total": 782 },
    "changedRuleIds": {
      "added": ["npm.package.left-pad.deprecated"],
      "changed": ["npm.package.request.deprecated"],
      "removed": [],
      "renamed": [{"from": "npm.old.rule", "to": "npm.new.rule"}]
    },
    "added": [],
    "changed": [],
    "removed": [],
    "renamed": []
  }
  ```

### `pick_version`
Call before choosing a runtime or a major version. Compare known release lines, sources and coverage gaps. A recommendation may be absent.

- **Parameters**:
  - `purl` *(string, required)*: Package URL or product name (e.g. `node`, `python`, `pkg:github/nodejs/node`).
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`. When set, the system clock is not read.
- **Example call**:
  ```json
  {
    "name": "pick_version",
    "arguments": {
      "purl": "node",
      "as_of": "2026-11-15"
    }
  }
  ```
- **Example answer**:
  ```json
  {
    "purl": "pkg:generic/nodejs",
    "asOf": "2026-11-15",
    "lines": [{ "id": "22.x" }, { "id": "24.x" }, { "id": "26.x" }],
    "recommendation": { "lineId": "26.x" },
    "complete": true,
    "reason": "recommended active line"
  }
  ```

### `predict_eol`

Supply a Package URL in `purl` and a release version in `version`. The structured result puts the [prediction](formats/prediction.v1.md) under `prediction`, or returns `null` when a date is already announced or an estimate is unavailable. Show the predicted range and confidence as planning information.
### `runtime_support`

Pass `purl`, `runtimePurl`, and `runtimeVersion`. Supply `version` to check a specific release, or omit it for the first compatible one. The response includes the matching row and source when evidence exists. See [framework runtime compatibility](/runtime-support/) for examples.

### `replacement_for`
Call for migration options for a specific version. Distinguishes successors, alternatives, upgrades and documented absence. Inspect structured matches for sources and migration steps.

- **Parameters**:
  - `purl` *(string, required)*: Package URL of the retired component.
  - `version` *(string, optional)*: Specific version.
- **Example call**:
  ```json
  {
    "name": "replacement_for",
    "arguments": {
      "purl": "pkg:npm/request",
      "version": "2.88.2"
    }
  }
  ```
- **Example answer (excerpt)**:
  ```json
  {
    "purl": "pkg:npm/request",
    "version": "2.88.2",
    "replacement": "Native fetch or a maintained HTTP client"
  }
  ```

### `sources_of`
Call with a rule ID to inspect citations, recorded source health, available archives, review history and migration guidance.

- **Parameters**:
  - `ruleId` *(string, required)*: Rule identifier (e.g. `npm.package.request.deprecated`).
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`.
- **Example call**:
  ```json
  {
    "name": "sources_of",
    "arguments": {
      "ruleId": "npm.package.request.deprecated"
    }
  }
  ```
- **Example answer (excerpt)**:
  ```json
  {
    "ruleId": "npm.package.request.deprecated",
    "purl": "pkg:npm/request",
    "ecosystem": "npm",
    "event": "deprecated",
    "sources": [
      {
        "url": "https://www.npmjs.com/package/request",
        "archiveUrl": "https://web.archive.org/web/20260325022525/https://www.npmjs.com/package/request"
      }
    ],
    "reviewer": "claude-agent",
    "reviewedAt": "2026-12-06"
  }
  ```

### `timeline`
Call to inspect the operational consequences of lifecycle milestones for one component version. Returns evidence-linked milestones and per-operation statuses as of a UTC day.

- **Parameters**:
  - `purl` *(string, required)*: Package URL of the component (e.g. `pkg:generic/aws-lambda-runtime/nodejs22.x`).
  - `version` *(string, required)*: Component version to evaluate (e.g. `1.0.0`).
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`.
  - `asOf` *(string, optional)*: Alias for `as_of`.
- **Example call**:
  ```json
  {
    "name": "timeline",
    "arguments": {
      "purl": "pkg:generic/aws-lambda-runtime/nodejs22.x",
      "version": "1.0.0",
      "as_of": "2027-08-01"
    }
  }
  ```
- **Example answer (excerpt)**:
  <!-- example: illustrative MCP timeline response excerpt -->
  ```json
  {
    "schemaVersion": "ebb.lifecycle-consequences.v1",
    "query": {
      "purl": "pkg:generic/aws-lambda-runtime/nodejs22.x",
      "version": "1.0.0",
      "asOf": "2027-08-01"
    },
    "milestones": [
      {
        "id": "serverless.aws-lambda.nodejs22.x:deprecation",
        "event": "deprecation",
        "date": "2027-05-30"
      }
    ],
    "operations": [
      {
        "operation": "create",
        "scope": "function",
        "status": "blocked",
        "evidence": ["serverless.aws-lambda.nodejs22.x:creation-block"],
        "reason": "creation-block applies on 2027-07-29."
      }
    ],
    "asOf": "2027-08-01",
    "dataVersion": "0.2.10"
  }
  ```

### `upcoming`
Call to plan upgrades within a window (default 90 days). Returns dated events and sources. When datePrecision is month, display the year and month only.

- **Parameters**:
  - `within` *(string, optional)*: Lookahead window (e.g. `30d`, `6m`, `1y`, default `90d`).
  - `ecosystem` *(string, optional)*: Ecosystem filter (e.g. `npm`, `ci-images`, `python`).
  - `purl` *(string, optional)*: Package URL filter.
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`.
- **Example call**:
  ```json
  {
    "name": "upcoming",
    "arguments": {
      "within": "90d",
      "ecosystem": "npm"
    }
  }
  ```
- **Example answer**:
  ```json
  {
    "asOf": "2026-11-16",
    "count": 3,
    "events": [
      {
        "ruleId": "npm.package.example.scheduled",
        "purl": "pkg:npm/example",
        "event": "scheduled",
        "deadline": "2026-12-31",
        "daysLeft": 45,
        "replacement": null,
        "sources": [{ "url": "https://example.com/eol" }],
        "reviewedAt": "2026-11-10"
      }
    ]
  }
  ```

---

### `first_clean_version`
Call to find the first release of a package that no longer brings in a dependency. Reads a verified local dependency history file, offline. npm, PyPI and Cargo.

- **Parameters**:
  - `purl` *(string, required)*: Versionless package URL to walk.
  - `dependency` *(string, required)*: Versionless package URL of the dependency, in the same registry.
  - `graph` *(string, required)*: Path to `ebb-dependency-history-<version>.idx` from a data release. [Verify its signature](data-releases.md) first. Data releases [do not publish this file yet](https://github.com/velella-sh/ebb/issues/3470).
  - `as_of` *(string, optional)*: Reference date `YYYY-MM-DD`, default today. `asOf` is an alias.
  - `pythonEnvironment` *(object, optional)*: PEP 508 marker values.

The answer is `firstClean` with a `status`, described in [first clean version](spec/tree-at-date.md#first-clean-version).

---

## Resources

### `ebb://upcoming`
- **MIME type**: `application/json`
- **Description**: Scheduled software deprecation and end-of-life dates that have not yet occurred.

---

## Self-test

Verify the installed package can load data and answer a known check without starting the stdio loop:

```bash
npx -y @velella/ebb mcp --self-test
```

A successful run prints a single line such as `ebb mcp self-test ok (@velella/ebb <version>, data …)` and exits `0`.

---

## Troubleshooting

Start here. Before changing agent config, confirm the package itself works:

```bash
npx -y @velella/ebb mcp --self-test
```

A successful run prints one line and exits `0`. On failure, fix the install or data before debugging the agent.

### Server not listed in the agent

**Cause:** The agent config is missing, points at the old package name, or omits the `mcp` argument.

**Fix:** Print a fresh snippet with `npx -y @velella/ebb mcp --print-config <agent>`, paste it at the `Path:` the CLI names, and restart the agent. Then re-run `--self-test`.

### Old Node.js

**Cause:** Ebb requires Node.js `>=22` (`package.json` `engines`). The bin entry refuses older runtimes with empty stdout and this stderr message:

```text
ebb requires Node.js >=22. This process is running v18.20.0. Please upgrade Node.js and try again.
```

**Fix:** Upgrade Node, then re-run `--self-test`.

### Stale npx cache

**Cause:** A sticky npx cache can keep an old tarball even with `-y`.

**Fix:** Prefer a temporary cache (does not wipe your whole npm cache):

<!-- example: network installs from npm using a fresh cache -->
```bash
NPM_CONFIG_CACHE=$(mktemp -d) npx -y @velella/ebb mcp --self-test
```

Or remove only the cached `@velella/ebb` entry under your npm cache (`$(npm config get cache)/_npx`) and retry `npx -y @velella/ebb mcp --self-test`.

### Proxy / network installs

**Cause:** `npx` needs registry access once to download `@velella/ebb`.

**Fix:** Configure npm proxy settings (`HTTP_PROXY` / `HTTPS_PROXY` / `npm config set proxy`) if you are behind a corporate proxy. After the package is cached locally, the MCP server itself stays offline: it does not call the network while answering lifecycle tools.

### Self-test failures

**Cause:** Bundled/pinned data could not load, or the known check did not return `deprecated`.

**Fix:** `--self-test` drives the MCP `check` tool handler against `pkg:npm/request@2.88.2`. On failure it prints one of:

- `self-test check failed: expected status "deprecated", got "…"`
- `self-test failed: …`

Fix the install or data bundle before debugging agent wiring.

---

## Release smoke (after publish)

Do **not** run this against an unpublished version. After `@velella/ebb` is on npm:

1. Empty-cache self-test (unpinned latest):
   <!-- example: network installs from npm using a fresh cache -->
   ```bash
   NPM_CONFIG_CACHE=$(mktemp -d) npx -y @velella/ebb mcp --self-test
   ```
2. Empty-cache stdio handshake (unpinned):
   <!-- example: network installs from npm using a fresh cache -->
   ```bash
   CACHE=$(mktemp -d)
   NPM_CONFIG_CACHE="$CACHE" npx -y @velella/ebb mcp
   ```
   Send a JSON-RPC `initialize` on stdin. Assert `result.serverInfo.name` equals the installed package name and `result.serverInfo.version` equals the installed `package.json` `version` (read from the npx install under that cache). Then close stdin.

Pre-merge coverage of the same install path uses the packed tarball stdio test (`tests/mcp/packed.test.ts`) against the version in this repo's `package.json` in an empty temp directory.

---

## Benchmark Evaluations

[Agent Evaluations](https://velella.sh/ebb/agent-evals/) documents the simulated MCP scoring fixtures and how to reproduce them.

## Lifecycle events after a declared model cutoff

### `ebb://cutoff/gpt-5.4-mini-2026-03-17`

[JSON](https://velella.sh/ebb/cutoff/gpt-5.4-mini-2026-03-17.json) · [Markdown](https://velella.sh/ebb/cutoff/gpt-5.4-mini-2026-03-17.md)

### `ebb://cutoff/gpt-5.5-2026-04-23`

[JSON](https://velella.sh/ebb/cutoff/gpt-5.5-2026-04-23.json) · [Markdown](https://velella.sh/ebb/cutoff/gpt-5.5-2026-04-23.md)

### `ebb://cutoff/claude-haiku-4-5-20251001`

[JSON](https://velella.sh/ebb/cutoff/claude-haiku-4-5-20251001.json) · [Markdown](https://velella.sh/ebb/cutoff/claude-haiku-4-5-20251001.md)

### `ebb://cutoff/claude-sonnet-4-6`

[JSON](https://velella.sh/ebb/cutoff/claude-sonnet-4-6.json) · [Markdown](https://velella.sh/ebb/cutoff/claude-sonnet-4-6.md)

Read these fixed JSON snapshots with `resources/read`. Each package includes digests
generated from a signed data release. Compare `dataVersion` before
comparing with the live site, which can advance ahead of an installed package.
Local cache updates leave the packaged snapshots unchanged.

Each record cites the vendor's `cutoffSource` and labels the declared training
cutoff or, where only a knowledge cutoff is given, the knowledge cutoff.
Models without a sourced cutoff have no files or resource. The dates describe
a time window and make no claim about what a model knows.

The window starts strictly after the declared day or entire UTC month and ends
on `asOf`, the inclusive UTC day of the signed data release. Ebb takes reviewed,
sourced, exact-day deadlines from `recent`, excludes estimates and orders them
by descending date, descending severity and ascending rule ID. Each event cites
the rule's first source. Both files fit 16,384 UTF-8 bytes each. They share the
longest leading sequence that fits both formats. Compare `events.length` with
`total` or check `truncated` for omissions.
