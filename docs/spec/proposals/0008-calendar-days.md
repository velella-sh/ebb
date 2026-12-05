---
title: 0008 · Clarify UTC day boundaries
description: Specify which inputs are calendar days and when a historical projection reaches a deadline.
layout: doc
permalink: /spec/proposals/0008-calendar-days/
---

## Summary

Clarify the date inputs, observation cutoff, and deadline boundary in [ELF-EVENT-01](https://velella.sh/ebb/spec/events/#elf-event-01), [ELF-EVENT-02](https://velella.sh/ebb/spec/events/#elf-event-02), and [ELF-MATCH-05](https://velella.sh/ebb/spec/matching/#elf-match-05).

## Motivation

The chapters refer to UTC calendar days and show a scheduled event on either side of one example deadline. Independent readers need explicit answers for date validation and for observations or deadlines on the reference day.

## Specification text

### Before

The event chapter gives a stored event's deadline as a UTC calendar day. The matching chapter excludes rules observed after the requested day and shows Node.js 22's historical projection reaching end of life on its deadline.

### After

Under **ELF-EVENT-01**, a supplied deadline must be an actual Gregorian calendar day written as `YYYY-MM-DD` and interpreted in UTC. An absent deadline remains unknown.

Under **ELF-EVENT-02**, when a historical projection derives that a scheduled event has reached its deadline, the boundary includes the deadline day. A fixed snapshot preserves the event recorded in the rule, including on that day.

Under **ELF-MATCH-05**, an explicit reference day uses `YYYY-MM-DD` and must exist in the Gregorian calendar. A timestamp with a time, UTC designator, or numeric offset is invalid input. A consumer reports invalid input for malformed or impossible reference days. A rule with `provenance.observedAt` equal to `asOf` is visible in a historical projection.

| Example | Expected result |
| --- | --- |
| Scheduled deadline `2027-04-30`, historical projection on `2027-04-29` | Scheduled, one day left |
| Same deadline, historical projection on `2027-04-30` | Boundary reached, projected end of life |
| Same deadline, historical projection on `2027-05-01` | Boundary reached, projected end of life |
| Same deadline, fixed snapshot evaluated on `2027-04-30` | Stored scheduled event, no future countdown |
| Observation `2027-04-30`, historical projection on `2027-04-30` | Rule is visible |
| Reference day `2028-02-29` | Valid leap day |
| Reference day `2027-02-29` | Invalid reference day, reported as `invalid-date` by Ebb |
| Reference day `2027-04-30T00:00:00Z` or `2027-04-30T00:00:00+00:00` | Invalid reference day, reported as `invalid-date` by Ebb |
| Rule deadline `2027-02-29` | Invalid rule document |

## Compatibility

Previously valid reference days and deadlines remain valid. Historical projection remains optional. Ebb's date parser already rejects timestamps and impossible days, and its historical lookup already uses an inclusive deadline and observation cutoff. Existing callers of the fixed-snapshot reader still see the stored event.

## Decision

Accepted on 2026-12-05 UTC. The repository owner confirmed the proposal at commit `c23f5dc` directly in the milestone implementation task. The clarification preserves all previously valid reference days and deadlines and records the existing inclusive UTC boundaries. [Implementation pull request](https://github.com/velella-sh/ebb/pull/1618) · [Decision issue](https://github.com/velella-sh/ebb/issues/1488)
