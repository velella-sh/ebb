---
title: 0010 · Derive confidence from automated evidence verification
description: Define versioned review identity and evidence gate outcomes for lifecycle claims.
layout: doc
permalink: /spec/proposals/0010-automated-evidence/
---

## Summary

Define source authority and automated verification under ELF-EVIDENCE-01, ELF-EVIDENCE-02 and ELF-EVIDENCE-04. [Public specification change issue](https://github.com/velella-sh/ebb/issues/1911)

## Motivation

The production method describes how a record was created. Gate outcomes establish what the evidence supports. Tying confidence to a production method or a historical reviewer makes equivalent claims behave differently.

## Specification text

The [evidence specification](https://velella.sh/ebb/spec/evidence/) requires producers to record a versioned gate identity and the applicable check results. A complete passing run yields `confirmed` when it establishes the claim on an authoritative source, or `likely` when it establishes the claim only on a secondary source. Inferred claims and incomplete or failed verification yield `tentative`. Required gate failures block promotion.

## Compatibility

This is a normative change to confidence semantics. It preserves the rule fields, check shape and enum values. Readers continue to accept historical reviewer identities and optional reviewer lists. The confidence vectors cover the three outcomes with existing wire data.

## Decision

Accepted on 2026-12-08 UTC for the automated evidence rollout requested in [#1860](https://github.com/velella-sh/ebb/issues/1860). A versioned, replayable trail gives producers and readers the same basis for assigning confidence.
