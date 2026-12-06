---
title: Vendor drift
description: How Ebb watches authoritative lifecycle dates for changes.
layout: doc
permalink: /vendor-drift/
---

The initial watch covers 497 of 1174 dated rules across 70 documents. The [coverage inventory](https://github.com/velella-sh/ebb/blob/main/tools/vendor-drift/coverage.json) lists the watched rules and the existing lines without locators. A grouped rule counts when one watched document supplies a locator for every dated release line. If separate vendor notices announce the dates, the rule maps each dated release line to its cited document with `x-release-line-sources` and counts once all mapped locators are present. The weekly check runs on Wednesday after the Monday [source freshness check](/freshness/).

The [ranked source inventory](https://github.com/velella-sh/ebb/blob/main/tools/vendor-drift/source-ranking.json) records the first 25 cited documents and explains which supply extractable dates. Additional authoritative documents supply dates for rules whose most-cited sources lack them.

A [locator](https://github.com/velella-sh/ebb/blob/main/tools/vendor-drift/locators.json) links the rule and release line to the corresponding location in the cited document. There are three kinds.

- A JSON pointer reads a date field under the release key in a structured feed.
- An HTML table locator reads the date column for an exact release label under the expected headers.
- A text locator scans for a unique phrase anchored to the release. Ambiguous phrases and dates are reported for review.

Each run computes the visible content fingerprint and compares it with the previous run. The first run of the month extracts dates again even on unchanged pages. Comparisons use the precision of the vendor's statement. A disagreement at month or year precision needs day-precision source evidence before the deadline can change.

A draft pull request lists the rule IDs, recorded and observed dates, the words or value extracted from the source, and a fresh verified archive. Dates and calendar sequence changes are proposed in a separate branch. Record the source verification and passing checks before merging. The job summary also records sources that need review, including sources with missing headers or ambiguous dates.

See the [vendor drift workflow runs](https://github.com/velella-sh/ebb/actions/workflows/vendor-drift.yml?query=event%3Aschedule+branch%3Amain) for the public job summaries and links to any draft changes. The initial run on `main` ([run 47632778273](https://github.com/velella-sh/ebb/actions/runs/47632778273), 2026-12-06) passed and recorded the baseline job summary with no drift pull requests opened.
