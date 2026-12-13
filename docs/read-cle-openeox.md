---
title: Reading CLE and OpenEoX
description: Read publisher CLE and OpenEoX documents into lifecycle rules and match them with the check() result shape.
layout: doc
permalink: /read-cle-openeox/
---

`@velella/ebb/cle` exports `readCle()` and `@velella/ebb/openeox` exports `readOpenEox()`. Both are offline. Pass a parsed object, JSON text or bytes, and the HTTPS URL the document came from. That URL becomes the evidence of every rule. `asOf` (a UTC day, default today) separates past from future dates.

```ts
import { readCle } from "@velella/ebb/cle";

const text = JSON.stringify({
  $schema: "https://tc54.org/schemas/cle/cle-1.0.0.schema.json",
  identifier: "pkg:npm/example",
  updatedAt: "2025-03-01T00:00:00Z",
  events: [
    {
      id: 1,
      type: "endOfLife",
      effective: "2025-02-01T00:00:00Z",
      published: "2025-01-01T00:00:00Z",
      versions: [{ range: "vers:npm/>=1.0.0|<2.0.0" }],
    },
  ],
});
const read = readCle(text, { source: "https://example.org/cle.json", asOf: "2026-12-01" });
read.rules; // normalized lifecycle rules
read.check("pkg:npm/example", "1.5.0"); // same result shape as check()
```

The result carries `identifiers`, `updatedAt`, `rules`, `skipped`, `check()` and `checkAll()`. `check` and `checkAll` use this document's rules only. `readCle` also returns `next` and `index` when the page has them. It reads one page and never fetches the next.

## Validation

The document is validated before any rule exists. An invalid document throws `LifecycleDocumentError` (code `data-unavailable`) whose `issues` list every problem as `{ pointer, message }`, with an RFC 6901 pointer into the input. Unparseable VERS ranges and other registry problems are reported at the range. Nothing partial is returned.

## CLE 1.0.0 mapping

| Event | Rule |
| --- | --- |
| `endOfLife` | `end-of-life`, or `scheduled-end-of-life` when the date is after `asOf`. Carries `x-cle.terminal`. |
| `endOfSupport` | `end-of-support`, or `end-of-active-support` / `end-of-extended-support` for Ebb's `ebb-active` and `ebb-extended` programs. The `supportId` must be defined in `definitions.support`; its policy URL becomes a second source. A plain `endOfSupport` after `asOf` is skipped. |
| `withdrawn` | Removes the named earlier event. |
| `released`, `endOfDevelopment`, `endOfDistribution`, `endOfMarketing`, `supersededBy`, `componentRenamed` | No rule. Listed in `skipped`. |

Each identifier and each range yields one rule. Event IDs must descend without repeats.

## OpenEoX mapping

`readOpenEox` reads the [experimental Ebb envelope](openeox.md): `identifier` and `records[]` of `{ vers, core }`. `end_of_life` becomes `end-of-life` or `scheduled-end-of-life`. `end_of_security_support` becomes `end-of-support` once its date has passed. `tba` and booleans carry no date and produce no rule. A security date later than `end_of_life` is invalid.
