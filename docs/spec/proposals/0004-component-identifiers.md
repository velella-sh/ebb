---
title: 0004 · Resolve canonical component identities with reviewed aliases
description: Record the identity comparison and migration rules for Package URLs.
layout: doc
permalink: /spec/proposals/0004-component-identifiers/
---

## Summary

Record how a consumer compares component identities and how Ebb uses a reviewed table to resolve aliases. [ELF-MATCH-01](https://velella.sh/ebb/spec/matching/#elf-match-01) · [ELF-MATCH-06](https://velella.sh/ebb/spec/matching/#elf-match-06) · [Identifier rules issue](https://github.com/velella-sh/ebb/issues/882) · [Matching aliases issue](https://github.com/velella-sh/ebb/issues/918)

## Motivation

Older records use generic PURLs for some projects that now have confirmed registered identities. Stored identifiers also appear in downstream references and historical results.

## Specification text

### Before

Existing lifecycle records used a versionless PURL and kept the affected versions in the VERS range. The identifier audit found generic keys for artifacts and services without a confirmed registered identity, as well as a smaller group with a confirmed canonical repository identity. [Alias audit](https://github.com/velella-sh/ebb/issues/861)

### After

The normative comparison uses canonical type, namespace and name. The version is evaluated separately, and qualifiers and subpaths are excluded from that identity comparison. An optional reviewed alias preserves the stored PURL, range and rule ID. Ebb chooses a confirmed registered type when it describes the artifact, retains generic keys where no type is confirmed, and distinguishes an image from its base operating system. [Matching requirements](https://velella.sh/ebb/spec/matching/) · [Ebb identifier guide](https://velella.sh/ebb/identifiers/)

## Compatibility

The migration keeps stored PURLs and rule IDs addressable. An exact identity present in Ebb's loaded data takes precedence. Alias conformance vectors exercise both affected and unaffected versions. [Migration note](https://velella.sh/ebb/migration-canonical-purls/) · [Alias vectors issue](https://github.com/velella-sh/ebb/issues/927)

## Comment window

Retrospective record. The source change records its review in the pull requests.

## Decision

Recorded in the specification and implemented in the alias table on 2026-12-02 UTC. Explicit aliases let a verified upstream identity reach the same lifecycle evidence without changing stored keys. [Spec publication](https://github.com/velella-sh/ebb/pull/1134) · [Alias implementation](https://github.com/velella-sh/ebb/pull/1143)

### Generic identities, 19 December 2026

[Issue #2429](https://github.com/velella-sh/ebb/issues/2429) clarifies how Ebb applies ELF-MATCH-01 and ELF-MATCH-06. This is an editorial clarification of the format. The [published spellings and service aliases](https://velella.sh/ebb/identifiers/#stable-generic-identities) constrain Ebb's registry submissions only. Existing readers, rule IDs and documents remain compatible. The registered types do not identify the same hosted selectors, API kinds or system release lines, so Ebb retains their generic keys. The [alias vectors](https://github.com/velella-sh/ebb/blob/main/conformance/vectors/aliases.json) exercise exact matches, reviewed aliases and unknown identities.
