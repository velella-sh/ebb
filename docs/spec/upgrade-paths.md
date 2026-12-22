---
title: Upgrade paths
description: Additive offline contract for evidence-backed routes between two compatible version tuples.
layout: doc
permalink: /spec/upgrade-paths/
---

`upgradePaths()` from `@velella/ebb` derives a sequence of compatible intermediate tuples between an explicit starting state and a target. It returns one `ebb.upgrade-paths.v1` document that validates against the [JSON Schema](https://velella.sh/ebb/schemas/upgrade-paths.v1.schema.json). The contract is additive: existing payloads and readers are unchanged. Compatibility does not guarantee application behavior. The query is offline and never edits a repository.

## Input

| Field | Meaning |
| --- | --- |
| `components` | Each has a canonical versionless `purl`, evidenced published `versions`, optional `windows` (inclusive UTC days, as in [support optimizer](https://velella.sh/ebb/spec/support-optimizer/)) and optional `noSkip` `{segment, source}`, a cited vendor rule that no published `major` or `minor` line may be stepped over. |
| `start` | Exact version of every component, keyed by PURL. |
| `target` | Versions to reach. Components left out may move forward or stay. |
| `simultaneous` | Cited permissions `{purls, source}` to change several components in one step. |
| `allowUnsupportedIntermediates` | Defaults to false. |
| `maxStates` | State budget, default 10000. |
| `asOf`, `rules`, `tables`, `evidence`, `scope`, `observedAt` | As in `optimizeSupport()`. |

## Transitions

A node is one exact tuple. A step changes one component, or all components of one `simultaneous` entry, and moves forward only, never past a target version. Pre-releases are not intermediates unless named as the target. Each entered tuple is checked for compatibility with `optimizeSupport()`. Every release a step enters needs documented support on `asOf`; versions kept from the start are tolerated, so an expired start can be left. `startSupport` reports each starting release as `supported`, `expired` or `unknown`.

## Objectives

The search is breadth-first over tuple and touched components. `paths` holds the route with the fewest steps (`shortest`) and the route touching the fewest components (`fewest-changes`), as one entry when they coincide. Ties follow canonical PURL and version order. Forward-only steps rule out loops, and one route per objective suppresses equivalent orderings. Each step lists the compatibility rows and vendor permissions behind it.

## Failures

`blockers` lists rejected transitions with the blocking pair and sources: `incompatible`, `missing-evidence`, `expired`, `unsupported`, `unknown-support`, `jump-restricted`, `unpublished-target` or `downgrade`. `sources` is empty when the evidence itself is missing.

`status` is `found`, `no-route` (nothing permitted reaches the target), `insufficient-evidence` (a gap could hide a route) or `budget-exhausted`. `complete` is true only when the budget held and no evidence gap was met.

## Django example

Django 5.2.7 does not document Python 3.14, so changing Python first is rejected. With support windows supplied for Django, the route moves to Django 5.2.8 and then to Python 3.14. The bundled data has no Django release lines, so without `windows` the answer is `insufficient-evidence`. See the [Django 5.2 release notes](https://docs.djangoproject.com/en/6.1/releases/5.2/) and the vectors under `tests/conformance/upgrade-paths/`.
