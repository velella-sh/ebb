---
title: Lifecycle Format changelog
description: Dated history of changes to the Ebb Lifecycle Format specification.
layout: doc
permalink: /spec/changelog/
---

The Lifecycle Format has no version numbers. Each entry records a change by its UTC date.

## 2026-12-27 · Line index

The [line index](https://velella.sh/ebb/spec/line-index/) page defines a binary file that carries the release line states of many packages. It is a new, optional data release asset; rules, matching and existing wire formats are unchanged.

## 2026-12-27 · Release line states

The [release line states](https://velella.sh/ebb/spec/line-states/) page defines `active`, `quiet` and `superseded`. They are optional signals beside a verdict; lifecycle statuses and matching requirements are unchanged.

## 2026-12-27 · One set of status words

The [status words](https://velella.sh/ebb/spec/status-words/) page names the words that the TypeScript, Python and Go readers report and maps every earlier value. The Python `status` values and the Go `Status` type are deprecated for one release of each reader. Matching requirements and wire formats are unchanged.

## 2026-12-25 · Presenting maintenance signals

[ELF-COMPONENT-07](https://velella.sh/ebb/spec/component-data/#elf-component-07) requires a presented observation to carry its kind, confidence and day and never to be described as end of life. [ELF-SBOM-07](https://velella.sh/ebb/spec/mapping/#elf-sbom-07) adds the SBOM fields for maintenance observations. Lifecycle verdicts and existing fields are unchanged.

## 2026-12-25 · Versions before the oldest finished line

[ELF-MATCH-08](https://velella.sh/ebb/spec/matching/#elf-match-08) adds the `no-data` outcome with reason `before-oldest-line` for a version that sorts before the oldest finished release line when no rule matches. The result invents no date, and existing readers can ignore the optional reason field.

## 2026-12-25 · Upgrade paths and support optimizer removed

The `ebb.upgrade-paths.v1` and `ebb.support-optimizer.v1` profiles, their schemas, `upgradePaths()` and `optimizeSupport()` are no longer part of Ebb as of 0.3.1. The entries below record their history.

## 2026-12-23 · Decision diff

The [decision-diff contract](https://velella.sh/ebb/spec/decision-diff/) adds the `ebb.decision-diff.v1` profile, its [JSON Schema](https://velella.sh/ebb/schemas/decision-diff.v1.schema.json), `decisionDiff()`, `ebb decision-diff` and the `decision_diff` MCP tool for separating the effect of elapsed time from revised evidence across two snapshots. The existing data diff and readers are unchanged.

## 2026-12-23 · Web API removals

The [web API removals contract](https://velella.sh/ebb/spec/web-api-removals/) adds `deprecated` and `removed` rules for `pkg:generic/web-api` symbols per browser and execution context. Existing payloads and readers are unchanged.

## 2026-12-23 · Apple submission minimums

The [Apple submission minimums contract](https://velella.sh/ebb/spec/apple-submission-rules/) adds SDK rules for iPadOS, tvOS, visionOS and watchOS uploads, with create and update blocks as lifecycle consequences. Existing payloads and readers are unchanged.

## 2026-12-23 · GPU compatibility

The [gpu-compatibility contract](https://velella.sh/ebb/spec/gpu-compatibility/) adds the `ebb.gpu-compatibility.v1` profile, its [JSON Schema](https://velella.sh/ebb/schemas/gpu-compatibility.v1.schema.json) and offline PyTorch, TensorFlow, CUDA and NVIDIA driver evaluation for `supports()` while keeping existing `ebb.compat.v1` tables and positional queries readable.

## 2026-12-23 · Bioconductor releases

The [Bioconductor contract](https://velella.sh/ebb/spec/bioconductor-lifecycle/) adds compatibility rows that require an R line for Bioconductor releases and `pkg:bioconductor` package versions. Existing payloads and readers are unchanged.

## 2026-12-23 · Hackage deprecations

The [Hackage deprecations contract](https://velella.sh/ebb/spec/hackage-deprecations/) adds `deprecated` rules for `pkg:hackage` packages with their declared successors. Existing payloads and readers are unchanged.

## 2026-12-23 · Maven relocations

The [Maven relocations contract](https://velella.sh/ebb/spec/maven-relocations/) adds `deprecated` rules for relocated `pkg:maven` artifacts and the optional `relocation` path on the items `replacementsFor` returns. Existing readers are unchanged.

## 2026-12-23 · Hex release retirements

The [Hex release retirements contract](https://velella.sh/ebb/spec/hex-retirements/) adds upstream support context claims for retired Hex releases, and the optional `withdrawnOn` claim field for a claim the publisher took back. A query without `asOf` ignores a withdrawn claim. Existing claims and payloads are unchanged.

## 2026-12-23 · Alpine branches and repositories

The [Alpine branches and repositories contract](https://velella.sh/ebb/spec/alpine-branches/) adds support context claims by branch, repository, architecture and package revision over a fixed Alpine package cohort. Existing payloads and readers are unchanged.

## 2026-12-22 · Managed PostgreSQL depth

The [managed PostgreSQL depth contract](https://velella.sh/ebb/spec/managed-database-depth/) adds standard-end, billing and forced-upgrade milestones for RDS, Cloud SQL and Azure, and new RDS minor rules. A `conditional` billing or forced-upgrade milestone now reports `uncertain` instead of asserting its effect. Existing rule IDs are unchanged.

## 2026-12-22 · Serverless lifecycle stages

The [serverless lifecycle stages contract](https://velella.sh/ebb/spec/serverless-lifecycle/) adds managed-service support context claims for Google Cloud Run functions generations and Azure Functions worker models. Existing payloads, readers and rule IDs are unchanged.

## 2026-12-22 · Managed Kubernetes channels and plans

The [managed Kubernetes channels and plans contract](https://velella.sh/ebb/spec/managed-kubernetes-depth/) adds support context claims for GKE release channels, EKS support stages and AKS support plans. Existing payloads and readers are unchanged.

## 2026-12-22 · Lambda operation blocks

The [Lambda operation blocks contract](https://velella.sh/ebb/spec/lambda-consequences/) adds creation-block and update-block milestones to deprecated Lambda runtime rules. Existing fields and rule IDs are unchanged.

## 2026-12-22 · RHEL Application Streams

The [RHEL Application Streams contract](https://velella.sh/ebb/spec/rhel-appstreams/) records scoped distribution claims from the official Red Hat lifecycle tables, platform inheritance only for expressly coextensive streams, preserved row notes and partial-response snapshots, and fixed-cohort coverage with unresolved records and evidence links.

## 2026-12-22 · Ubuntu Pro and ESM tiers

The [Ubuntu Pro and ESM tiers contract](https://velella.sh/ebb/spec/ubuntu-esm-depth/) adds component-scoped support context claims for standard, ESM Infra, ESM Apps and Legacy terms over a fixed Ubuntu source package cohort. Existing payloads and readers are unchanged.

## 2026-12-22 · Debian package support exceptions

The [support-context contract](https://velella.sh/ebb/spec/support-context/) records suite-scoped Debian limited and ended package support exceptions on exact binary builds, with archived source references and row pointers. Fixed-cohort coverage, unresolved records, freshness and precision are reported in `metrics/coverage/debian-support-depth.json`.

## 2026-12-22 · Cargo yanked versions

The [Cargo yanked versions contract](https://velella.sh/ebb/spec/cargo-yanked/) records sparse-index version withdrawal snapshots, preserved yank and unyank history with index revisions and fixed-cohort coverage with evidence links.

## 2026-12-22 · NuGet version history

The [NuGet version history contract](https://velella.sh/ebb/spec/nuget-version-history/) records version-specific NuGet deprecation snapshots with listed state, reasons, messages and alternate ranges kept separate, immutable revision replay that preserves state on a missing page, and fixed-cohort coverage with unresolved records and evidence links.

## 2026-12-22 · Upgrade paths

The upgrade-paths contract adds the `ebb.upgrade-paths.v1` profile, its JSON Schema and `upgradePaths()` for deriving compatible forward steps between an explicit start and target, with blocking pairs and missing evidence reported separately. Existing payloads and readers are unchanged.

## 2026-12-22 · Support optimizer

The support-optimizer contract adds the `ebb.support-optimizer.v1` profile, its JSON Schema and `optimizeSupport()` for ranking compatible version tuples by guaranteed continuous documented support, retaining unknown candidate reasons and compatibility conflicts while keeping existing `supportedVersions()`, compatibility tables and readers readable.

## 2026-12-22 · PyPI yanked releases

The [PyPI yanked releases contract](https://velella.sh/ebb/spec/pypi-yanked/) records complete file withdrawal snapshots, preserved per-file reasons, immutable reinstatement replay and fixed-cohort coverage with unresolved records and evidence links.

## 2026-12-22 · npm version depth

The [npm version depth contract](https://velella.sh/ebb/spec/npm-version-depth/) records version-level npm deprecation ranges, exact messages and source revisions, immutable correction snapshots and fixed-cohort coverage with unresolved records and evidence links.

## 2026-12-22 · Python compatibility

The [python-compatibility contract](https://velella.sh/ebb/spec/python-compatibility/) adds the `ebb.python-compatibility.v1` profile, its [JSON Schema](https://velella.sh/ebb/api/v1/schemas/python-compatibility.v1.schema.json) and an offline report that separates documented Python support from PyPI Requires-Python installability. Existing compatibility tables and readers remain unchanged.

## 2026-12-22 · Database driver compatibility

The [database-driver-compatibility contract](https://velella.sh/ebb/spec/database-driver-compatibility/) adds the `ebb.database-driver-compatibility.v1` profile, its [JSON Schema](https://velella.sh/ebb/schemas/database-driver-compatibility.v1.schema.json) and joint driver/server/runtime tuple evaluation for `supports()` while keeping existing `ebb.compat.v1` tables and positional queries readable.

## 2026-12-22 · JavaScript compatibility

The [javascript-compatibility contract](https://velella.sh/ebb/spec/javascript-compatibility/) adds the `ebb.javascript-compatibility.v1` profile, its [JSON Schema](https://velella.sh/ebb/schemas/javascript-compatibility.v1.schema.json) and joint framework/toolchain tuple evaluation for `supports()` while keeping existing `ebb.compat.v1` tables and positional queries readable.

## 2026-12-22 · Kubernetes compatibility

The [kubernetes-compatibility contract](https://velella.sh/ebb/spec/kubernetes-compatibility/) adds the `ebb.kubernetes-compatibility.v1` profile, its [JSON Schema](https://velella.sh/ebb/schemas/kubernetes-compatibility.v1.schema.json) and directional version skew evaluation across explicit API server and component versions while keeping existing `ebb.compat.v1` tables and positional queries readable.

## 2026-12-22 · Support context

The [support-context contract](https://velella.sh/ebb/spec/support-context/) adds the `ebb.support-context.v1` profile, its [JSON Schema](https://velella.sh/ebb/api/v1/schemas/support-context.v1.schema.json) and independent upstream, distribution, managed-service and commercial coverage for a component build. Existing check results without a requested context remain unchanged.

## 2026-12-22 · Lifecycle consequences

The [lifecycle-consequences contract](https://velella.sh/ebb/spec/lifecycle-consequences/) adds the `ebb.lifecycle-consequences.v1` profile, its [JSON Schema](https://velella.sh/ebb/api/v1/schemas/lifecycle-consequences.v1.schema.json) and source-linked operational milestones and operation states. Legacy single-deadline results and existing readers remain unchanged; rules without explicit consequences continue to use the legacy deadline fallback.

## 2026-12-21 · Evidence resolution

The [evidence-resolution contract](https://velella.sh/ebb/spec/evidence-resolution/) adds the `ebb.evidence-resolution.v1` profile, its [JSON Schema](https://velella.sh/ebb/api/v1/schemas/evidence-resolution.v1.schema.json) and replayable source-linked decisions for compatibility evidence. Existing `ebb.compat.v1` tables and legacy query results remain readable.

## 2026-12-21 · Incremental data updates

[ELF-INCR-01](https://velella.sh/ebb/spec/incremental-data-updates/#elf-incr-01), [ELF-INCR-02](https://velella.sh/ebb/spec/incremental-data-updates/#elf-incr-02), [ELF-INCR-03](https://velella.sh/ebb/spec/incremental-data-updates/#elf-incr-03) and [ELF-INCR-04](https://velella.sh/ebb/spec/incremental-data-updates/#elf-incr-04) add the optional `ebb.data-delta.v1` reconstruction recipe and its offline validation rules. Full signed bundles remain the interoperable fallback.

## 2026-12-20 · Maintenance evidence

Registry documents, rule objects and check results gain optional maintenance observations for archived repositories, registry abandonment and publication inactivity. [Maintenance evidence requirements](/spec/component-data/#maintenance-evidence)

## 2026-12-19 · Publication examples and reader behavior

[ELF-MATCH-05 and ELF-MATCH-06](https://velella.sh/ebb/spec/matching/#elf-match-05) illustrate the existing invalid-date response and direct-match priority. [ELF-VERSION-03](https://velella.sh/ebb/spec/versioning/#elf-version-03) illustrates prior notice. These [editorial clarifications](https://github.com/velella-sh/ebb/issues/2438) preserve the existing requirements, wire documents and expected answers. The [coverage review and reader results](https://velella.sh/ebb/spec/conformance-claims/) record the new publication examples and adapter differences.

## 2026-12-19 · Ebb v1 retirement notice

[Schema guidance](https://velella.sh/ebb/schemas/lifecycle/) and [ELF-DIST-02](https://velella.sh/ebb/spec/distribution/#elf-dist-02) announce the migration from v1 bundles and standalone v1 rules to their v2 replacements in Ebb 0.2.6, ahead of removal in 0.2.7. This [editorial notice](https://github.com/velella-sh/ebb/issues/2342) leaves the accepted documents and reader requirements unchanged.

## 2026-12-13 · Coverage outcomes

[ELF-MATCH-07](https://velella.sh/ebb/spec/matching/#elf-match-07) names the `affected`, `not-affected` and `no-data` outcomes, requires `no-data` to differ from `not-affected`, and requires one release of notice before an established status changes meaning.

## 2026-12-13 · Release line start dates and LTS markers

[ELF-RULE-06](https://velella.sh/ebb/spec/rule/#elf-rule-06) adds the optional `releaseDate` and `lts` fields to a rule. `lts` is `true` only where the vendor designates the line as long-term support, and neither field changes a verdict.

## 2026-12-08 · Automated evidence verification

[ELF-EVIDENCE-01](https://velella.sh/ebb/spec/evidence/#elf-evidence-01), [ELF-EVIDENCE-02](https://velella.sh/ebb/spec/evidence/#elf-evidence-02) and [ELF-EVIDENCE-04](https://velella.sh/ebb/spec/evidence/#elf-evidence-04) define automated reviewer identity, historical reviewer compatibility and confidence derived from recorded evidence checks. [Proposal 0010](https://velella.sh/ebb/spec/proposals/0010-automated-evidence/)

## 2026-12-05 · Verified reader distribution

[ELF-DIST-02](https://velella.sh/ebb/spec/distribution/#elf-dist-02), [ELF-DIST-03](https://velella.sh/ebb/spec/distribution/#elf-dist-03) and [ELF-DIST-04](https://velella.sh/ebb/spec/distribution/#elf-dist-04) now define verified release discovery, bundle validation, signer identity, atomic cache replacement, offline age, and rollback. [Proposal 0009](https://velella.sh/ebb/spec/proposals/0009-reader-verification/) records the decision.

## 2026-12-05 · UTC day boundaries

[ELF-EVENT-01](https://velella.sh/ebb/spec/events/#elf-event-01) and [ELF-MATCH-05](https://velella.sh/ebb/spec/matching/#elf-match-05) specify valid Gregorian UTC date inputs and include rules observed on the reference day. [ELF-EVENT-02](https://velella.sh/ebb/spec/events/#elf-event-02) explains that historical projections reach a scheduled deadline on its calendar day and fixed snapshots preserve the stored event. [Proposal 0008](https://velella.sh/ebb/spec/proposals/0008-calendar-days/)

## 2026-12-05 · Rule extensions and validation

[ELF-RULE-05](https://velella.sh/ebb/spec/rule/#elf-rule-05) shows that the core verdict stays the same when a producer supplies an unrecognized extension. The [producer validation notes](https://velella.sh/ebb/spec/rule/#validation-and-coverage) identify which checks require two revisions.

## 2026-12-05 · Evidence presentation

[ELF-EVIDENCE-03](https://velella.sh/ebb/spec/evidence/#elf-evidence-03) distinguishes the source access day from the rule review day. [ELF-EVIDENCE-04](https://velella.sh/ebb/spec/evidence/#elf-evidence-04) illustrates how to present derived confidence separately from a rule's stated confidence.

## 2026-12-05 · Component profile results

[ELF-COMPONENT-01](https://velella.sh/ebb/spec/component-data/#elf-component-01) shows the required ranges and evidence in a compatibility result. [ELF-COMPONENT-03](https://velella.sh/ebb/spec/component-data/#elf-component-03) distinguishes removal of a symbol from the host package's lifecycle verdict.

## 2026-12-05 · Requirement coverage map

The [conformance suite](https://velella.sh/ebb/conformance/#requirement-coverage) records every requirement with its vectors or process check. The existing requirement identifiers and anchors are preserved.

## 2026-12-04 · SBOM lifecycle profile

The [SBOM lifecycle profile](https://velella.sh/ebb/spec/mapping/#sbom-lifecycle-profile) defines how enriched CycloneDX and SPDX documents carry matched rule IDs, source URLs and replacement guidance. It retains the existing standard milestone dates and adds portable producer and consumer examples.

## 2026-12-04

The specification and its schemas moved to unversioned addresses. The specification is at `https://velella.sh/ebb/spec/` and each schema ID has the form `https://velella.sh/ebb/schemas/lifecycle/<name>.schema.json`. [ELF-VERSION-01](https://velella.sh/ebb/spec/versioning/#elf-version-01) and [ELF-VERSION-02](https://velella.sh/ebb/spec/versioning/#elf-version-02) now describe a single living specification with additive changes.

## 2026-12-02: maintainer declarations

The [maintainer declaration profile](https://velella.sh/ebb/spec/declaration/) adds standalone JSON and npm and Python manifest forms, discovery and conflict handling, and conversion to rules and CLE. The [declaration schema](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json) is a new schema at its own canonical ID.

## 2026-12-02: first publication

The [first publication](https://github.com/velella-sh/ebb/tree/353eaaf52af9f8568dba241526e4baa02248440a/docs/spec/1.0) defines the rule, event, matching, evidence and signed distribution contracts with stable requirement identifiers. It also documents compatibility, the optional prediction and component data profiles, and informative interchange mappings. The [publication issue](https://github.com/velella-sh/ebb/issues/908) tracks its review.
