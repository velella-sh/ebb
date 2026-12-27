---
title: SBOM enrichment
description: Read components from, check, and add offline lifecycle evidence and predictions to CycloneDX and SPDX software bills of materials.
layout: doc
permalink: /sbom/
---

Ebb matches an SBOM component's Package URL or reviewed CPE and released version against the
active lifecycle dataset. It keeps the original document's components,
relationships, fields and order. Each matching rule contributes a reference
to its Ebb evidence record. Unidentified components are listed in the
summary, and an identified component with no matching rule or [maintenance signal](#maintenance-signals) stays unchanged.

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

The [Lifecycle Format SBOM profile](spec/mapping.md#sbom-lifecycle-profile) defines the enrichment fields for CycloneDX 1.3–1.7 JSON, SPDX 2.3 JSON and SPDX 3.0 JSON-LD. It carries the original source URLs and replacement guidance for each matching rule. The typed date fields use confirmed calendar-day milestones. Other matches still carry their rule evidence.

| Format | Package identity | Lifecycle data |
| --- | --- | --- |
| CycloneDX 1.3–1.7 JSON | `purl` and `version`, with a versioned PURL as fallback | Official `cdx:lifecycle:milestone` dates, `ebb:lifecycle:` properties, and external references of type `documentation` in 1.3–1.4 and `evidence` in 1.5–1.7. |
| SPDX 2.3 JSON | `PACKAGE-MANAGER` external reference of type `purl` and `versionInfo` | Package `validUntilDate`, rule references of type `LocationRef-ebb-lifecycle`, and package annotations. |
| SPDX 3.0 JSON-LD | Compact top-level `software_Package` or a package in a compacted graph, with `software_packageUrl` or a `packageUrl` external identifier and `software_packageVersion` | Package `validUntilTime` and `supportLevel`, rule references, and an `Annotation` node referring to the package. |

When a component has no PURL, enrichment uses its [CPE 2.3 identifier](identifiers.md#cpe-23-input).
CycloneDX uses `cpe`. SPDX 2.3 uses a `SECURITY` reference of type `cpe23Type`.
SPDX 3.0 uses an `externalIdentifier` of type `cpe23`. A concrete CPE version
can supply the release when the SBOM omits it. Unknown or invalid CPEs and
conflicting resolved identities or releases need a usable PURL to receive
enrichment. Enrichment preserves the original identifiers.

A standalone compact SPDX 3 package is placed in an `@graph` when enrichment adds annotations. For an SPDX document with an explicit `element` collection, Ebb adds references to the annotations for its packages and their annotator.

SPDX date fields serialize the Ebb calendar day at UTC midnight. Re-running enrichment refreshes Ebb's previous fields and preserves fields supplied by the SBOM producer.

The summary counts `checked` components and `enriched` components with
matching rules. The `notIdentified` list contains component names when the
PURL or version is missing, invalid or inconsistent. The CLI works offline
and does not expand remote JSON-LD contexts. Enrichment changes the document
bytes, so regenerate any signature that covers those bytes.

CycloneDX 1.2 can be [read and checked](#read-and-check-an-sbom) but not enriched, because its components have no `properties`.

## Use a caller-owned dataset

`enrichSbom` is available from `@velella/ebb/sbom`. Pass an offline `createEbb` instance based on the verified registries you want to use, including any historical formats your reader has already adapted in memory. Load the ecosystems needed by the SBOM. The instance supplies all matching rules and evidence for this call. This example scopes enrichment to the packaged Node.js registry.

```ts
import { createEbb } from "@velella/ebb/create";
import { data as nodejsRegistry } from "@velella/ebb/data/ecosystems/nodejs";
import { enrichSbom } from "@velella/ebb/sbom";

const input = {
  bomFormat: "CycloneDX",
  specVersion: "1.6",
  version: 1,
  components: [{ type: "application", name: "Node.js", purl: "pkg:generic/nodejs@20.0.0" }],
};
const ebb = createEbb({ ecosystems: [nodejsRegistry] });
const { summary } = enrichSbom(input, "cyclonedx", undefined, { ebb });
console.log(summary);
```

The CLI and calls without this option use Ebb's active dataset.

## Maintenance signals

A component with [maintenance evidence](unmaintained-evidence.md) also carries each observation: an `ebb:lifecycle:unmaintained` property in CycloneDX, or an annotation in SPDX. A component needs no matching rule for this. Observations never write a lifecycle date or support level. [ELF-SBOM-07](spec/mapping.md#elf-sbom-07) defines the fields.

## Lifecycle predictions

Predictions are planning estimates, separate from the authoritative evidence above. Pass `--predictions` to the CLI or `{ predictions: true }` to `enrichSbom` to write the [prediction](formats/prediction.v1.md) for each component whose release falls in a predicted line. A prediction never changes a lifecycle verdict. Without the option, enrichment leaves existing prediction fields untouched. With it, each run replaces the previous prediction and removes one that no longer applies. Predictions come from the packaged table, so a caller-owned `ebb` instance receives none.

| Format | Where the prediction is stored |
| --- | --- |
| CycloneDX 1.3–1.7 JSON | A component property named `ebb:lifecycle:prediction` whose value is the prediction JSON. |
| SPDX 2.3 JSON | A package annotation by `Organization: Ebb` with `annotationType: "OTHER"` and a `comment` of `{"profile":"ebb:lifecycle:prediction","prediction":{…}}`. |
| SPDX 3.0 JSON-LD | An `Annotation` node with `spdxId` `urn:ebb:lifecycle:prediction:<encoded-subject>` whose `statement` is the same JSON text. |

[ELF-SBOM-06](spec/mapping.md#elf-sbom-06) defines these fields.

## Read and check an SBOM

`readSbom` and `checkSbom` are also available from `@velella/ebb/sbom`. They read CycloneDX 1.2–1.7 JSON, SPDX 2.3 JSON and SPDX 3.0 JSON-LD from a parsed object or JSON text. They never change the document.

```ts
import { checkSbom, readSbom } from "@velella/ebb/sbom";

const bom = {
  bomFormat: "CycloneDX",
  specVersion: "1.6",
  version: 1,
  components: [{ type: "library", name: "CPython", purl: "pkg:generic/python@3.10.14" }],
};

const { components } = readSbom(bom);
// { name, purl, version, id, pointer, purlPointer, versionPointer, predictions }

const { components: checked, summary, unidentified } = checkSbom(bom);
for (const { component, result } of checked) {
  console.log(component.pointer, result?.status);
}
```

Each component carries RFC 6901 JSON Pointers: `pointer` for the component object, `purlPointer` for its Package URL and `versionPointer` for a declared version. The empty pointer is a compact SPDX 3 document that is itself a package. A version that appears only inside the Package URL has no `versionPointer`. Components come in document order. For CycloneDX that is `metadata.component`, then `components` with nested `components` and `pedigree` entries after their parents. Components with no Package URL are included.

`checkSbom` passes each identifiable component to `checkAll` and keeps the result on its component. `purl` and `release` give the canonical Package URL and the release that were checked, and `prediction` the packaged estimate when one applies. A component whose Package URL or version is missing, invalid or inconsistent is listed in `unidentified` and has no `result`. `summary` counts the checked components only. Pass `{ ebb }` with an offline `createEbb` instance to check against your own dataset. Predictions are omitted for it.

XML (CycloneDX XML, SPDX RDF/XML) and SPDX tag-value are not read. Both are rejected with an error that names the format. Convert them to JSON first.

## CycloneDX compatibility

The suite also validates enrichment and refresh of CycloneDX 1.3 and 1.4 inputs offline against the official [1.3 schema](https://cyclonedx.org/schema/bom-1.3.schema.json) and [1.4 schema](https://cyclonedx.org/schema/bom-1.4.schema.json).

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
