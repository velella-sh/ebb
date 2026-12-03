---
title: 0002 · Keep predicted dates outside lifecycle verdicts
description: Record how the release candidate separates planning estimates and lifecycle dates.
layout: doc
permalink: /spec/proposals/0002-predictions/
---

## Summary

Record the status of model estimates as optional planning data. [ELF-PREDICT-01 through ELF-PREDICT-03](https://velella.sh/ebb/spec/1.0/predictions/) · [Predicted dates issue](https://github.com/velella-sh/ebb/issues/885)

## Motivation

A point estimate can resemble an announced date. A consumer needs its bounds, display precision and confidence to communicate the strength of the estimate.

## Specification text

### Before

The core rule's `deadline` gave the boundary of the event described by its source. [Rule contract](https://velella.sh/ebb/spec/1.0/rule/)

### After

The optional `ebb.prediction.v1` profile carries the estimate, range and confidence separately. A displaying consumer labels it as predicted, preserves display precision and keeps it outside lifecycle verdicts. Reviewed authoritative dates displace estimates over the versions they cover. [Prediction profile requirements](https://velella.sh/ebb/spec/1.0/predictions/)

## Compatibility

Existing rule deadlines keep their meaning. The optional profile vectors check presentation data and whether an authoritative date supersedes an estimate. [Prediction vectors](https://github.com/velella-sh/ebb/blob/main/conformance/vectors/predictions.json)

## Comment window

Retrospective record. The source change records its review in the pull request.

## Decision

Recorded in 1.0.0-rc.1 on 2026-12-02 UTC. Separate records support planning while leaving event verdicts evidence-backed. [Published change](https://github.com/velella-sh/ebb/pull/1134)
