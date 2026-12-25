---
title: Interchange mappings
description: Lifecycle projections into CLE, OpenEoX and endoflife.date, and the SBOM lifecycle profile for CycloneDX and SPDX.
layout: doc
permalink: /spec/mapping/
---

The interchange table is informative. The optional SBOM lifecycle profile below defines its wire fields. A projection is lossy when a reader cannot reconstruct the original rule from it. Even where a milestone carries the same date, these target fields omit Ebb's rule identity, provenance, confidence and migration guidance. Coverage of ranges, programs, and dates also differs by target. A blank date remains unknown. Evidence for a lifecycle milestone is required before projecting to a target with stricter semantics.

| Ebb event | CLE 1.0.0 | OpenEoX Core 1.0 CSD01 | CycloneDX 1.7 milestone | endoflife.date API v1 |
| --- | --- | --- | --- | --- |
| `deprecated` | Lossy, omitted. Deprecation alone does not establish `endOfDevelopment`. | Lossy, omitted. Core has no deprecation field. | Lossy, no equivalent milestone. | Lossy, omitted. |
| `end-of-support` | Lossy, `endOfSupport` with a `supportId` for the relevant program when dated. | Lossy, `end_of_security_support` if the source specifically establishes that boundary. | Lossy, `endOfSupport` if all manufacturer support ceases or `endOfGuaranteedSupport` if the source specifically establishes the end of guaranteed support. | Lossy, Ebb's adapter projects standard support to `isEol` and `eolFrom`; the original phase is lost. |
| `end-of-life` | Lossy, `endOfLife` if the evidence supports CLE's terminal boundary, including the end of distribution. | Lossy, `end_of_life` when all vendor support ends. | Lossy, `endOfLife` when the evidence establishes the taxonomy's end-of-sale and notification milestone. | Lossy, `isEol` and `eolFrom` for an identified release line. |
| `removed` | Lossy, omitted. Removing a feature or API does not establish `endOfDistribution` for the component. | Lossy, omitted. A feature removal does not establish a product milestone. | Lossy, no equivalent milestone. | Lossy, omitted. The `isDiscontinued` product state does not describe removal of a usage. |
| `scheduled-end-of-life` | Lossy, a future `endOfLife` when the terminal boundary is evidenced. The date carries timing and the event type drops the scheduled distinction. | Lossy, a future `end_of_life` when all vendor support will end. | Lossy, a future `endOfLife` when the stricter taxonomy meaning is evidenced. | Lossy, `eolFrom` preserves the announced date and `isEol` flips by evaluation day. |
| `end-of-active-support` | Lossy, `endOfSupport` with an identified active program where its definition is supported. | Lossy, omitted unless the source independently establishes `end_of_security_support`. | Lossy, `endOfGuaranteedSupport` only when the evidence establishes the end of the manufacturer’s guaranteed program. | Lossy, `isEoas` and `eoasFrom` for an identified release line. |
| `end-of-extended-support` | Lossy, `endOfSupport` with an identified extended program where its definition is supported. | Lossy, `end_of_security_support` for confirmed security support or `end_of_life` for the end of all vendor support. | Lossy, `endOfSupport` only if all manufacturer support ends. The extended program distinction is lost. | Lossy, `isEoes` and `eoesFrom` for an identified release line. |

CLE's `supersededBy` applies to a version of the same component, supplies one exact `supersededByVersion`, and describes explicitly evidenced supersession. An Ebb `successor` can point to another PURL or a range. For example, `pkg:npm/sass` as a successor to `pkg:npm/node-sass` has no faithful `supersededBy` projection. [CLE §7.7](https://ecma-tc54.github.io/ECMA-428/)

[Ebb's CLE snapshot](../cle.md) retains the PURL, date and VERS from the rule for the events the table covers. It omits symbol-scoped, undated and tentative rules. Terminal retirement and exact same-component supersession require explicit evidence of those boundaries. A `supportId` points at the relevant support program and policy URL. CLE does not provide event fields for Ebb's data version or extra evidence links. [Experimental OpenEoX](../openeox.md) emits scoped Core records for evidence-backed milestones. It omits symbol-scoped and undated rules. [The SBOM profile](#sbom-lifecycle-profile) defines the narrower set of dates and evidence fields Ebb writes during SBOM enrichment. [endoflife.date adapter](https://velella.sh/ebb/endoflife-compat/)

## SBOM lifecycle profile

### ELF-SBOM-01

An enricher MUST preserve unrelated SBOM fields and match the component's PURL and release against the active lifecycle rules. Write one rule record per match, in match order. Repeat enrichment replaces profile-owned values, keeps other producer values and retains the annotation timestamp when its payload is identical. If a standard date field already has a producer value, keep it.

The typed milestone fields below use only confirmed calendar-day dates for `end-of-life`, `scheduled-end-of-life`, and `end-of-support`. Use the level stated in the rule when present, preserving already published milestones during verification backfills. When several rules would populate the same field, use the first applicable match.

### ELF-SBOM-02

Each record carries the stable rule ID, the Ebb event, the rule snapshot URL and each distinct original source URL in source order. The rule snapshot URL is `https://velella.sh/ebb/api/v1/rules/<encoded-rule-id>.json`. A confirmed, day-precision rule date may also appear in the evidence record, including for events with no standard date field.

A rule with replacement guidance adds a `replacement` object containing `text` if the legacy recommendation exists and `targets` if the rule provides structured replacements. Each target retains the rule's `purl`, `name`, `kind`, and any `vers` and `note`.

### ELF-SBOM-03

For CycloneDX 1.3–1.7 JSON, write the following component properties and external references:

| Field | Value |
| --- | --- |
| `properties[].name` = `cdx:lifecycle:milestone:endOfLife` | `value` is the published UTC calendar day `YYYY-MM-DD` for end of life or scheduled end of life. |
| `properties[].name` = `cdx:lifecycle:milestone:endOfSupport` | `value` is the published UTC calendar day for end of support. |
| `properties[].name` = `ebb:lifecycle:ruleId` | `value` is the plain rule ID. |
| `properties[].name` = `ebb:lifecycle:evidenceUrl` | `value` is a JSON string containing `{"ruleId":"…","url":"…"}`, one property per source URL per rule. |
| `properties[].name` = `ebb:lifecycle:replacement` | `value` is a JSON string containing `ruleId` and the available `text` and `targets` fields. |
| `externalReferences[]` | `type` is `documentation` in 1.3–1.4 and `evidence` in 1.5–1.7. Set `url` to the rule snapshot URL or an original source URL. The rule reference's `comment` records the event and any confirmed day. Source references use the comment `Ebb lifecycle source`. |

For a rule reference, the comment begins with `Ebb lifecycle: <event>`. A day, when present, is appended as ` (<YYYY-MM-DD>)`. Ebb appends `; Ebb fields: <name>=<date>` for a standard property it wrote and `; ebb:lifecycle:properties <json>` for project properties it wrote. The latter is a JSON array of `{ "name": "...", "value": "..." }` objects. These suffixes let a refresh remove the previously written values.

### ELF-SBOM-04

For SPDX 2.3 JSON, write the package's `validUntilDate` as `YYYY-MM-DDT00:00:00Z` for the first applicable support or life milestone. Keep the existing `externalRefs[]` rule reference with `referenceCategory: "OTHER"`, `referenceType: "LocationRef-ebb-lifecycle"` and the rule snapshot URL in `referenceLocator`. Its `comment` begins with the event and optional day in the CycloneDX rule-reference format and records any date written as `; Ebb fields: validUntilDate=<timestamp>`.

Each match also adds a package `annotations[]` object with `annotationType: "OTHER"`, `annotator: "Organization: Ebb"`, a UTC `annotationDate` with second precision, and a `comment` containing this JSON object as a string:

```json
{
  "profile": "ebb:lifecycle:",
  "ruleId": "npm.package.example.eol",
  "event": "end-of-life",
  "ruleUrl": "https://velella.sh/ebb/api/v1/rules/npm.package.example.eol.json",
  "evidenceUrls": ["https://example.test/announcement"],
  "date": "2025-03-01",
  "replacement": { "text": "replacement-package" }
}
```

The `date` and `replacement` members are optional and follow ELF-SBOM-02.

### ELF-SBOM-05

For SPDX 3.0.1 JSON-LD, write `validUntilTime` as `YYYY-MM-DDT00:00:00Z` and, when also absent, `supportLevel: ["endOfSupport"]` on the package for its first applicable support or life milestone. The same fields can be used with the 3.0.0 context.

Keep the package's `externalRef[]` rule reference with `type: "ExternalRef"`, one `locator` containing the rule snapshot URL, `externalRefType: "eolNotice"` for end of life and scheduled end of life, and `"other"` for other events. The rule reference uses the same comment format as SPDX 2.3. Its ownership suffix lists any written `validUntilTime=<timestamp>` and `supportLevel=endOfSupport`, comma-separated when both were written.

Each match adds a graph node with `type: "Annotation"`, `annotationType: "other"`, `contentType: "application/json"` and `subject` equal to the package's `spdxId`. The string `statement` carries the same JSON object as the SPDX 2.3 `comment`. The annotation `spdxId` takes the form `urn:ebb:lifecycle:annotation:<encoded-subject>:<encoded-rule-id>`.

Each annotation has inline `creationInfo` with `type: "CreationInfo"`, the document context's `specVersion`, the UTC `created` timestamp at second precision and `createdBy: ["urn:ebb:lifecycle:annotator"]`. The emitter supplies the graph node `{ "type": "SoftwareAgent", "spdxId": "urn:ebb:lifecycle:annotator", "name": "Ebb" }` with the same creation info fields when it is absent. A compact standalone package may be moved into the top-level `@graph` alongside the new nodes. When a document has an explicit `element` collection, include the IDs of annotations added for its package members and their annotator. Remove references to replaced annotations that no longer exist.

### ELF-SBOM-06

An enricher that writes predictions MUST store each component's [prediction](../formats/prediction.v1.md) object unchanged. A reader MUST ignore prediction fields it cannot parse. A prediction never replaces or alters the records of ELF-SBOM-02. Repeat enrichment replaces profile-owned prediction fields, removes one that no longer applies, keeps other producer values and retains the annotation timestamp when its payload is identical.

- CycloneDX 1.3–1.7: a component property with `name: "ebb:lifecycle:prediction"` and `value` set to the JSON text of the prediction.
- SPDX 2.3: a package annotation with `annotationType: "OTHER"`, `annotator: "Organization: Ebb"` and a `comment` containing `{"profile":"ebb:lifecycle:prediction","prediction":<prediction>}` as JSON text.
- SPDX 3.0.1: an `Annotation` node in the format of ELF-SBOM-05 whose `spdxId` is `urn:ebb:lifecycle:prediction:<encoded-subject>` and whose `statement` is the SPDX 2.3 comment text.

### ELF-SBOM-07

An enricher MUST store each [maintenance observation](component-data.md#elf-component-05) that applies to a component unchanged. An observation MUST NOT write a lifecycle milestone, date, support level or rule reference. Repeat enrichment replaces profile-owned observation fields, removes those that no longer apply, keeps other producer values and retains the annotation timestamp when its payload is identical.

- CycloneDX 1.3–1.7: one component property per observation with `name: "ebb:lifecycle:unmaintained"` and `value` set to the JSON text of the observation.
- SPDX 2.3: one package annotation per observation with `annotationType: "OTHER"`, `annotator: "Organization: Ebb"` and a `comment` containing `{"profile":"ebb:lifecycle:unmaintained","evidence":<observation>}` as JSON text.
- SPDX 3.0.1: an `Annotation` node in the format of ELF-SBOM-05 whose `spdxId` is `urn:ebb:lifecycle:unmaintained:<encoded-subject>:<kind>:<encoded-source-url>` and whose `statement` is the SPDX 2.3 comment text.

## References

Reviewed on 2 December 2026.

- [ECMA-428, first edition, December 2025, CLE 1.0.0, §§6–7](https://ecma-tc54.github.io/ECMA-428/)
- [OASIS OpenEoX Core Schema 1.0, Committee Specification Draft 01, 13 July 2026, §§5–7](https://docs.oasis-open.org/openeox/eox-core/v1.0/csd01/eox-core-v1.0-csd01.html)
- [CycloneDX 1.7 JSON reference](https://cyclonedx.org/docs/1.7/json/) · [Lifecycle milestone property taxonomy](https://cyclonedx.github.io/cyclonedx-property-taxonomy/cdx/lifecycle.html)
- [SPDX 2.3.1 annotations](https://spdx.github.io/spdx-spec/v2.3.1/annotations/) · [SPDX 3.0.1 Annotation model](https://spdx.github.io/spdx-spec/v3.0.1/model/Core/Classes/Annotation/)
- [endoflife.date public API v1](https://endoflife.date/docs/api/v1/) · [API v1 field changelog](https://github.com/endoflife-date/endoflife.date/blob/master/CHANGELOG_API.md)
