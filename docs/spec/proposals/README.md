---
title: Lifecycle Format proposals
description: How to submit and record a decision about changes to the Ebb Lifecycle Format.
layout: doc
permalink: /spec/proposals/
---

Use a proposal when a change would alter the [Ebb Lifecycle Format](https://velella.sh/ebb/spec/) or how independent readers and producers apply one of its requirements. Examples include changing accepted wire data, adding a normative requirement, or clarifying an ambiguous matching rule in a way that changes implementations. A spelling or formatting correction can go straight to the spec text when its meaning stays the same.

Copy the [proposal template](https://velella.sh/ebb/spec/proposals/template/) to `docs/spec/proposals/NNNN-short-topic.md`. Assign the next available four-digit number and retain it through review and decision. The template reserves `0000`, so the first record uses `0001`. Numbers stay assigned to postponed and rejected proposals.

Link the affected requirement IDs and implementation or conformance evidence. Include the proposed wording and compatibility effects. When a decision is recorded, keep the final decision, date and reasons in the same numbered file. Spec proposal and decision records live in this directory. Implementation decisions for Ebb's code live in `docs/decisions/`.

## Release-candidate decisions

These retrospective records link to decisions in the release-candidate text and implementation.

- [0001 · Separate extended support from other support boundaries](https://velella.sh/ebb/spec/proposals/0001-extended-support/)
- [0002 · Keep predicted dates outside lifecycle verdicts](https://velella.sh/ebb/spec/proposals/0002-predictions/)
- [0003 · Separate historical projection from snapshot evaluation](https://velella.sh/ebb/spec/proposals/0003-historical-projection/)
- [0004 · Resolve canonical component identities with reviewed aliases](https://velella.sh/ebb/spec/proposals/0004-component-identifiers/)
- [0005 · Publish stable schema IDs separately from the v2 schemas](https://velella.sh/ebb/spec/proposals/0005-schema-addresses/)
- [0006 · Discover maintainer declarations at a fixed commit](https://velella.sh/ebb/spec/proposals/0006-declaration-discovery/)
- [0007 · Project declared milestones with source and date fidelity](https://velella.sh/ebb/spec/proposals/0007-declaration-projection/)
- [0008 · Clarify UTC day boundaries](https://velella.sh/ebb/spec/proposals/0008-calendar-days/)
- [0009 · Verify and cache signed data releases](https://velella.sh/ebb/spec/proposals/0009-reader-verification/)
- [0010 · Derive confidence from automated evidence verification](https://velella.sh/ebb/spec/proposals/0010-automated-evidence/)
- [0011 · Publish optional lifecycle rule fields](https://velella.sh/ebb/spec/proposals/0011-rule-fields/)
