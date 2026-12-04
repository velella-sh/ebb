---
title: 0005 · Publish stable schema IDs separately from the v2 schemas
description: Record schema publication and compatibility.
layout: doc
permalink: /spec/proposals/0005-schema-addresses/
---

## Summary

Record the canonical JSON Schema addresses and their relationship to existing wire schemas. [ELF-VERSION-01](https://velella.sh/ebb/spec/versioning/#elf-version-01) · [ELF-VERSION-02](https://velella.sh/ebb/spec/versioning/#elf-version-02) · [Specification schema issue](https://github.com/velella-sh/ebb/issues/891)

## Motivation

Independent validators need schema addresses and references that are stable across Ebb package releases. Ebb's existing v2 registry producers need to retain their published contract.

## Specification text

### Before

The Ebb v2 schemas used their existing published paths and wire identifiers, such as `ebb.registry.v2`. [v2 schemas and compatibility notes](https://github.com/velella-sh/ebb/blob/main/schemas/lifecycle/README.md)

### After

The Lifecycle Format schemas use canonical draft 2020-12 IDs under `/ebb/schemas/lifecycle/`. Each wire format keeps its own identifier. [Published schema IDs](https://velella.sh/ebb/schemas/lifecycle/)

## Compatibility

The new publication leaves v2 schemas at their original paths. Existing v2 inputs need no new annotation to keep using those paths. The compatibility notes document differences between the accepted document sets. [Schema compatibility notes](https://github.com/velella-sh/ebb/blob/main/schemas/lifecycle/README.md)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Published on 2026-12-02 UTC. Separate schema addresses give implementers a stable reference and retain the existing v2 contract. On 2026-12-04 UTC the versioned `lifecycle/1.0/` path was replaced by the unversioned `lifecycle/` path, and schema changes became additive only. [ELF-VERSION-02](https://velella.sh/ebb/spec/versioning/#elf-version-02) [Schema publication](https://github.com/velella-sh/ebb/pull/1140)
