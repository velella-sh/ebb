---
title: Ebb Lifecycle Format
description: Scope, terminology and conformance for evidence-backed lifecycle data.
layout: doc
permalink: /spec/
---

This specification describes lifecycle events for software components. A rule joins a Package URL to a VERS range and states what happened, which evidence supports it, and when the evidence was observed and reviewed. The format leaves vulnerability identifiers, licence obligations, and identity relationships beyond the Package URL to their own specifications.

## Terms

| Term | Meaning |
| --- | --- |
| Component | A package, platform or other software item identified by a Package URL. |
| Rule | A stable record of one lifecycle event for one component and one affected version range. |
| Event | A change in lifecycle state or an announced boundary in the support timeline. |
| Release line | A producer's named series of component releases. Its version range determines membership. |
| Prediction | A planning estimate for an unannounced date, recorded in an optional profile. |
| Maintainer declaration | A component maintainer’s machine-readable timetable or link to a CLE feed. |
| Producer | A party that creates or publishes records or distributions in the format. |
| Consumer | A party that reads or reports on a record or distribution. |

## Conformance

The uppercase requirement keywords have the meanings defined in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119.html) and [RFC 8174](https://www.rfc-editor.org/rfc/rfc8174.html). Each requirement heading has a stable identifier of the form `ELF-<section>-<n>`. A vector cites the uppercase identifier and links to its lowercase fragment. Examples and implementation notes are informative unless a requirement explicitly refers to them.

### ELF-SCOPE-01

A conforming producer MUST provide a rule for each lifecycle claim, with a component identity, an affected range and evidence. A conforming consumer MUST apply the requirements for the profiles it claims. Core conformance covers rule structure, the event vocabulary, evidence and version matching. The signed bundle profile adds the distribution verification requirements.

### ELF-SCOPE-02

The Lifecycle Format has no version number. Producers and consumers MUST NOT identify the format by an Ebb package version. A wire format keeps its own declared identifier, such as `ebb.registry.v2`, and the [changelog](https://velella.sh/ebb/spec/changelog/) records each change by date.

## Sections

| Section | Status |
| --- | --- |
| Scope, terms and conformance | This page |
| [Rule object](https://velella.sh/ebb/spec/rule/) | Current rule v2 contract |
| [Events](https://velella.sh/ebb/spec/events/) | Current events and ordering |
| [Matching](https://velella.sh/ebb/spec/matching/) | Current semantics and implementation comparisons |
| [Status words](https://velella.sh/ebb/spec/status-words/) | The words every reader reports and the deprecation of earlier values |
| [Evidence and provenance](https://velella.sh/ebb/spec/evidence/) | Current evidence fields |
| [Distribution and signatures](https://velella.sh/ebb/spec/distribution/) | Current published formats |
| [Incremental data updates](https://velella.sh/ebb/spec/incremental-data-updates/) | Optional offline delta reconstruction |
| [Versioning and extensions](https://velella.sh/ebb/spec/versioning/) | Compatibility policy |
| [Predictions](https://velella.sh/ebb/spec/predictions/) | Optional profile |
| [Component data profiles](https://velella.sh/ebb/spec/component-data/) | Optional runtime support, upgrade evidence and image variant profiles |
| [Package maintenance classification](https://velella.sh/ebb/spec/package-maintenance/) | Classifying packages as finished, abandoned or unknown from recorded evidence |
| [Maintainer declarations](https://velella.sh/ebb/spec/declaration/) | Optional profile for JSON, npm and Python declarations |
| [Interchange mappings](https://velella.sh/ebb/spec/mapping/) | Informative projections and the optional SBOM lifecycle profile |
| [Evidence resolution](https://velella.sh/ebb/spec/evidence-resolution/) | Additive offline compatibility evidence-resolution contract |
| [Release line states](https://velella.sh/ebb/spec/line-states/) | When a release line is active, quiet or superseded |
| [Line index](https://velella.sh/ebb/spec/line-index/) | The binary file that carries every release line state for offline lookup |
| [Dependency graph](https://velella.sh/ebb/spec/dependency-graph/) | The binary file for looking up direct registry dependencies by release line |
| [Dependency trees at a date](https://velella.sh/ebb/spec/tree-at-date/) | Offline runtime dependency resolution from historical release catalogs |
| [Rolling support policies](https://velella.sh/ebb/spec/support-policies/) | How a rolling policy and publication dates date a release line |
| [Support context](https://velella.sh/ebb/spec/support-context/) | Additive offline deployment support-context contract |
| [Lifecycle consequences](https://velella.sh/ebb/spec/lifecycle-consequences/) | Additive offline operational consequence contract |
| [Python compatibility](https://velella.sh/ebb/spec/python-compatibility/) | Additive offline documented Python support and installability contract |
| [JavaScript compatibility](https://velella.sh/ebb/spec/javascript-compatibility/) | Additive offline joint framework and toolchain compatibility contract |
| [GPU compatibility](https://velella.sh/ebb/spec/gpu-compatibility/) | Additive offline framework, CUDA and NVIDIA driver compatibility contract |
| [Database driver compatibility](https://velella.sh/ebb/spec/database-driver-compatibility/) | Additive offline joint database driver, server and runtime compatibility contract |
| [Kubernetes compatibility](https://velella.sh/ebb/spec/kubernetes-compatibility/) | Additive offline directional Kubernetes version skew contract |
| [Decision diff](https://velella.sh/ebb/spec/decision-diff/) | Additive offline explanation of whether elapsed time or revised evidence changed a verdict |
| [npm version depth](https://velella.sh/ebb/spec/npm-version-depth/) | Version-level npm deprecation ranges, immutable corrections and fixed-cohort coverage |
| [PyPI yanked releases](https://velella.sh/ebb/spec/pypi-yanked/) | Complete PyPI file withdrawal snapshots, reinstatements, preserved reasons and fixed-cohort coverage |
| [Cargo yanked versions](https://velella.sh/ebb/spec/cargo-yanked/) | Sparse-index version withdrawal snapshots, preserved yank and unyank history and fixed-cohort coverage |
| [RHEL Application Streams](https://velella.sh/ebb/spec/rhel-appstreams/) | Scoped RHEL Application Stream support windows, constrained platform inheritance and fixed-cohort coverage |
| [NuGet version history](https://velella.sh/ebb/spec/nuget-version-history/) | Version-specific NuGet deprecations, preserved listed state and alternates, immutable revisions and fixed-cohort coverage |
| [Lambda operation blocks](https://velella.sh/ebb/spec/lambda-consequences/) | Separate Lambda deprecation, creation-block and update-block dates with revision history |
| [Managed PostgreSQL depth](https://velella.sh/ebb/spec/managed-database-depth/) | Minor retirement, conditional charges and forced upgrades for RDS, Cloud SQL and Azure |
| [Serverless lifecycle stages](https://velella.sh/ebb/spec/serverless-lifecycle/) | Google Cloud Run functions deprecation and decommission by generation, and Azure Functions support by worker model |
| [Managed Kubernetes channels and plans](https://velella.sh/ebb/spec/managed-kubernetes-depth/) | Support context by GKE release channel, EKS support stage and AKS support plan |
| [Ubuntu Pro and ESM tiers](https://velella.sh/ebb/spec/ubuntu-esm-depth/) | Support context by Ubuntu archive component and support plan for a fixed source package cohort |
| [Alpine branches and repositories](https://velella.sh/ebb/spec/alpine-branches/) | Support context by Alpine branch, repository, architecture and package revision for a fixed cohort |
| [Bioconductor releases and package sets](https://velella.sh/ebb/spec/bioconductor-lifecycle/) | The R line of each Bioconductor release and of listed package versions |
| [Apple submission minimums](https://velella.sh/ebb/spec/apple-submission-rules/) | Xcode and SDK minimums that block App Store Connect uploads by app platform |
| [Web API removals](https://velella.sh/ebb/spec/web-api-removals/) | Documented announcements and removals of web APIs per browser and execution context |
| [Hackage deprecations](https://velella.sh/ebb/spec/hackage-deprecations/) | Deprecated Hackage packages and their declared successors, apart from preferred versions |
| [Hex release retirements](https://velella.sh/ebb/spec/hex-retirements/) | Retired and reinstated Hex releases for a fixed package cohort, as upstream support context |
| [Maven relocations](https://velella.sh/ebb/spec/maven-relocations/) | Coordinate changes published in Maven POMs and the relocation path `replacementsFor` follows |

See the [changelog](https://velella.sh/ebb/spec/changelog/) and [declaration publication issue](https://github.com/velella-sh/ebb/issues/959).

The [JSON Schema catalog](https://velella.sh/ebb/schemas/lifecycle/) links to the stable rule, document, bundle and profile validators.
