---
title: Version matching and historical evaluation
description: Component identity, VERS containment and precise coverage results.
layout: doc
permalink: /spec/matching/
---

### ELF-MATCH-01

A consumer MUST compare canonical component identities according to the [Package URL specification](https://github.com/package-url/purl-spec). For lifecycle matching, retain the PURL type, namespace and name. Ignore the version, all qualifiers, and subpath for the identity comparison. Evaluate the version separately. For example, `pkg:npm/left-pad@1.3.0?repository_url=https%3A%2F%2Fregistry.npmjs.org#src` has the same component identity as `pkg:npm/left-pad`.

For example, Ebb retains the case of a generic name and its namespace. Under its [generic identity policy](https://velella.sh/ebb/identifiers/#stable-generic-identities), `pkg:generic/kubernetes/extensions/Ingress` differs from the same Kind in another API group. Only an explicit pair under [ELF-MATCH-06](#elf-match-06) links a service key such as `pkg:generic/azure-aks` to its long form. A repository alias does not extend to nested kinds or features.

### ELF-MATCH-02

A consumer MUST use the scheme in the rule's [VERS range](https://github.com/package-url/vers-spec/tree/v1.2.1) to evaluate the version. A version that the applicable scheme cannot parse or compare MUST produce an indeterminate or invalid-input result. The consumer MUST distinguish it from a successful comparison outside the range. For example, `1.25.4` is inside `vers:golang/>=1.25.0|<1.26.0`, `1.26.0` is outside, and `not-a-version` cannot be compared in that scheme.

For a [versioned hosted API](/identifiers/#cloud-sdks-and-platform-apis), compare the published request selector exactly with the rule's `lexicographic` scheme. Preserve the leading `v` in `pkg:generic/google-ad-manager-soap-api@v202602` and the hyphens in `pkg:generic/github-rest-api@2022-11-28`. A consumer MUST NOT infer either selector from the installed SDK major.

### ELF-MATCH-03

A consumer MUST distinguish an affected version with one or more matching rules, a known component with no matching rule for the version, and an unknown component with no applicable known rules for any version. A consumer MUST NOT present missing coverage as evidence of support. For example, Go 1.25.4 is affected by its end-of-support rule, Go 1.26.0 is known without a matching version rule in the current example snapshot, and `pkg:npm/ebb-spec-unknown-example` has no known component rules.

### ELF-MATCH-04

For package-level evaluation, a consumer MUST exclude a symbol-only rule from the component's lifecycle verdict. A symbol-specific rule applies in an evaluation that has the corresponding usage context. For example, a rule for the Python symbol `datetime.utcnow` describes the affected call. It does not establish that the whole Python release is deprecated.

### ELF-MATCH-05

A consumer that offers a historical projection MUST interpret `asOf` as a valid UTC calendar day and exclude rules whose `provenance.observedAt` falls after it. It MAY derive an effective historical event from an announced deadline and the requested day. It MUST preserve the event stored in the source rule and keep any [prediction](https://velella.sh/ebb/spec/predictions/) out of this calculation. A countdown for a fixed snapshot may also use an explicit reference day without creating a historical projection.

An explicit reference day MUST be a real Gregorian calendar day written `YYYY-MM-DD`. A timestamp with a time, UTC designator, or numeric offset is invalid. The consumer MUST report invalid input for malformed or impossible reference days. A rule whose `provenance.observedAt` equals `asOf` is visible to the historical projection. [Proposal 0008](https://velella.sh/ebb/spec/proposals/0008-calendar-days/)

The portable adapter represents invalid input here as `invalid-date`, with null event and deadline and an empty list of rule IDs. This includes timestamps at midnight UTC.

For example, the Ebb historical projection for Node.js 22 retains `scheduled` on 29 April 2027 and returns a projected `end-of-life` on 30 April 2027. Both evaluate the unchanged `scheduled-end-of-life` source rule. A fixed-snapshot evaluation continues to show its stored scheduled event and uses its deadline for the countdown.

### ELF-MATCH-06

A consumer MAY use a published, reviewed alias table to resolve different PURLs for the same component. It MUST preserve the data's stored PURL, version range and rule ID when evaluating an alias. For example, Ebb can look up `pkg:github/nodejs/node` against the stored identity `pkg:generic/nodejs`. CPE and endoflife.date product metadata are optional; consumers may ignore them. [Alias table and identifier policy](https://velella.sh/ebb/identifiers/)

In the reviewed alias profile, a matching rule for the queried identity takes precedence over a rule reached through an alias. The `alias-prefers-direct-rule` example returns only the direct match.

### ELF-MATCH-07

A consumer MUST report one of three coverage outcomes for each evaluation: `affected` when one or more rules match, `not-affected` when the component has rules and none matches the version, and `no-data` when the component has no known rules. A consumer MUST give `no-data` a representation that differs from `not-affected`, such as a distinct status or a coverage field. A consumer MUST NOT change the meaning of an established status without announcing the change at least one release in advance. For example, a known Go version outside every rule is `not-affected`, and `pkg:npm/ebb-spec-unknown-example` is `no-data`.

### ELF-MATCH-08

A consumer MUST report `no-data` with the machine-readable reason `before-oldest-line` when the component has at least one finished release line, no rule matches the supplied version, and the version sorts before the lower bound of every finished release line. Compare versions and bounds with the VERS scheme of the finished line; a pre-release that sorts before the bound is before the line. A finished release line is a rule for the component whose event is `end-of-life`, `end-of-support`, `removed` or `end-of-extended-support` and whose VERS range has a finite lower bound, including an exact version. A rule without such a lower bound covers older versions and prevents this outcome; a component with no finished release line keeps `not-affected`. A consumer MUST make this comparison for every VERS scheme it supports for ordered comparison. A consumer that supports a scheme only as exact builds does not order it and keeps `not-affected` for that scheme; a scheme the consumer does not support at all keeps its existing error.

The `no-data` answer keeps `matches` empty, carries no event or date, and MUST NOT synthesize a deadline. The older version's result omits `coverage: "none"` because the component itself has rules. Existing readers may ignore the optional reason field; the outcome and missing date stay additive.

## Co-versioned framework packages

A framework family shares a release line when the maintainer publishes package-level evidence of coordinated versions. Examples include a Spring Framework BOM, the Rails gem's exact-version dependencies, and a Composer manifest that lists replacements as `self.version`.

Ebb publishes one rule per affected package and release line. Each rule carries that package's own canonical PURL and VERS, the framework lifecycle source, and the maintainer evidence for package membership. New family rules carry the optional `x-framework-family` object with the family identifier (`id`), release line (`line`), and primary package PURL (`primary`). A primary package can already have an equivalent rule under an established ID. The extension records the relationship for displays and review. Matching follows ELF-MATCH-01 and ELF-MATCH-02 using the rule's own PURL and VERS. A family relationship confers no alias, dependency traversal, or coverage outside the evidenced range.

Projects using a shared scope, independent first-party tools, and downstream distributions retain their own lifecycle. A known member outside its stored range is `not-affected` when no other rule applies. A component with no applicable identity has `no-data`. Neither result establishes vendor support. The [framework coverage inventory](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/frameworks.json) lists the evidenced lines, packages, and source gaps.

## Conformance examples

The examples use the current repository's rules. Each cites the requirement it exercises.

```json
[
  {"requirement":"ELF-MATCH-01","purl":"pkg:npm/left-pad@1.3.0?repository_url=https%3A%2F%2Fregistry.npmjs.org#src","version":"1.3.0","kind":"affected","status":"deprecated"},
  {"requirement":"ELF-MATCH-02","purl":"pkg:generic/golang","version":"not-a-version","kind":"invalid-version"},
  {"requirement":"ELF-MATCH-03","purl":"pkg:generic/golang","version":"1.25.4","kind":"affected","status":"unsupported"},
  {"requirement":"ELF-MATCH-03","purl":"pkg:generic/golang","version":"1.26.0","kind":"no-match","status":"ok"},
  {"requirement":"ELF-MATCH-03","purl":"pkg:npm/ebb-spec-unknown-example","version":"1.0.0","kind":"unknown","status":"no-data"},
  {"requirement":"ELF-MATCH-07","purl":"pkg:generic/golang","version":"1.26.0","kind":"not-affected","status":"ok"},
  {"requirement":"ELF-MATCH-07","purl":"pkg:npm/ebb-spec-unknown-example","version":"1.0.0","kind":"no-data","status":"no-data","coverage":"none"},
  {"requirement":"ELF-MATCH-08","purl":"pkg:npm/electron","version":"29.0.0","kind":"before-oldest-line","status":"no-data","reason":"before-oldest-line"},
  {"requirement":"ELF-MATCH-05","purl":"pkg:generic/nodejs","version":"22.12.0","asOf":"2026-10-23","kind":"unknown-at-date","status":"ok"},
  {"requirement":"ELF-MATCH-05","purl":"pkg:generic/nodejs","version":"22.12.0","asOf":"2027-04-29","kind":"historical","status":"scheduled"},
  {"requirement":"ELF-MATCH-05","purl":"pkg:generic/nodejs","version":"22.12.0","asOf":"2027-04-30","kind":"historical","status":"end-of-life"},
  {"requirement":"ELF-MATCH-05","purl":"pkg:generic/nodejs","version":"22.12.0","asOf":"2027-04-30","kind":"snapshot","status":"scheduled"}
]
```

## Comparison with current implementation

| Behavior | Current implementation |
| --- | --- |
| Component identity | `check()` resolves a PURL through canonical normalization. The historical client's optional custom-rule array currently filters the supplied PURL text directly. |
| Coverage result | The version-check result uses `ok` for a known component with no matching rule, and `no-data` with `coverage: "none"` for an unknown PURL, with or without a version. With no matching rule, a version before the oldest finished line returns `no-data` with reason `before-oldest-line` and no date. See the [status contract](https://velella.sh/ebb/result-model/#status-contract). |
| Version parsing | The version checker trims whitespace and removes a leading `v` and build metadata for common version spellings. Maven retains `+` suffixes for version ordering. The `pypi` comparator retains PEP 440 local version labels. A bounded comparison propagates an invalid-version error. The current wildcard containment path matches without invoking a scheme comparator. |
| Evaluation date | The version checker's optional `asOf` parameter supplies the countdown reference. If extended support applies, it also adjusts the summary status relative to that deadline. The separate historical projection filters evidence by observation day and can present an effective event. Both preserve the stored rule. |
| Display ordering | The wire-event precedence is described in the [event chapter](https://velella.sh/ebb/spec/events/#elf-event-03). The legacy result projects scheduled end of life, end of active support and end of extended support onto the same `scheduled` result value, so those results are ordered by deadline. |

The [matching vectors](https://github.com/velella-sh/ebb/issues/911) and [event and date vectors](https://github.com/velella-sh/ebb/issues/912) track conformance coverage. Ebb's [result model](https://velella.sh/ebb/result-model/) documents the legacy wire shape and its status values.
