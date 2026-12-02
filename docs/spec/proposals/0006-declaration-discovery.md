---
title: 0006 · Discover maintainer declarations at a fixed commit
description: Record declaration forms, component identity and conflict handling.
layout: doc
permalink: /spec/proposals/0006-declaration-discovery/
---

## Summary

Record the representation and discovery of the optional maintainer-declaration profile. [ELF-DECLARATION-01 through ELF-DECLARATION-06](https://velella.sh/ebb/spec/1.0/declaration/) · [Declaration format issue](https://github.com/velella-sh/ebb/issues/925) · [Discovery issue](https://github.com/velella-sh/ebb/issues/933)

## Motivation

Projects may maintain their own lifecycle timetable in a standalone file, inline manifest or existing CLE feed. Multiple sources at the same commit can disagree about the same component.

## Specification text

### Before

The 1.0.0-rc.1 document described evidence-backed Ebb rules. It did not define a file for a project to declare its lifecycle. [Release candidate 1](https://github.com/velella-sh/ebb/pull/1134)

### After

A standalone declaration uses the canonical schema and unversioned PURL. npm and Python embedded forms derive the PURL from the manifest, and an npm JSON reference stays inside the package directory. The reader checks the standalone file and applicable manifest at the same commit. It treats equivalent declarations as one and reports conflicts or invalid inputs as errors. A declaration has a timetable or an HTTPS CLE pointer, whose component identity must be verified before importing dates. [Declaration format and discovery](https://velella.sh/ebb/spec/1.0/declaration/)

## Compatibility

Core readers can omit the profile. Profile tests exercise standalone and embedded identity, equivalence, conflicting sources and invalid references. [Declaration vectors issue](https://github.com/velella-sh/ebb/issues/952)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Recorded in 1.0.0-rc.2 on 2026-12-02 UTC. Fixed-commit lookup makes the evidence reproducible, and a conflict is visible before a producer uses the disputed date. [Declaration publication](https://github.com/velella-sh/ebb/pull/1145)
