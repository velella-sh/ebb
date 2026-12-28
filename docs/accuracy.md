---
layout: doc
title: Lifecycle date benchmark
permalink: /accuracy/
---

# Lifecycle date benchmark

This benchmark compares Ebb and endoflife.date by product, release cycle, and date field. The [method mapping](https://github.com/velella-sh/ebb/blob/main/tools/accuracy/mapping.json) chooses the Ebb identity, lifecycle events, and vendor policy for each product. It pins an exact `coreutils` build from Alpine's main repository and an exact Debian or RHEL `tar` build for each tested release. It records why a phase is excluded when the meanings cannot be aligned with confidence.

The API's `eolFrom`, `eoasFrom`, and `eoesFrom` fields correspond to the benchmark's `eol`, `support`, and `extendedSupport` fields. The comparison uses the matching Ebb rules' deadlines and keeps their IDs and source links. For a rule covering several lines, only an explicit line deadline counts for an individual line. If Ebb returns conflicting dates, the row is not comparable. An absent date is missing evidence, and a row with no dates on either side is not comparable.

Agreement means the same day. When at least one source provides a month or year, agreement at coarser precision compares only the documented common precision. The agreement-rate denominator counts rows with usable dates on both sides and an aligned definition. Rows with missing or non-comparable data are counted separately and excluded from both rates.

An endoflife.date value never becomes evidence for an Ebb rule. Each disagreement is reviewed using the vendor's statement. The raw report preserves both values and identifies the Ebb rules and sources behind its date.

<!-- precision:start -->

## Weekly precision

Audit date 2026-12-28 · [Download the sample and results](https://github.com/velella-sh/ebb/blob/main/metrics/precision/2026-12-28.json)

Audit 2026-12-28: [coverage](#coverage) 79.4% (1805/2274) of sampled rules could be checked · [correctness](#correctness) 99.9% (1803/1805) of checked rules were right.

### Coverage

Coverage is checked rules divided by sampled rules. A rule is checked when an independent reading confirms or disagrees with it, so checked = confirmed + disagreed. The rest are unverified.

### Correctness

Correctness is confirmed rules divided by checked rules. It shows — when nothing was checked.

### Sampling and gates

Precision counts independent confirmations divided by all sampled rules. Unverified rules remain in the denominator. It drives the floor and gate below. We use a weekly seed to sample up to 97 entries per importer, targeting ±10 percentage points at 95% confidence. Smaller groups use every rule. Intervals use the Wilson method. After a verifier changes, a maintainer may run the week's audit again: it reads the same sample and replaces that week's report.

The [0.2.7 baseline](https://github.com/velella-sh/ebb/blob/v0.2.7/metrics/precision/2026-12-19.json) separates importers at or below 67.0% from those at or above 95.9%. A 90% floor allows at most one missed confirmation in ten. After four weeks the higher of this floor and the pooled Wilson lower bound applies. Existing rules stay available. A hold or two consecutive weeks with disagreements pause promotion. The pause column shows precision decisions only. Other safety checks can still block promotion. Manual and community submissions use separate review.

| Importer | Sample | Coverage | Correctness | Precision | 95% interval | Disagreements | Unverified | 0.2.7 sample | 0.2.7 precision | Floor | Gate | Precision pause | Disputed claim |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| actions-archived | 48 | 100.0% (48/48) | 100.0% (48/48) | 100.0% | 92.6% to 100.0% | 0 | 0 | 48 | 0.0% | 90.0% | Pass | — | — |
| android-1 | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| aws-rds | 17 | 76.5% (13/17) | 100.0% (13/13) | 76.5% | 52.7% to 90.4% | 0 | 4 | 17 | 52.9% | 90.0% | Hold | below precision floor | — |
| browser-extensions | 5 | 0.0% (0/5) | — | 0.0% | 0.0% to 43.4% | 0 | 5 | — | — | 90.0% | Hold | below precision floor | — |
| container-official-images | 4 | 0.0% (0/4) | — | 0.0% | 0.0% to 49.0% | 0 | 4 | 4 | 0.0% | 90.0% | Hold | below precision floor | — |
| container-tags | 12 | 100.0% (12/12) | 100.0% (12/12) | 100.0% | 75.7% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| contrib | 1 | 100.0% (1/1) | 0.0% (0/1) | 0.0% | 0.0% to 79.3% | 1 | 0 | — | — | — | — | — | Claim differs |
| dart-1 | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| database-1 | 5 | 100.0% (5/5) | 100.0% (5/5) | 100.0% | 56.6% to 100.0% | 0 | 0 | 5 | 100.0% | 90.0% | Pass | — | — |
| database-2 | 18 | 0.0% (0/18) | — | 0.0% | 0.0% to 17.6% | 0 | 18 | 18 | 0.0% | 90.0% | Hold | below precision floor | — |
| dev-tools | 62 | 48.4% (30/62) | 100.0% (30/30) | 48.4% | 36.4% to 60.6% | 0 | 32 | — | — | 90.0% | Hold | below precision floor | — |
| distro-alpine | 4 | 75.0% (3/4) | 100.0% (3/3) | 75.0% | 30.1% to 95.4% | 0 | 1 | 3 | 100.0% | 90.0% | Hold | below precision floor | — |
| distro-debian | 2 | 0.0% (0/2) | — | 0.0% | 0.0% to 65.8% | 0 | 2 | 2 | 0.0% | 90.0% | Hold | below precision floor | — |
| distro-packages | 97 | 100.0% (97/97) | 100.0% (97/97) | 100.0% | 96.2% to 100.0% | 0 | 0 | 97 | 0.0% | 90.0% | Pass | — | — |
| distro-ubuntu | 8 | 12.5% (1/8) | 100.0% (1/1) | 12.5% | 2.2% to 47.1% | 0 | 7 | 1 | 100.0% | 90.0% | Hold | below precision floor | — |
| dotnet-1 | 6 | 100.0% (6/6) | 100.0% (6/6) | 100.0% | 61.0% to 100.0% | 0 | 0 | 6 | 0.0% | 90.0% | Pass | — | — |
| dotnet-2 | 97 | 97.9% (95/97) | 100.0% (95/95) | 97.9% | 92.8% to 99.4% | 0 | 2 | 97 | 16.5% | 90.0% | Pass | — | — |
| endoflife-date | 21 | 9.5% (2/21) | 100.0% (2/2) | 9.5% | 2.7% to 28.9% | 0 | 19 | 21 | 9.5% | 90.0% | Hold | below precision floor | — |
| framework-angular | 14 | 100.0% (14/14) | 100.0% (14/14) | 100.0% | 78.5% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| framework-angularjs | 12 | 100.0% (12/12) | 100.0% (12/12) | 100.0% | 75.7% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| framework-electron | 41 | 0.0% (0/41) | — | 0.0% | 0.0% to 8.6% | 0 | 41 | — | — | 90.0% | Hold | below precision floor | — |
| framework-laravel | 44 | 77.3% (34/44) | 100.0% (34/34) | 77.3% | 63.0% to 87.2% | 0 | 10 | — | — | 90.0% | Hold | below precision floor | — |
| framework-phpunit | 7 | 100.0% (7/7) | 100.0% (7/7) | 100.0% | 64.6% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| framework-quarkus | 3 | 0.0% (0/3) | — | 0.0% | 0.0% to 56.2% | 0 | 3 | — | — | 90.0% | Hold | below precision floor | — |
| framework-rails | 23 | 56.5% (13/23) | 100.0% (13/13) | 56.5% | 36.8% to 74.4% | 0 | 10 | — | — | 90.0% | Hold | below precision floor | — |
| framework-react-native | 11 | 0.0% (0/11) | — | 0.0% | 0.0% to 25.9% | 0 | 11 | — | — | 90.0% | Hold | below precision floor | — |
| framework-spring-framework | 45 | 100.0% (45/45) | 100.0% (45/45) | 100.0% | 92.1% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| framework-symfony | 94 | 100.0% (94/94) | 100.0% (94/94) | 100.0% | 96.1% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| github-actions-runtime | 15 | 0.0% (0/15) | — | 0.0% | 0.0% to 20.4% | 0 | 15 | — | — | 90.0% | Hold | below precision floor | — |
| go-2 | 97 | 99.0% (96/97) | 100.0% (96/96) | 99.0% | 94.4% to 99.8% | 0 | 1 | 97 | 67.0% | 90.0% | Pass | — | — |
| hackage-deprecations | 12 | 100.0% (12/12) | 100.0% (12/12) | 100.0% | 75.7% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| helm-deprecated | 40 | 97.5% (39/40) | 100.0% (39/39) | 97.5% | 87.1% to 99.6% | 0 | 1 | 40 | 0.0% | 90.0% | Pass | — | — |
| java-2 | 5 | 100.0% (5/5) | 100.0% (5/5) | 100.0% | 56.6% to 100.0% | 0 | 0 | 5 | 100.0% | 90.0% | Pass | — | — |
| jvm-vendors | 56 | 94.6% (53/56) | 100.0% (53/53) | 94.6% | 85.4% to 98.2% | 0 | 3 | — | — | 90.0% | Pass | — | — |
| kubernetes-2 | 8 | 0.0% (0/8) | — | 0.0% | 0.0% to 32.4% | 0 | 8 | 8 | 0.0% | 90.0% | Hold | below precision floor | — |
| kubernetes-gates | 97 | 100.0% (97/97) | 100.0% (97/97) | 100.0% | 96.2% to 100.0% | 0 | 0 | 97 | 0.0% | 90.0% | Pass | — | — |
| library-api-removals | 8 | 0.0% (0/8) | — | 0.0% | 0.0% to 32.4% | 0 | 8 | — | — | 90.0% | Hold | below precision floor | — |
| managed-aws-database | 97 | 100.0% (97/97) | 100.0% (97/97) | 100.0% | 96.2% to 100.0% | 0 | 0 | 97 | 10.3% | 90.0% | Pass | — | — |
| managed-aws-kubernetes | 7 | 100.0% (7/7) | 100.0% (7/7) | 100.0% | 64.6% to 100.0% | 0 | 0 | 7 | 100.0% | 90.0% | Pass | — | — |
| managed-azure-database | 13 | 100.0% (13/13) | 100.0% (13/13) | 100.0% | 77.2% to 100.0% | 0 | 0 | 13 | 53.8% | 90.0% | Pass | — | — |
| managed-azure-kubernetes | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| managed-google-database | 11 | 90.9% (10/11) | 100.0% (10/10) | 90.9% | 62.3% to 98.4% | 0 | 1 | — | — | 90.0% | Pass | — | — |
| managed-google-kubernetes | 12 | 100.0% (12/12) | 100.0% (12/12) | 100.0% | 75.7% to 100.0% | 0 | 0 | 12 | 0.0% | 90.0% | Pass | — | — |
| managed-heroku-database | 3 | 100.0% (3/3) | 100.0% (3/3) | 100.0% | 43.8% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| manual | 97 | 41.2% (40/97) | 100.0% (40/40) | 41.2% | 32.0% to 51.2% | 0 | 57 | 97 | 4.1% | — | — | — | — |
| maven-relocations | 5 | 100.0% (5/5) | 100.0% (5/5) | 100.0% | 56.6% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| models-anthropic-api | 24 | 100.0% (24/24) | 100.0% (24/24) | 100.0% | 86.2% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| models-aws-bedrock | 97 | 100.0% (97/97) | 100.0% (97/97) | 100.0% | 96.2% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| models-gemini-api | 56 | 94.6% (53/56) | 98.1% (52/53) | 92.9% | 83.0% to 97.2% | 1 | 3 | — | — | 90.0% | Pass | two consecutive weekly precision disagreements | Claim differs |
| models-openai-api | 97 | 100.0% (97/97) | 100.0% (97/97) | 100.0% | 96.2% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| nodejs-schedule | 7 | 100.0% (7/7) | 100.0% (7/7) | 100.0% | 64.6% to 100.0% | 0 | 0 | 7 | 100.0% | 90.0% | Pass | — | — |
| npm-deprecated | 97 | 78.4% (76/97) | 100.0% (76/76) | 78.4% | 69.2% to 85.4% | 0 | 21 | 97 | 51.5% | 90.0% | Hold | below precision floor | — |
| npm-deprecated-versions | 97 | 91.8% (89/97) | 100.0% (89/89) | 91.8% | 84.6% to 95.8% | 0 | 8 | 97 | 95.9% | 90.0% | Pass | — | — |
| npm-version-depth | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | — | — | 90.0% | Hold | below precision floor | — |
| os-releases | 58 | 84.5% (49/58) | 100.0% (49/49) | 84.5% | 73.1% to 91.6% | 0 | 9 | — | — | 90.0% | Hold | below precision floor | — |
| osv | 2 | 0.0% (0/2) | — | 0.0% | 0.0% to 65.8% | 0 | 2 | 2 | 0.0% | 90.0% | Hold | below precision floor | — |
| php-2 | 97 | 96.9% (94/97) | 100.0% (94/94) | 96.9% | 91.3% to 98.9% | 0 | 3 | 97 | 97.9% | 90.0% | Pass | — | — |
| platform-ad-manager | 3 | 0.0% (0/3) | — | 0.0% | 0.0% to 56.2% | 0 | 3 | — | — | 90.0% | Hold | below precision floor | — |
| platform-aws-java | 6 | 0.0% (0/6) | — | 0.0% | 0.0% to 39.0% | 0 | 6 | — | — | 90.0% | Hold | below precision floor | — |
| platform-aws-js | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | — | — | 90.0% | Hold | below precision floor | — |
| platform-azure-servicebus | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | — | — | 90.0% | Hold | below precision floor | — |
| platform-github-rest | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | — | — | 90.0% | Hold | below precision floor | — |
| platform-google-genai | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | — | — | 90.0% | Hold | below precision floor | — |
| pypi-inactive | 27 | 100.0% (27/27) | 100.0% (27/27) | 100.0% | 87.5% to 100.0% | 0 | 0 | 27 | 44.4% | 90.0% | Pass | — | — |
| pypi-status | 22 | 100.0% (22/22) | 100.0% (22/22) | 100.0% | 85.1% to 100.0% | 0 | 0 | 22 | 0.0% | 90.0% | Pass | — | — |
| pypi-yanked | 10 | 100.0% (10/10) | 100.0% (10/10) | 100.0% | 72.2% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| python-release-cycle | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| python-release-lines | 69 | 11.6% (8/69) | 100.0% (8/8) | 11.6% | 6.0% to 21.2% | 0 | 61 | — | — | 90.0% | Hold | below precision floor | — |
| rubygems-archived | 2 | 0.0% (0/2) | — | 0.0% | 0.0% to 65.8% | 0 | 2 | — | — | 90.0% | Hold | below precision floor | — |
| runner-images | 18 | 88.9% (16/18) | 100.0% (16/16) | 88.9% | 67.2% to 96.9% | 0 | 2 | 18 | 0.0% | 90.0% | Hold | below precision floor | — |
| rust-1 | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| rust-2 | 9 | 100.0% (9/9) | 100.0% (9/9) | 100.0% | 70.1% to 100.0% | 0 | 0 | 4 | 100.0% | 90.0% | Pass | — | — |
| security-md-lines | 2 | 100.0% (2/2) | 100.0% (2/2) | 100.0% | 34.2% to 100.0% | 0 | 0 | — | — | 90.0% | Pass | — | — |
| server-software-container | 11 | 0.0% (0/11) | — | 0.0% | 0.0% to 25.9% | 0 | 11 | — | — | 90.0% | Hold | below precision floor | — |
| server-software-database | 19 | 31.6% (6/19) | 100.0% (6/6) | 31.6% | 15.4% to 54.0% | 0 | 13 | — | — | 90.0% | Hold | below precision floor | — |
| server-software-infrastructure | 59 | 79.7% (47/59) | 100.0% (47/47) | 79.7% | 67.7% to 88.0% | 0 | 12 | — | — | 90.0% | Hold | below precision floor | — |
| server-software-java | 3 | 0.0% (0/3) | — | 0.0% | 0.0% to 56.2% | 0 | 3 | — | — | 90.0% | Hold | below precision floor | — |
| serverless-1 | 26 | 100.0% (26/26) | 100.0% (26/26) | 100.0% | 87.1% to 100.0% | 0 | 0 | 26 | 100.0% | 90.0% | Pass | — | — |
| serverless-2 | 25 | 96.0% (24/25) | 100.0% (24/24) | 96.0% | 80.5% to 99.3% | 0 | 1 | 25 | 0.0% | 90.0% | Pass | — | — |
| shell-1 | 2 | 0.0% (0/2) | — | 0.0% | 0.0% to 65.8% | 0 | 2 | 2 | 0.0% | 90.0% | Hold | below precision floor | — |
| terraform-1 | 10 | 0.0% (0/10) | — | 0.0% | 0.0% to 27.8% | 0 | 10 | 10 | 0.0% | 90.0% | Hold | below precision floor | — |
| terraform-3 | 5 | 0.0% (0/5) | — | 0.0% | 0.0% to 43.4% | 0 | 5 | 5 | 0.0% | 90.0% | Hold | below precision floor | — |
| vendor-rds-postgres | 1 | 100.0% (1/1) | 100.0% (1/1) | 100.0% | 20.7% to 100.0% | 0 | 0 | 1 | 0.0% | 90.0% | Pass | — | — |
| vendor-sles | 1 | 0.0% (0/1) | — | 0.0% | 0.0% to 79.3% | 0 | 1 | 1 | 0.0% | 90.0% | Hold | below precision floor | — |
| web-api-removals | 18 | 0.0% (0/18) | — | 0.0% | 0.0% to 17.6% | 0 | 18 | — | — | 90.0% | Hold | below precision floor | — |

<!-- precision:end -->

## Weekly data safety

The safety summary covers automatic registry changes during the previous seven days and the current importer switches. The [JSON summary](https://velella.sh/ebb/accuracy/safety.json) accompanies this page.

<!-- safety-results:start -->

- Week ending: 2026-12-23
- Auto-merged rules: 5
- Rollbacks: 0
- Quarantines: 110
- Importers switched off: 48
- Baseline agreements: 120
- Baseline disagreements: 18
- Current agreements: 133
- Current disagreements: 18

<!-- safety-results:end -->

The initial merge gate replays the December snapshot against the registry after the machine-gates rollout. Seven formerly missing dates became disagreements. The earlier comparison and its triage remain below.

## Recorded results

<!-- accuracy-results:start -->

Ebb bundled data 2026.12.23 · endoflife.date fetched 2026-12-23T16:44:11.031Z

- Compared **168** of **3177** rows across **61** mapped products.
- Exact-day agreement was **88.7%** (149/168).
- Agreement including coarser dates was **91.7%** (154/168).
- [Download the raw benchmark JSON](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/2026-12-23.json).

- Reproduce this report with `node dist/tools/accuracy/compare.js metrics/accuracy/endoflife-2026-12-23.json metrics/accuracy/2026-12-23.json --recorded` and `node dist/tools/accuracy/page.js metrics/accuracy/2026-12-23.json`.

### Outcomes

| Outcome | Rows |
| --- | ---: |
| Agree | 149 |
| Agree at coarser precision | 5 |
| Differ | 14 |
| Missing in Ebb | 247 |
| Missing in endoflife.date | 9 |
| Not comparable | 2753 |

### Results by product

#### alpine-linux

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 5 | 0 | 0 | 0 | 0 | 28 |
| support | 0 | 0 | 0 | 0 | 0 | 33 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 33 |

#### amazon-cdk

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 1 |
| support | 0 | 0 | 0 | 0 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 1 |

#### amazon-corretto

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 15 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 15 |

#### angular

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 14 | 0 | 0 |
| support | 0 | 0 | 0 | 14 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 14 |

#### angularjs

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 9 |
| support | 0 | 0 | 0 | 0 | 0 | 9 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 9 |

#### apache-couchdb

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### apache-maven

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### bazel

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 6 |
| support | 0 | 0 | 0 | 0 | 0 | 6 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 6 |

#### bootstrap

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### bun

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 1 |
| support | 0 | 0 | 0 | 0 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 1 |

#### caddy

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 2 |
| support | 0 | 0 | 0 | 0 | 0 | 2 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 2 |

#### clickhouse

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 24 |
| support | 0 | 0 | 0 | 0 | 0 | 24 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### couchbase-server

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 22 |
| support | 0 | 0 | 0 | 0 | 0 | 22 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 22 |

#### debian

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 18 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 18 |

#### deno

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### django

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 23 | 0 | 0 |
| support | 0 | 0 | 0 | 23 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### dotnet

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 14 |
| support | 0 | 0 | 0 | 0 | 0 | 14 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 14 |

#### drupal

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 23 |
| support | 0 | 0 | 0 | 0 | 0 | 23 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### elixir

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 17 |
| support | 0 | 0 | 0 | 0 | 0 | 17 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 17 |

#### erlang

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### eslint

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 9 | 0 | 1 |
| support | 0 | 0 | 0 | 9 | 0 | 1 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 10 |

#### express

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 5 |
| support | 0 | 0 | 0 | 0 | 0 | 5 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 5 |

#### go

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 26 |
| support | 0 | 0 | 0 | 0 | 0 | 26 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 26 |

#### godot

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 19 |
| support | 0 | 0 | 0 | 0 | 0 | 19 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 19 |

#### gradle

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 9 |
| support | 0 | 0 | 0 | 0 | 0 | 9 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 9 |

#### hibernate-orm

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 16 |
| support | 0 | 0 | 0 | 0 | 0 | 16 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 16 |

#### jquery

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### julia

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 6 |
| support | 0 | 0 | 0 | 0 | 0 | 6 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 6 |

#### kotlin

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### kubernetes

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 35 | 0 | 0 | 2 | 0 | 0 |
| support | 0 | 0 | 0 | 21 | 0 | 16 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 37 |

#### laravel

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 2 | 0 | 0 | 8 | 0 | 0 |
| support | 0 | 0 | 0 | 10 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 10 |

#### log4j

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### magento

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 24 |
| support | 0 | 0 | 0 | 0 | 0 | 24 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### mariadb

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 31 |
| support | 0 | 0 | 0 | 0 | 0 | 31 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 31 |

#### mysql

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 23 |
| support | 0 | 0 | 0 | 0 | 0 | 23 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 23 |

#### nextjs

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 8 |
| support | 0 | 0 | 0 | 0 | 0 | 8 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 8 |

#### nodejs

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 22 | 0 | 1 | 0 | 4 | 3 |
| support | 0 | 0 | 0 | 23 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 30 |

#### nuxt

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 4 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 4 |

#### perl

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 19 |
| support | 0 | 0 | 0 | 0 | 0 | 19 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 19 |

#### php

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 11 | 0 | 0 | 13 | 0 | 0 |
| support | 4 | 0 | 0 | 20 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### phpmyadmin

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### postgresql

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 30 | 0 | 0 | 0 | 0 | 3 |
| support | 0 | 0 | 0 | 0 | 0 | 33 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 33 |

#### powershell

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### protractor

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 7 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

#### python

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 13 | 5 | 0 | 5 | 1 | 0 |
| support | 0 | 0 | 0 | 10 | 0 | 14 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 24 |

#### rails

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 1 | 0 | 1 | 9 | 0 | 0 |
| support | 0 | 0 | 2 | 9 | 0 | 0 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### react-native

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 30 |
| support | 0 | 0 | 0 | 0 | 0 | 30 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 30 |

#### redis

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 13 |
| support | 0 | 0 | 0 | 0 | 0 | 13 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 13 |

#### rhel

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 4 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

#### ruby

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 9 | 0 | 2 | 5 | 1 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 17 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 17 |

#### rust

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 72 |
| support | 0 | 0 | 0 | 0 | 0 | 72 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 72 |

#### spring-boot

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 1 | 0 | 0 | 17 | 3 | 0 |
| support | 0 | 0 | 0 | 0 | 0 | 21 |
| extendedSupport | 7 | 0 | 8 | 3 | 0 | 3 |

#### spring-framework

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 11 |
| support | 0 | 0 | 0 | 0 | 0 | 11 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 11 |

#### terraform

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 18 |
| support | 0 | 0 | 0 | 0 | 0 | 18 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 18 |

#### tomcat

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 10 |
| support | 0 | 0 | 0 | 0 | 0 | 10 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 10 |

#### traefik

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 22 |
| support | 0 | 0 | 0 | 0 | 0 | 22 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 22 |

#### ubuntu

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 3 | 0 | 0 | 0 | 0 | 42 |
| support | 0 | 0 | 0 | 0 | 0 | 45 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 45 |

#### unity

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 21 |
| support | 0 | 0 | 0 | 0 | 0 | 21 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 21 |

#### vue

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 15 |
| support | 0 | 0 | 0 | 0 | 0 | 15 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 15 |

#### wordpress

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 57 |
| support | 0 | 0 | 0 | 0 | 0 | 57 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 57 |

#### zookeeper

| Date field | Agree | Agree at coarser precision | Differ | Missing in Ebb | Missing in endoflife.date | Not comparable |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| eol | 0 | 0 | 0 | 0 | 0 | 7 |
| support | 0 | 0 | 0 | 0 | 0 | 7 |
| extendedSupport | 0 | 0 | 0 | 0 | 0 | 7 |

### Disagreements

- **nodejs 11, eol** — Ebb 2019-06-01, endoflife.date 2019-06-30. Awaiting vendor review. [vendor](https://nodejs.org/en/about/eol) · [vendor](https://nodejs.org/en/about/previous-releases)
- **rails 8.0, eol** — Ebb 2026-11-07, endoflife.date 2027-01-31. Awaiting vendor review. [vendor](https://rubyonrails.org/maintenance)
- **rails 8.0, support** — Ebb 2026-05-07, endoflife.date 2027-01-31. Awaiting vendor review. [vendor](https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement) · [vendor](https://rubyonrails.org/maintenance)
- **rails 8.1, support** — Ebb 2026-10-10, endoflife.date 2027-07-01. Awaiting vendor review. [vendor](https://rubyonrails.org/2025/10/29/new-rails-releases-and-end-of-support-announcement) · [vendor](https://rubyonrails.org/maintenance)
- **ruby 2.5, eol** — Ebb 2021-04-05, endoflife.date 2021-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **ruby 2.6, eol** — Ebb 2022-04-12, endoflife.date 2022-03-31. endoflife.date wrong. Ruby’s branch lifecycle lists the Ebb date in its EOL column, following the end-of-life announcement. [Decision source](https://www.ruby-lang.org/en/downloads/branches/) · [Archive](https://raw.githubusercontent.com/ruby/www.ruby-lang.org/c3364cff1483b42e2f7ca6c90576b7c554b74dff/_data/branches.yml). [vendor](https://www.ruby-lang.org/en/downloads/branches/)
- **spring-boot 1.5, extendedSupport** — Ebb 2020-11-30, endoflife.date 2020-11-06. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/1.5.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-1.5.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.0, extendedSupport** — Ebb 2020-06-30, endoflife.date 2020-06-01. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.0.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.0.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.1, extendedSupport** — Ebb 2021-01-31, endoflife.date 2021-01-30. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.1.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.1.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.2, extendedSupport** — Ebb 2022-01-31, endoflife.date 2022-01-16. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.2.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.2.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.3, extendedSupport** — Ebb 2022-08-31, endoflife.date 2022-08-20. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.3.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.3.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.4, extendedSupport** — Ebb 2023-02-28, endoflife.date 2023-02-23. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.4.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.4.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.5, extendedSupport** — Ebb 2023-08-31, endoflife.date 2023-08-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.5.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.5.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)
- **spring-boot 2.6, extendedSupport** — Ebb 2024-02-29, endoflife.date 2024-02-24. endoflife.date wrong. Spring’s generation API publishes the Ebb date as its commercial support end. [Decision source](https://api.spring.io/projects/spring-boot/generations/2.6.x) · [Archive](https://raw.githubusercontent.com/velella-sh/ebb/main/metrics/accuracy/evidence/spring-boot-2.6.json). [vendor](https://spring.io/projects/spring-boot#support) · [vendor](https://github.com/spring-projects/spring-boot/wiki/Supported-Versions)

<!-- accuracy-results:end -->

## Reproduce the benchmark

From the repository root, run `npm ci` and `npm run build`. The two commands in the results section replay the recorded comparison offline and regenerate the page.

The saved input retains the API fields used by the comparison, the SHA-256 of each original response, and its common fetch time. A new measurement starts with `node dist/tools/accuracy/fetch.js <snapshot.json>`, which reads the currently mapped products. Use the same bundled Ebb registry revision to reproduce the recorded comparison.
