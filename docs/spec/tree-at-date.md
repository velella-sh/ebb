---
title: Dependency trees at a date
description: Offline resolution rules for npm, PyPI and crates.io.
layout: doc
permalink: /spec/tree-at-date/
---

`resolveTreeAtDate(graph, purl, { asOf, range, pythonEnvironment })` walks a verified
[historical dependency graph](dependency-graph.md#historical-releases) in Node.js, browsers and workers. Pass a versionless
package URL. The optional root range uses the registry's version syntax. With identical graph
bytes and arguments, the result is identical. Data releases publish it as
`ebb-dependency-history-<version>.idx`. The inclusive cutoff is a UTC calendar day.

Each edge independently selects the highest matching version published on or before that day.
Ties use the registry version string in descending ASCII order. Yanked releases in the snapshot
are excluded. The tree keeps independent branches and stops a cycle when the selected package
and version already occur on that path. The result is a snapshot-based projection. Installer
deduplication, backtracking, lockfiles, platform-specific artifacts, and the historical timing
of yanks are outside its scope.

| Registry | Resolved | Reported limits |
| --- | --- | --- |
| npm | Runtime dependencies, SemVer ranges with wildcards, caret, tilde, hyphen, comparison and OR | Optional and peer dependencies, tags, aliases and non-registry references |
| PyPI | PEP 440 specifiers; PEP 508 marker conditions over explicit environment values | Extras, direct references and missing marker inputs. The crawl has requirements for selected releases and can report missing requirements for older releases. |
| crates.io | Cargo comparators and normal dependencies with the crate's default features | Inactive optional dependencies, target-specific dependencies, requested non-default feature sets, and feature expressions outside the supported subset |

The graph covers the release crawl's package cohort. Legacy graphs and crawl records can lack
historical requirements or dated releases. Selected versions with missing requirements are
returned as leaves with an issue. Missing packages, unsatisfied constraints, unsupported
requirements, unevaluable markers, cycles and traversal limits also appear in `issues`.
Dependencies whose supported markers evaluate to false are inapplicable. Markers support
parentheses, `and`, `or`, `in`, `not in`, string equality and inequality, and PEP 440
comparisons for Python and implementation version fields. Python prereleases are considered
when explicitly allowed or when no matching final release is available. Cargo's default
features can activate optional dependencies directly or through local feature groups.
Explicit feature requests and target selectors are reported. Development and build
dependencies are outside the runtime tree. No package is downloaded or executed by the reader.

Traversal is depth first. Declared requirements and notices are sorted by name and text.
The root is depth zero. Defaults are 32 levels, 1,000 selected nodes, and 5,000 attempted
requirements. The caller can lower these limits. The resolver returns the explored portion and
records the reason at the first stopped edge when the requirement budget is exhausted.

```ts
import { openDependencyGraph, resolveTreeAtDate } from "@velella/ebb/browser";

export async function dependenciesAt(blob: Blob) {
  const graph = await openDependencyGraph({
    size: blob.size,
    async read(offset, length) {
      return new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer());
    },
  });
  return resolveTreeAtDate(graph, "pkg:pypi/example", {
    asOf: "2026-01-15",
    pythonEnvironment: { python_version: "3.12", sys_platform: "linux" },
  });
}
```

## First clean version

`findFirstCleanVersion(graph, purl, { dependency, asOf, pythonEnvironment })` reports the first
release of a package whose runtime tree no longer brings in a dependency, directly or
transitively. Both identifiers are versionless package URLs of the same registry. It walks the
final releases published on or before `asOf` in version order, and resolves each tree with the
rules above at `asOf`. Prereleases and yanked releases are not walked.

Each release is `present`, `absent`, or `unknown`. A release is `unknown` when the dependency was
not found and the tree has an omission that could hide it. Optional, peer and target-specific
declarations, and extra-only markers, are outside the runtime tree and count only when they name
the dependency. `firstClean` is the first `absent` release after a `present` one, and
`reintroduced` lists the later releases where the dependency came back.

| Status | Meaning |
| --- | --- |
| `dropped` | `firstClean` is the first clean release |
| `unverified` | `firstClean` is clean, but an earlier release is `unknown` |
| `never-dropped` | No release after the ones that brought it in is clean |
| `never-present` | No walked release brought it in |
| `unknown` | The records cannot decide; `reason` says why when nothing could be walked |

The MCP tool `first_clean_version` takes the same query and the path of a verified history file.

See the registry specifications for [npm ranges](https://github.com/npm/node-semver#ranges),
[Python dependency specifiers](https://packaging.python.org/en/latest/specifications/dependency-specifiers/),
and [Cargo requirements](https://docs.rs/semver/latest/semver/struct.VersionReq.html).
