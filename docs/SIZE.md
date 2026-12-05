---
title: Bundle Size and Limits
description: Bundle size budgets and zero-dependency footprint of Ebb.
layout: doc
permalink: /size/
---

# Package Size and Budget

The npm package has no runtime dependencies. CI enforces both limits in [package.json](https://github.com/velella-sh/ebb/blob/main/package.json). The compressed npm tarball may be at most 580,000 bytes (`ebb.sizeBudget`). Its extracted files may total at most 5,250,000 bytes (`ebb.unpackedSizeBudget`).

Consumers can import `@velella/ebb/data/<ecosystem>` to bundle a single ecosystem. See the [dated performance measurements](/benchmarks/) for application bundle sizes and timings.

## How Size Is Measured

:::terminal
$ npm run size
:::

The command measures the same staged package prepared for release by `npm run pack:release`. It reports packed bytes, unpacked bytes, file count, unpacked bytes by group, and the ten largest files. It also checks the existing static API and site data budgets. GitHub Actions runs the command on every pull request. Release staging compacts compiled JavaScript in the npm tarball. The regular build stays readable.

The [package diet decision](/decisions/package-diet-budget/) records the baseline and savings. Earlier decisions cover [infrastructure](/decisions/infrastructure-size-budget/), [compatibility](/decisions/compatibility-size-budget/), [conformance](/decisions/conformance-size-budget/), [PURL aliases](/decisions/purl-alias-size-budget/), [successors](/decisions/successor-data-budget/), and the [lifecycle badge](/decisions/lifecycle-badge-size-budget/).

## Package Contents

| Path | Consumer or use |
| --- | --- |
| `ATTRIBUTION.md` | Attribution for the shipped data. |
| `LICENSE` | MIT terms for the library and tooling. |
| `LICENSE-DATA` | CC BY 4.0 terms for the lifecycle data. |
| `README.md` | npm package documentation and quickstart. |
| `conformance/` | Released consumer vectors and adapter for the `ebb conformance` command. |
| `data/` | Sigstore trust root used for offline bundle signature verification and its attribution. |
| `dist/` | Compiled library exports and types, CLI, MCP server, offline declaration validator, and rule route lookup. |
| `lifecycle.json` | The package’s own machine-readable lifecycle declaration, referenced in `package.json`. |
| `llms-full.txt` | Expanded Ebb reference for offline agent tools. |
| `llms.txt` | Compact Ebb reference and links for agent tools. |
| `package.json` | npm package identity, exports, binary, and configuration. |
| `registry/` | Offline ecosystem rules and tables read by the library, public registry subpaths, and browser-compatible data modules. |
| `schemas/` | JSON schemas for the distributed data formats and consumer artifacts. |
| `server.json` | Published MCP server package metadata. |
| `skills/` | The documented Ebb agent skill and its manifests. |

The eval-task, source-heal, and source-report schemas serve repository tooling. Their source and tests remain in the repository. The `./*` export maps the compiled JavaScript tree, including the conformance modules, so removing its modules would break subpaths.

## Raising a Budget

Document why the increase is needed and the measured change. Update the affected `ebb.sizeBudget` or `ebb.unpackedSizeBudget` in `package.json`, then run `npm run size`. The release workflow checks both limits again against the exact published npm artifact.

The Kubernetes gate and Helm chart preview measured 4,665,768 unpacked npm bytes, 63,042 gzip API index bytes, and 8,910,823 site data bytes. The follow-up Helm import measured 4,815,268 unpacked bytes and 66,547 gzip API index bytes. The adjusted limits are 4,850,000 unpacked bytes, 66 KiB for the gzip API index, and 9 MiB for site data.

The candidate with the full Helm import and 194 additional Go rules measured 565,629 packed bytes and 5,190,796 unpacked bytes. The gzipped API index and combined API data reached 80,376 and 273,000 bytes. The API limits for these two files are 84 KiB and 275 KiB.
