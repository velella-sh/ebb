---
title: 0007 · Project declared milestones with source and date fidelity
description: Record how declarations project to Ebb rules and CLE.
layout: doc
permalink: /spec/proposals/0007-declaration-projection/
---

## Summary

Record how planned milestones, support programs and release evidence project into Ebb and CLE. [ELF-DECLARATION-02](https://velella.sh/ebb/spec/1.0/declaration/#elf-declaration-02) · [ELF-DECLARATION-03](https://velella.sh/ebb/spec/1.0/declaration/#elf-declaration-03) · [ELF-DECLARATION-07](https://velella.sh/ebb/spec/1.0/declaration/#elf-declaration-07) · [ELF-DECLARATION-08](https://velella.sh/ebb/spec/1.0/declaration/#elf-declaration-08) · [Conversion issue](https://github.com/velella-sh/ebb/issues/945)

## Motivation

Maintainers can announce future changes to more than one support program. Producers need to retain the source and uncertainty of a future milestone and publish only events the target format can express.

## Specification text

### Before

The core rule vocabulary supplied separate support events and scheduled end of life. CLE also supported release events and named support programs. [Core event vocabulary](https://velella.sh/ebb/spec/1.0/events/) · [CLE mapping](https://velella.sh/ebb/spec/1.0/mapping/)

### After

Conversion uses the declared component, range and UTC day, and pins Ebb rule evidence to the contributing file at a full commit. It marks explicitly planned dates with likely confidence and escalates conflicts with reviewed evidence for review. A future terminal date becomes scheduled end of life in Ebb. A future standard-support date remains in the declaration and CLE until that boundary. The release milestone remains in the declaration and CLE as release evidence. CLE preserves the declared milestone, component, versions and effective day, with distinct support IDs and stable event identities. [Projection requirements](https://velella.sh/ebb/spec/1.0/declaration/#conversion)

## Compatibility

Core Ebb rules keep their existing event vocabulary. CLE does not carry the declaration's explicit `planned` flag or `contact`. Checked-in fixtures demonstrate the two projections for the same source. [Declaration fixtures](https://github.com/velella-sh/ebb/tree/main/examples/declaration)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Recorded in 1.0.0-rc.2 on 2026-12-02 UTC. Each projection preserves what its format can represent, while the originating declaration carries the full source record. [Declaration publication](https://github.com/velella-sh/ebb/pull/1145)
