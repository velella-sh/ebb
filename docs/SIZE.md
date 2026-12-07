---
title: Bundle Size and Limits
description: Bundle size budgets and zero-dependency footprint of Ebb.
layout: doc
permalink: /size/
---

# Package Size and Budget

The npm package has no runtime dependencies. The machine-gate backfill adds the check results of 2,919 rules to the packed registry and site data. The initial measurement was 816,029 bytes packed, 11,339,442 unpacked, 483,829 for the gzipped static API aggregate, and 22,371,928 for site data. CI enforces both limits in [package.json](https://github.com/velella-sh/ebb/blob/main/package.json). The compressed npm tarball may be at most 830,000 bytes (`ebb.sizeBudget`). Its extracted files may total at most 11,500,000 bytes (`ebb.unpackedSizeBudget`).

Consumers can import `@velella/ebb/data/<ecosystem>` to bundle a single ecosystem. See the [dated performance measurements](/benchmarks/) for application bundle sizes and timings.

## How Size Is Measured

:::terminal
$ npm run size
:::

The command measures the same staged package prepared for release by `npm run pack:release`. It reports packed bytes, unpacked bytes, file count, unpacked bytes by group, and the ten largest files. It also checks the existing static API and site data budgets. GitHub Actions runs the command on every pull request. Release staging compacts compiled JavaScript in the npm tarball. The regular build stays readable.

The [package diet decision](/decisions/package-diet-budget/) records the baseline and savings. Earlier decisions cover [infrastructure](/decisions/infrastructure-size-budget/), [compatibility](/decisions/compatibility-size-budget/), [conformance](/decisions/conformance-size-budget/), [PURL aliases](/decisions/purl-alias-size-budget/), [successors](/decisions/successor-data-budget/), and the [lifecycle badge](/decisions/lifecycle-badge-size-budget/).

The published [`@velella/ebb@0.2.2` tarball](https://registry.npmjs.org/@velella/ebb/-/ebb-0.2.2.tgz) measured 781,977 packed bytes, 8,873,195 unpacked bytes, and 404 files. The unpacked size and file count match the [npm registry metadata](https://registry.npmjs.org/@velella%2febb/0.2.2). The tagged release stays within both limits above.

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

The full NuGet cohort ships 793 additional deprecation ranges in the offline registry. The measured candidate contained 672,727 packed npm bytes and 7,170,227 unpacked bytes. Its gzip API index and all-rules response measured 126,811 and 369,051 bytes. Generated site data measured 13,285,359 bytes. The adjusted limits reserve 690,000 packed bytes, 7,300,000 unpacked bytes, 128 KiB for the gzip API index, 40 KiB for the gzip search index, 368 KiB for the gzip all-rules response, and 13 MiB for site data.

The Packagist abandoned-package cohort ships 226 additional offline rules. The measured candidate contained 701,130 packed npm bytes and 7,713,943 unpacked bytes. Its gzip API index and all-rules response measured 147,248 and 402,946 bytes. Generated site data measured 14,691,630 bytes. The adjusted limits reserve 715,000 packed bytes, 7,800,000 unpacked bytes, 152 KiB for the gzip API index, 44 KiB for the gzip search index, 400 KiB for the gzip all-rules response, and 15 MiB for site data.

The runtime coverage cohort (Debian, MariaDB, MongoDB, PostgreSQL, Redis, RHEL and SLES lifecycle rules) raised the gzip all-rules response to 413,111 bytes. The limit for that response is now 417,300 bytes (about 1% headroom, `ebb.staticApiBudgets.allGzip`).

The Wayback archive backfill adds about 900 `archiveUrl` and `archivedAt` fields to the shipped registry. The measured tarball is 717,546 packed bytes and 7,880,053 unpacked bytes. The limits are now 720,000 packed bytes and 7,900,000 unpacked bytes. The gzip all-rules response stays within its limit because `all.json` is written without indentation.

The five reviewed Terraform provider deprecation and removal rules add 719,974 packed bytes and 7,906,496 unpacked bytes. The adjusted limits reserve 725,000 packed bytes and 7,920,000 unpacked bytes.

The 48 archived GitHub Actions and 18 runner retirement rules brought the measured tarball to 735,531 packed bytes and 8,237,450 unpacked bytes. The limits for that cohort were 750,000 packed bytes, 8,500,000 unpacked bytes, `ebb.staticApiBudgets.searchGzip` 46,080 bytes, and `ebb.siteDataBudget` 16,777,216 bytes.

The gaps-to-rules and npm-deprecated-top rule cohorts (#1824, #1825) raised the gzip all-rules response to 447,010 bytes when measured from freshly generated site data. The limit for that response is now 452,000 bytes (about 1% headroom, `ebb.staticApiBudgets.allGzip`). The npm-deprecated-top cohort raised the package limits to 800,000 packed bytes and 9,000,000 unpacked bytes.
