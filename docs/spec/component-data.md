---
title: Component data profiles
description: Optional runtime compatibility, upgrade evidence and image variant data.
layout: doc
permalink: /spec/component-data/
---

### ELF-COMPONENT-01

Core conformance MAY omit all three component data profiles. A consumer that claims a profile MUST retain its subject, range and source evidence when reporting a result. Compatibility evidence answers a relationship question. Lifecycle rules answer whether an event affects a given version.

For compatibility, the result retains the framework or tool's `subject` and `subjectVers`, the applicable runtime's range in `requires`, and the evidence in `source`.

## Runtime support

### ELF-COMPONENT-02

A runtime support profile MUST identify both the framework release range and the runtime range covered by each row. In `ebb.compat.v1`, the document carries `schemaVersion` and `rows`, with an optional `$schema`. Each row identifies the versionless framework PURL in `subject`, its VERS range in `subjectVers`, and one or more `requires` entries with `purl` and `vers`. The `kind` is `documented` or `declared`. The `source` has a URL, title and access date. An optional `note` can qualify coverage.

The documented Django row for `vers:pypi/>=5.1.3|<5.2` requires `pkg:generic/python` in `vers:pypi/>=3.10|<3.14` and links the installation FAQ. Documented rows take precedence over package metadata where both cover the same query. [Compatibility table format](https://velella.sh/ebb/formats/compat.v1/) · [Registry example](https://github.com/velella-sh/ebb/blob/main/registry/tables/runtime-support.compat.json)

## Upgrade evidence

### ELF-COMPONENT-03

A build-tool constraint MUST use the same compatibility row shape as runtime support. A removed API MUST use a rule with the affected host PURL and VERS, `event: "removed"`, a matching `usage` object for the API, and upstream evidence. A consumer MUST restrict the API claim to the represented use.

When a removal rule refers to one symbol, a package-level query for the host version still evaluates the package's own rules. A usage-level query can report the symbol's removal.

The compatibility format gives an Android Gradle Plugin 8.5 example with a minimum Gradle version of 8.7. The registry currently illustrates removal through `nodejs.symbol.util.isstring`, which records a call to `util.isString` for Node.js versions in `vers:semver/>=23.0.0`. The build-tool table and selected JDK, Go and .NET removals are tracked as dataset coverage work. [Build-tool example](https://velella.sh/ebb/formats/compat.v1/#examples) · [Registry example](https://github.com/velella-sh/ebb/blob/main/registry/nodejs.json) · [Upgrade coverage](https://github.com/velella-sh/ebb/issues/656)

## Image variants

### ELF-COMPONENT-04

An image-variant lookup MUST use the exact `imagePurl` and `tag`. An exact digest lookup additionally requires an entry in `digests` with that digest and its evidence URL. Unresolved or conflicting tags yield unknown coverage.

An `ebb.image-variants.v1` document has `schemaVersion`, `rows` and an optional `snapshot` recording the upstream commit, access date and library file hashes. Each row has `imagePurl`, `tag`, `sharedTags`, `architectures`, `baseOs` (`family`, `version`, `codename` and `purl`), and `source` (`repository`, `commit` and `path`). For a row verified against a publisher registry, `source.url` identifies the public evidence and the other source fields identify its archived response. The related `ebb.codenames.v1` table associates a `family` and `codename` with its `version` and source.

The registry row for `pkg:docker/library/node` and tag `22` identifies Debian 12 (`bookworm`) at the recorded Docker Official Images commit. Its `baseOs.purl` and `baseOs.version` can be used to look up relevant lifecycle rules. [Image variants and codenames formats](https://velella.sh/ebb/formats/image-variants-v1/) · [Registry example](https://github.com/velella-sh/ebb/blob/main/registry/tables/image-variants.json)

## Release history

The optional `ebb.release-history.v1` profile records published release lines with their product identities and source evidence. A row can include the highest stable version seen in an archived line and a documented command for querying the installed version. Lifecycle rules supply support events and dates. [Release history format](https://velella.sh/ebb/formats/release-history/)

## Maintenance evidence

### ELF-COMPONENT-05

An optional `unmaintained` array on a registry contains package-wide observations. Each row has one canonical, versionless `purl` and a nonempty `evidence` array. A rule can supply the same observations under `unmaintainedEvidence` for versions in its range. A reader claiming the `unmaintained` profile MUST retain the signal kind, confidence, UTC `observedAt` day and authoritative `source` on each observation. The source includes a URL, title and access day.

| Kind | Meaning | Confidence |
| --- | --- | --- |
| `repository-archived` | The identified source host marks the repository archived. | `confirmed` |
| `registry-abandoned` | The registry publishes an explicit abandonment marker, including PyPI's archived project status. | `confirmed` |
| `publication-inactive` | The observed interval since a package's latest publication reached a declared threshold. | `low` |

### ELF-COMPONENT-06

A producer of `publication-inactive` MUST supply `lastPublishedAt` from publication metadata and a positive integer `thresholdDays`. The difference in UTC calendar days at `observedAt` must meet or exceed that threshold. Ebb's initial sampling policy uses 730 days. Updates, commits, downloads, version numbers and catalog entries cannot supply a publication timestamp. A later query does not extend an earlier observation.

### ELF-COMPONENT-07

A consumer MUST keep maintenance evidence independent of the lifecycle verdict, retain concurrent kinds, and omit observations made after a supplied `asOf` day. Inactivity alone leaves lifecycle rules and events empty. Omit `unmaintainedEvidence` when no observation qualifies. An absent signal makes no assertion about maintenance. A consumer that presents an observation MUST carry its kind, confidence and `observedAt` day and MUST NOT describe it as end of life.

Machine-readable output, such as JSON results and MCP tool results, carries the observation objects unchanged under `unmaintainedEvidence`. [ELF-SBOM-07](mapping.md#elf-sbom-07) places the same objects in an SBOM. Ebb's text and Markdown output writes one line per observation, followed by the source URL:

| Kind | Line |
| --- | --- |
| `repository-archived` | `Maintenance signal: repository is archived (confirmed confidence, observed <observedAt>) <url>` |
| `registry-abandoned` | `Maintenance signal: registry marks the package abandoned (confirmed confidence, observed <observedAt>) <url>` |
| `publication-inactive` | `Maintenance signal: no publication since <lastPublishedAt> (low confidence, observed <observedAt>) <url>` |

[Registry source matrix and initial coverage](/unmaintained-evidence/)
