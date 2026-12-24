---
title: Common Lifecycle Enumeration
layout: doc
permalink: /cle/
---

Ebb publishes one [CLE 1.0.0](https://tc54.org/cle/) document per component with an exportable lifecycle event. Look up the PURL under `components` in the [static index](https://velella.sh/ebb/api/v1/index.json). The `cle` entry contains a relative `path` and the SHA-256 digest of the published bytes. For example, PHP's document is [cle/generic/php.json](https://velella.sh/ebb/api/v1/cle/generic/php.json).

The component PURL, version range and UTC calendar date survive the projection. Standard, active and extended support map to `endOfSupport` with separate policy references when a source establishes the program. A policy includes the first source URL. End of life maps to `endOfLife` only when reviewed evidence confirms retirement through the end of distribution and maintenance. An exact same-component successor maps to `supersededBy` when reviewed evidence establishes both supersession and the effective date. Maintainers can declare those two stronger claims with `x-cle.terminal` and `x-cle.supersession`, respectively. See [the full mapping](spec/mapping.md).

CLE lifecycle and supersession events do not accept source or data-version extensions. Use the original component rules for evidence, severity, provenance, migration guidance and usages. Use the static API's [metadata](https://velella.sh/ebb/api/v1/meta.json) for the data version. A component with no expressible event has no CLE entry. Event IDs describe the order within a snapshot. Rebuild consumers' view from each snapshot instead of treating Ebb as an append-only CLE publisher.

## Export the components of an SBOM

The [CLE example](https://github.com/velella-sh/ebb/tree/main/examples/cle) reads a CycloneDX or SPDX file, writes a CLE document for each component that has a CLE event and shows how to consume it. It runs offline with the published package.

## Schema

The checked-in schema is the byte-for-byte [TC54 canonical CLE 1.0.0 document schema](https://tc54.org/schemas/cle/cle-1.0.0.schema.json) for ECMA-428, first edition, published 10 December 2025. Section 6.2 asks the document to identify the schema it uses. Ebb uses the canonical schema's `$id` as `$schema`. The URL in the prose example originally pointed to a GitHub Pages location that returns 404. See [ECMA-428 §6](https://ecma-tc54.github.io/ECMA-428/) and the [TC54 schema index](https://tc54.org/schemas/).

## Importing

Run `node dist/tools/importers/run.js cle` after building to draft rules from the [Apache Maven release catalog](https://release-catalog.apache.org/maven/). The ASF's [catalog documentation](https://github.com/apache/tooling-trusted-releases/blob/main/atr/docs/release-catalog.md#machine-readable-data) describes the feed, and its catalog footer links the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). This adapter uses the catalog's own software ID. An Apache archive event records removal from the ASF’s primary download servers. Copies can remain in the archive and the event establishes no end-of-support date. The adapter accepts Apache's older CLE schema URI and ignores its extra artifact references on `released` events. It validates lifecycle fields against the unmodified TC54 schema. Drafts carry the document URL and the event's JSON Pointer. The importer follows same-origin `next` links, accounts for withdrawals and reports unsupported events and malformed VERS in its notes.
