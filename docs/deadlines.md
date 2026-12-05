---
title: "Rule deadline coverage"
description: "Which rules have a vendor date, cite a notice without a date, or need review."
layout: doc
permalink: /deadline-coverage/
---

The December 5, 2026 snapshot below predates the consolidation of the managed Kubernetes rules. The audit classifies each rule once.

| Deadline evidence | Baseline | After source review |
| --- | ---: | ---: |
| Vendor date | 603 | 786 |
| Vendor explicitly states no date is set | 0 | 0 |
| Vendor notice gives no date | 0 | 97 |
| [Version-anchored review](/rules/#version-anchored) | 143 | 0 |
| [End date to research](/rules/#end-date-to-research) | 101 | 39 |
| [Likely no vendor date](/rules/#likely-no-vendor-date) | 75 | 0 |

The reviewed corpus records 183 more vendor dates than the baseline, including Node.js and Python standard
library changes, package releases, and Java feature-release cutoffs. The audit separately counts
97 undated notices. There are 39 entries awaiting evidence, including 16 deprecations, one removal,
16 end-of-life events, and 6 end-of-support events.

The three review classes prioritize source checks. An absence marker records the result of a source check and
stays outside the dated total. Per-line dates on grouped rules have their own evidence and do not supply a
rule-level date by themselves.

Build Ebb and run the audit to list the outstanding rules, with the supporting URLs in the JSON report.

:::terminal
$ npm run build
$ node dist/tools/deadline-audit.js
$ node dist/tools/deadline-audit.js --json
:::

For reviewed examples of the date policy:

- The Buffer constructor's documentation deprecation began in Node.js v6.0.0 (April 26, 2016). The rule covers the runtime warning, which arrived in v10.0.0 on April 24, 2018. [Deprecation history](https://nodejs.org/api/deprecations.html#dep0005-buffer-constructor) · [Release history](https://nodejs.org/download/release/index.json)
- The `url.parse()` rule dates the first documentation deprecation in Node.js v19.0.0 (October 17, 2022). The v18.13.0 backport arrived January 5, 2023. [Deprecation history](https://nodejs.org/api/deprecations.html#dep0169-insecure-urlparse) · [Release history](https://nodejs.org/download/release/index.json)
- Python 3.12 deprecated `datetime.utcnow()`. The final release was October 2, 2023. The notice describes subsequent removal as a separate event. [What's New](https://docs.python.org/3.12/whatsnew/3.12.html) · [Release schedule](https://peps.python.org/pep-0693/)
- Terraform v0.12.14 began warning about interpolation-only expressions on November 13, 2019. [Release notes](https://github.com/hashicorp/terraform/releases/tag/v0.12.14)
- The `left-pad@1.3.0` registry response contains a deprecation notice without a date. An upload or metadata update would establish when that registry operation happened. [npm registry notice](https://registry.npmjs.org/left-pad/1.3.0)
