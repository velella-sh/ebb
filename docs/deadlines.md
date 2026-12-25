---
title: "Rule deadline coverage"
description: "Which rules have a vendor date, cite a notice without a date, or need review."
layout: doc
permalink: /deadline-coverage/
---

The 2026-12-06 full-coverage audit covered all 2,919 rules in `registry/` with zero unresolved entries. CI enforces the same policy for current rules in `tests/deadline-audit/audit.test.ts`. The earlier December 5, 2026 snapshot below shows the initial baseline and source review before the full-coverage pass.

| Deadline status | Baseline (Dec 5) | After full-coverage pass (Dec 6) |
| --- | ---: | ---: |
| Vendor date (`dated`) | 603 | 1,211 |
| Vendor explicitly states no date is set (`vendor-states-no-date`) | 0 | 0 |
| Vendor notice gives no date (`vendor-gives-no-date`) | 0 | 1,708 |
| [Version-anchored review](/rules/#version-anchored) | 143 | 0 |
| [End date to research](/rules/#end-date-to-research) | 101 | 0 |
| [Likely no vendor date](/rules/#likely-no-vendor-date) | 75 | 0 |

The 2026-12-06 full-coverage audit recorded 1,211 vendor dates and 1,708 explicit `noDeadline` markers (`vendor-gives-no-date`), with zero entries awaiting evidence across all 2,919 rules.

The three review classes prioritize source checks. An absence marker records the result of a source check and
stays outside the dated total. Per-line dates on grouped rules have their own evidence and do not supply a
rule-level date by themselves.

Build Ebb and run the audit to list the outstanding rules, with the supporting URLs in the JSON report.

:::terminal
$ npm run build
$ node dist/tools/rules/deadline-audit.js
$ node dist/tools/rules/deadline-audit.js --json
:::

## Dates due within 90 days

A date is confirmed when every source of its rule was read again no more than 90 days before it. The scheduled reverification attempts every unconfirmed date on each run. The run fails and lists the reason for each one it cannot confirm. The list is reproducible from a pinned day.

:::terminal
$ npm run build
$ node dist/tools/rules/deadline-queue.js --day 2026-12-25
:::

For reviewed examples of the date policy:

- The Buffer constructor's documentation deprecation began in Node.js v6.0.0 (April 26, 2016). The rule covers the runtime warning, which arrived in v10.0.0 on April 24, 2018. [Deprecation history](https://nodejs.org/api/deprecations.html#dep0005-buffer-constructor) · [Release history](https://nodejs.org/download/release/index.json)
- The `url.parse()` rule dates the first documentation deprecation in Node.js v19.0.0 (October 17, 2022). The v18.13.0 backport arrived January 5, 2023. [Deprecation history](https://nodejs.org/api/deprecations.html#dep0169-insecure-urlparse) · [Release history](https://nodejs.org/download/release/index.json)
- Python 3.12 deprecated `datetime.utcnow()`. The final release was October 2, 2023. The notice describes subsequent removal as a separate event. [What's New](https://docs.python.org/3.12/whatsnew/3.12.html) · [Release schedule](https://peps.python.org/pep-0693/)
- Terraform v0.12.14 began warning about interpolation-only expressions on November 13, 2019. [Release notes](https://github.com/hashicorp/terraform/releases/tag/v0.12.14)
- The `left-pad@1.3.0` registry response contains a deprecation notice without a date. An upload or metadata update would establish when that registry operation happened. [npm registry notice](https://registry.npmjs.org/left-pad/1.3.0)
