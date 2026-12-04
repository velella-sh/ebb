---
title: SBOM enrichment
description: Add offline lifecycle evidence to CycloneDX and SPDX software bills of materials.
layout: doc
permalink: /sbom/
---

Ebb matches an SBOM component's Package URL and released version against the
active lifecycle dataset. It keeps the original document's components,
relationships, fields and order. Each matching rule contributes a reference
to its Ebb evidence record. Unidentified components are listed in the
summary, and an identified component with no matching rule stays unchanged.

Use the CLI from a release that includes enrichment.

```sh
ebb sbom enrich bom.json --out bom.enriched.json
```

Use `--format cyclonedx` or `--format spdx` to enforce the detected format.
Without `--out`, the enriched document goes to standard output and the
summary goes to standard error. With `--out`, the summary goes to standard
output. The `sbom` and `sbom-output` inputs provide the same operation in the
[Ebb GitHub Action](https://github.com/velella-sh/ebb/tree/main/action#3-enrich-an-sbom).

## Field mapping

The [Lifecycle Format SBOM profile](spec/mapping.md#sbom-lifecycle-profile) defines the enrichment fields for CycloneDX 1.5–1.7 JSON, SPDX 2.3 JSON and SPDX 3.0 JSON-LD. It carries the original source URLs and replacement guidance for each matching rule. The typed date fields use confirmed calendar-day milestones. Other matches still carry their rule evidence.

| Format | Package identity | Lifecycle data |
| --- | --- | --- |
| CycloneDX 1.5–1.7 JSON | `purl` and `version`, with a versioned PURL as fallback | Official `cdx:lifecycle:milestone` dates, `ebb:lifecycle:` properties, and external references of type `evidence`. |
| SPDX 2.3 JSON | `PACKAGE-MANAGER` external reference of type `purl` and `versionInfo` | Package `validUntilDate`, rule references of type `LocationRef-ebb-lifecycle`, and package annotations. |
| SPDX 3.0 JSON-LD | Inline `software_Package` in the standard compacted graph, with `software_packageUrl` or a `packageUrl` external identifier and `software_packageVersion` | Package `validUntilTime` and `supportLevel`, rule references, and an `Annotation` node referring to the package. |

SPDX date fields serialize the Ebb calendar day at UTC midnight. Re-running enrichment refreshes Ebb's previous fields and preserves fields supplied by the SBOM producer.

The summary counts `checked` components and `enriched` components with
matching rules. The `notIdentified` list contains component names when the
PURL or version is missing, invalid or inconsistent. The CLI works offline
and does not expand remote JSON-LD contexts. Enrichment changes the document
bytes, so regenerate any signature that covers those bytes.

## CycloneDX compatibility

The test suite validates both the original and enriched CycloneDX 1.6 and
1.7 fixtures with the official schemas, copied byte-for-byte from the
[1.6 schema release](https://github.com/CycloneDX/specification/tree/1.6/schema)
and [1.7 schema release](https://github.com/CycloneDX/specification/tree/1.7/schema)
on 2026-11-28 along with their referenced schemas. The fixtures were
generated from a public two-dependency npm lockfile using
[CycloneDX npm 7.0.1](https://github.com/CycloneDX/cyclonedx-node-npm/releases/tag/v7.0.1)
in reproducible mode.

The [CycloneDX example](https://github.com/velella-sh/ebb/tree/main/examples/cyclonedx)
can also write an enriched SBOM.

### Verified Dependency-Track import

In a local Dependency-Track 4.13.6 instance, the enriched CycloneDX 1.6
fixture imported 14 components. In the fixture project, open
**Components → vue 2.7.16 → View Details → Properties**. The row in group
`cdx` shows `lifecycle:milestone:endOfLife` with value `2023-12-31`.
The imported component also carries the Ebb rule URL as an external
evidence reference. The value is imported SBOM metadata.

![Dependency-Track Component Properties displaying Vue's imported end-of-life date](assets/sbom/dependency-track-4.13.6.png)
