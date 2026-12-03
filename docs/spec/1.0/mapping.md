---
title: Interchange mappings
description: Lifecycle event projections into CLE, OpenEoX, CycloneDX and endoflife.date.
layout: doc
permalink: /spec/1.0/mapping/
---

These mappings are informative. A projection is lossy when a reader cannot reconstruct the original rule from it. Even where a milestone carries the same date, these target fields omit Ebb's rule identity, provenance, confidence and migration guidance. Coverage of ranges, programs, and dates also differs by target. A blank date remains unknown. Evidence for a lifecycle milestone is required before projecting to a target with stricter semantics.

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

[Ebb's CLE snapshot](../../cle.md) retains the PURL, date and VERS from the rule for the events the table covers. It omits symbol-scoped, undated and tentative rules. Terminal retirement and exact same-component supersession require explicit evidence of those boundaries. A `supportId` points at the relevant support program and policy URL. CLE does not provide event fields for Ebb's data version or extra evidence links. [Experimental OpenEoX](../../openeox.md) emits scoped Core records for evidence-backed milestones. It omits symbol-scoped and undated rules. The CycloneDX integration writes the date properties for dated support and life events and retains evidence links. [CycloneDX integration](https://github.com/velella-sh/ebb/blob/main/src/sbom/cyclonedx.ts) · [endoflife.date adapter](https://velella.sh/ebb/endoflife-compat/)

## References

Reviewed on 2 December 2026.

- [ECMA-428, first edition, December 2025, CLE 1.0.0, §§6–7](https://ecma-tc54.github.io/ECMA-428/)
- [OASIS OpenEoX Core Schema 1.0, Committee Specification Draft 01, 13 July 2026, §§5–7](https://docs.oasis-open.org/openeox/eox-core/v1.0/csd01/eox-core-v1.0-csd01.html)
- [CycloneDX 1.7 JSON reference](https://cyclonedx.org/docs/1.7/json/) · [Lifecycle milestone property taxonomy](https://cyclonedx.github.io/cyclonedx-property-taxonomy/cdx/lifecycle.html)
- [endoflife.date public API v1](https://endoflife.date/docs/api/v1/) · [API v1 field changelog](https://github.com/endoflife-date/endoflife.date/blob/master/CHANGELOG_API.md)
