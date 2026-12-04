---
title: Lifecycle Format changelog
description: Dated history of changes to the Ebb Lifecycle Format specification.
layout: doc
permalink: /spec/changelog/
---

The Lifecycle Format has no version numbers. Each entry records a change by its UTC date.

## 2026-12-04 · SBOM lifecycle profile

The [SBOM lifecycle profile](https://velella.sh/ebb/spec/mapping/#sbom-lifecycle-profile) defines how enriched CycloneDX and SPDX documents carry matched rule IDs, source URLs and replacement guidance. It retains the existing standard milestone dates and adds portable producer and consumer examples.

## 2026-12-04

The specification and its schemas moved to unversioned addresses. The specification is at `https://velella.sh/ebb/spec/` and each schema ID has the form `https://velella.sh/ebb/schemas/lifecycle/<name>.schema.json`. [ELF-VERSION-01](https://velella.sh/ebb/spec/versioning/#elf-version-01) and [ELF-VERSION-02](https://velella.sh/ebb/spec/versioning/#elf-version-02) now describe a single living specification with additive changes.

## 2026-12-02: maintainer declarations

The [maintainer declaration profile](https://velella.sh/ebb/spec/declaration/) adds standalone JSON and npm and Python manifest forms, discovery and conflict handling, and conversion to rules and CLE. The [declaration schema](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json) is a new schema at its own canonical ID.

## 2026-12-02: first publication

The [first publication](https://github.com/velella-sh/ebb/tree/353eaaf52af9f8568dba241526e4baa02248440a/docs/spec/1.0) defines the rule, event, matching, evidence and signed distribution contracts with stable requirement identifiers. It also documents compatibility, the optional prediction and component data profiles, and informative interchange mappings. The [publication issue](https://github.com/velella-sh/ebb/issues/908) tracks its review.
