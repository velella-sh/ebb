---
title: 0003 · Separate historical projection from snapshot evaluation
description: Record the role of the reference day and the stored event.
layout: doc
permalink: /spec/proposals/0003-historical-projection/
---

## Summary

Record how a query can request a dated view of the evidence. [ELF-MATCH-05](https://velella.sh/ebb/spec/matching/#elf-match-05) · [Scheduled event requirements](https://velella.sh/ebb/spec/events/#elf-event-02)

## Motivation

A consumer may need either a countdown from a fixed source snapshot or an answer constrained to the facts known on an earlier day. Both need the original rule for traceability. [Scheduled end-of-life decision](https://github.com/velella-sh/ebb/blob/main/records/decisions/0010-scheduled-end-of-life.md)

## Specification text

### Before

The stored scheduled event and announced deadline gave the source snapshot's status and countdown. [Scheduled end-of-life decision](https://github.com/velella-sh/ebb/blob/main/records/decisions/0010-scheduled-end-of-life.md)

### After

An optional historical projection accepts a valid UTC day, filters out rules observed later, and may derive an effective event from the announced deadline. It preserves the stored event. A fixed snapshot can still use a reference day for the countdown. [Historical evaluation](https://velella.sh/ebb/spec/matching/#elf-match-05)

## Compatibility

Snapshot readers may omit historical projection. The Node.js 22 example and event conformance vectors distinguish the snapshot event from its projected result on the boundary day. [Event and date conformance issue](https://github.com/velella-sh/ebb/issues/912)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Recorded in the specification on 2026-12-02 UTC. A separate mode allows users to reproduce a dated result and inspect the original observation. [Published change](https://github.com/velella-sh/ebb/pull/1134)
