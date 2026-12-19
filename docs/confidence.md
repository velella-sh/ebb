---
title: "Confidence levels"
description: "How Ebb classifies rule confidence into confirmed, likely, and tentative tiers, reviewer criteria, and live coverage counts."
layout: doc
permalink: /confidence/
---

# Confidence levels

Every answer in Ebb says how far it can be trusted. Rather than arbitrary decimal percentages that imply false precision, Ebb uses three qualitative confidence tiers: `confirmed`, `likely`, and `tentative`.

Every match returned by `check()`, displayed by the CLI, answered by the MCP server, and published in the static API carries its confidence level.

---

## Evidence gates

| Level | Recorded evidence |
| --- | --- |
| `confirmed` | Every required gate passed and the claim was found on an authoritative source. |
| `likely` | Every required gate passed and the claim was found only on a secondary or index source. |
| `tentative` | The claim was inferred or the recorded gates do not establish it. |

The producer records the check-set name and version in `provenance.reviewer`. Importer and production method identify how the rule was drafted. Rules with failed or skipped required gates are blocked from promotion. Older rules with no current trail still expose a historically supplied confidence value. When a rule has no supplied level or sufficient trail, the reader derives `tentative`.

After building, run `node dist/tools/rules/confidence-assign.js` to report the derived levels. Pass `--write` to persist them or `--check` to validate the stored values against the recorded trail. A stored `tentative` level carries a `confidenceNote`. When a historical rule cannot be re-verified, the migration preserves its previous confidence statement and readers derive `tentative` from the failed replay. Existing CLE, OpenEoX and SBOM projections continue to use the historical statements. [Lifecycle Format evidence specification](https://velella.sh/ebb/spec/evidence/)

## Rule coverage

In the first three columns each cell gives the previous reader's level on 2026-12-05, followed by the number of rules that now store that level explicitly. The last column counts rules without an explicit value. `npm run badges` regenerates the current counts from the registry.

The 2026-12-08 gate replay evaluated all 2,919 rules. It confirmed 14, including one registry flag promoted from `likely`, and recorded missing or failed evidence for the other 2,905. A tentative rule can still match and carry its original evidence. SBOM enrichment writes a definitive date only for confirmed calendar-day milestones. [Migration counts](https://github.com/velella-sh/ebb/blob/main/metrics/confidence/before-after.json)

<!-- ebb-confidence-counts:start -->
| Registry | Confirmed | Likely | Tentative | Without explicit |
|---|---:|---:|---:|---:|
| android | 5 / 1 | 1 / 6 | 0 / 0 | 0 |
| ci-images | 5 / 1 | 0 / 4 | 0 / 0 | 0 |
| container | 28 / 25 | 25 / 65 | 4 / 4 | 0 |
| cpp | 5 / 8 | 0 / 0 | 0 / 0 | 0 |
| dart | 14 / 15 | 1 / 0 | 0 / 0 | 0 |
| database | 16 / 139 | 33 / 55 | 2 / 2 | 0 |
| deno | 8 / 0 | 0 / 8 | 0 / 0 | 0 |
| distro | 0 / 0 | 0 / 0 | 0 / 0 | 0 |
| dotnet | 14 / 791 | 9 / 37 | 0 / 0 | 0 |
| elixir | 5 / 7 | 0 / 0 | 0 / 0 | 0 |
| github-actions | 54 / 0 | 0 / 120 | 0 / 0 | 0 |
| go | 14 / 195 | 0 / 14 | 0 / 0 | 0 |
| helm-charts | 0 / 2 | 0 / 38 | 0 / 0 | 0 |
| infrastructure | 0 / 0 | 22 / 22 | 0 / 0 | 0 |
| java | 27 / 22 | 3 / 30 | 0 / 0 | 0 |
| kubernetes | 72 / 212 | 8 / 42 | 0 / 0 | 0 |
| nodejs | 79 / 8 | 4 / 75 | 0 / 0 | 0 |
| npm | 22 / 296 | 68 / 28 | 0 / 0 | 0 |
| osv | 0 / 1 | 2 / 1 | 0 / 0 | 0 |
| php | 25 / 262 | 0 / 8 | 0 / 0 | 0 |
| python | 137 / 64 | 1 / 122 | 0 / 1 | 0 |
| ruby | 19 / 12 | 0 / 7 | 0 / 0 | 0 |
| rust | 5 / 4 | 1 / 6 | 0 / 0 | 0 |
| scala | 3 / 5 | 0 / 4 | 0 / 0 | 0 |
| serverless | 138 / 116 | 0 / 22 | 0 / 0 | 0 |
| shell | 5 / 1 | 2 / 7 | 0 / 0 | 0 |
| swift | 3 / 3 | 0 / 3 | 0 / 0 | 0 |
| terraform | 23 / 5 | 10 / 18 | 0 / 0 | 0 |
| **Total** | 726 / 2195 | 190 / 742 | 6 / 7 | 0 |
<!-- ebb-confidence-counts:end -->
