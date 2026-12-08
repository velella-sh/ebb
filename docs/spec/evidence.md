---
title: Evidence and provenance
description: Authoritative sources, review metadata, and confidence for lifecycle claims.
layout: doc
permalink: /spec/evidence/
---

### ELF-EVIDENCE-01

A rule MUST list at least one evidence source for the claim. Producers SHOULD cite the authoritative publisher when available. Every item MUST supply a non-empty `title`, HTTPS `url` and `accessedAt` calendar day. An `archiveUrl` can identify a preserved HTTPS copy and `archivedAt` can give the day of capture. A `pointer`, when provided, MUST be a non-empty [RFC 6901 JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901.html) beginning with `/`, identifying the evidence within a structured source.

For example, this source on `nodejs.runtime.eol-20` cites the Node.js release schedule and the exact value carrying the date.

```json
{
  "title": "Node.js Release Working Group schedule",
  "url": "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
  "accessedAt": "2026-12-05",
  "archiveUrl": "https://web.archive.org/web/20261031163015/https://raw.githubusercontent.com/nodejs/Release/main/schedule.json",
  "archivedAt": "2026-10-31",
  "pointer": "/v20/end"
}
```

### ELF-EVIDENCE-02

A producer MUST record `observedAt`, `reviewedAt`, `reviewer` and `method`. The observation day states when the evidence was recorded. The review day MUST be on or after the observation day. For newly verified rules, `reviewer` MUST identify the name and version of the automated check set that verified the evidence, such as `ebb-gates@3`. A producer MAY have no human reviewer. Producers MUST record the gate outcomes in `provenance.checks`. Readers MUST accept historical reviewer identities, and producers MAY retain those identities in `reviewers`. If supplied, `reviewers` MUST contain at least one non-empty name.

| Method | Meaning |
| --- | --- |
| `manual` | The rule was curated manually from the cited evidence. |
| `imported` | A tool translated an external source into the rule format. |
| `upstream` | The component's own maintainers published the source lifecycle data. |

`importer` and `importerVersion` are optional non-empty strings that identify the translator and its version. The complete [rule example](https://velella.sh/ebb/spec/rule/#complete-rule) shows an imported record verified by automation.

### ELF-EVIDENCE-03

A consumer SHOULD show the evidence next to the applicable verdict. Identify the source by title, give its URL and access day, and show the review date where available. Use the archived address as a separate preserved reference when supplied. Automated source reachability and rule review record different checks.

The access day belongs to the source entry. The review day belongs to the rule. Producer validation checks those input fields, and a consumer vector checks their presentation together with the verdict.

### ELF-EVIDENCE-04

If present, `confidence` MUST be `confirmed`, `likely` or `tentative`. Derive the level from a single recorded run of the applicable check set.

| Level | Recorded evidence |
| --- | --- |
| `confirmed` | All required checks passed and the claim was established on an authoritative source. |
| `likely` | All required checks passed and the claim was established only on a secondary or index source. |
| `tentative` | The claim is inferred, a non-blocking check failed, or a required check is missing, failed or skipped. |

A failed or skipped required check blocks promotion. The results of earlier runs cannot fill gaps in the current run. Ebb records the authority classification as an additional `claim-on-source` result from `ebb-gates-authority@3` on the same day. A pass records authoritative claim evidence and a skip records a claim established only on secondary evidence.

A supplied `tentative` level MUST have a non-empty `confidenceNote` explaining the gap. A consumer deriving the level for an older record without a written level or a complete gate trail uses `tentative`. Historical records with a written level but no current trail remain readable. A failed replay of a historical rule can retain its original written level with the original reviewer and verification day. Consumers SHOULD present any supplied note alongside the result and distinguish derived confidence from a level supplied by the rule.
