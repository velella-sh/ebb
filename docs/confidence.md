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

## Review criteria

Use `confidence` to store a rule’s qualitative confidence level. The table lists the evidence fields used to evaluate a rule and the information a reviewer must write down.

| Level | Required evidence | Written explanation |
|---|---|---|
| `confirmed` | `sources` cites an official publisher. The date appears on an official source, through a passing `provenance.checks` entry for `date-on-source` or a cited `sources[].pointer`, or a cited `noDeadline` records the lack of a date. `provenance.reviewers` names a reviewer who checked the evidence. There are two independent official documents or one cited document with `singleSource.reason` set to `sole-publisher` and an explanation. | Optional |
| `likely` | `sources` cites an official publisher, with at least one confirmed condition missing. This includes inferred dates, imported rules without a recorded reviewer, and single sources without a documented sole publisher. | `confidenceNote` names what is missing. |
| `tentative` | The claim has a recorded evidence limitation. Without an official source this is the highest allowable level. | `confidenceNote` names the limitation. |

Use the official publisher's URL. Different fragments, queries, and trailing slashes identify the same document. For independent evidence, check that each document establishes the event or date. A page that quotes or links to the original adds no independent support. The offline check can compare cited URLs and recorded outcomes. Reviewers establish what the cited documents say.

Only an official source can carry a qualifying date pointer or support a `noDeadline` entry. If the latest date check failed, verify the source again before raising confidence. Record the identity of the person or agent that reviewed the rule.

| Example | Highest level |
|---|---|
| Official pointer and two documents | `confirmed` |
| Passing date check | `confirmed` |
| Sole publisher documented | `confirmed` |
| No deadline documented | `confirmed` |
| Inferred date | `likely` |
| Importer reviewed by an agent | `confirmed` |
| Missing second document | `likely` |
| Two links to the same official document | `likely` |
| Most recent date check failed | `likely` |
| Only a secondary tracker | `tentative` |

After `npm run build`, run `node dist/tools/confidence-assign.js` for a proposal with the previous and proposed levels and the evidence behind every assignment. Pass `--write` to apply the proposal. Existing lower levels are preserved unless you also pass `--raise`. To verify that a set of registries has explicit, supported confidence, run the command with `--check`.

When reading third-party registry data without an explicit level, Ebb continues to derive a level for compatibility.

## Rule coverage

In the first three columns each cell gives the previous reader's level on 2026-12-05, followed by the number of rules that now store that level explicitly. The last column counts rules without an explicit value. `npm run badges` regenerates the current counts from the registry.

The previous reader could derive `confirmed` from an official-source URL and a review date. The new criteria also require recorded date evidence, a recorded reviewer, and independent support or a documented sole publisher. A lower explicit confirmed count reflects that change of criteria. The rule can still match and carry its original evidence. SBOM enrichment writes a definitive date only for confirmed calendar-day milestones. For example, the node-sass rule continues to match and provide evidence, with its date omitted from the typed SBOM milestone field.

<!-- ebb-confidence-counts:start -->
| Registry | Confirmed | Likely | Tentative | Without explicit |
|---|---:|---:|---:|---:|
| android | 5 / 0 | 1 / 6 | 0 / 0 | 0 |
| ci-images | 5 / 0 | 0 / 5 | 0 / 0 | 0 |
| container | 28 / 0 | 25 / 58 | 4 / 4 | 0 |
| cpp | 5 / 0 | 0 / 5 | 0 / 0 | 0 |
| dart | 14 / 0 | 1 / 15 | 0 / 0 | 0 |
| database | 16 / 0 | 33 / 49 | 2 / 2 | 0 |
| deno | 8 / 0 | 0 / 8 | 0 / 0 | 0 |
| dotnet | 14 / 0 | 9 / 29 | 0 / 0 | 0 |
| elixir | 5 / 0 | 0 / 5 | 0 / 0 | 0 |
| github-actions | 54 / 0 | 0 / 54 | 0 / 0 | 0 |
| go | 14 / 0 | 0 / 14 | 0 / 0 | 0 |
| infrastructure | 0 / 0 | 22 / 22 | 0 / 0 | 0 |
| java | 27 / 0 | 3 / 30 | 0 / 0 | 0 |
| kubernetes | 72 / 0 | 8 / 251 | 0 / 0 | 0 |
| nodejs | 79 / 4 | 4 / 79 | 0 / 0 | 0 |
| npm | 22 / 0 | 68 / 90 | 0 / 0 | 0 |
| osv | 0 / 0 | 2 / 2 | 0 / 0 | 0 |
| php | 25 / 0 | 0 / 25 | 0 / 0 | 0 |
| python | 137 / 1 | 1 / 182 | 0 / 1 | 0 |
| ruby | 19 / 0 | 0 / 19 | 0 / 0 | 0 |
| rust | 5 / 0 | 1 / 6 | 0 / 0 | 0 |
| scala | 3 / 0 | 0 / 3 | 0 / 0 | 0 |
| serverless | 138 / 0 | 0 / 138 | 0 / 0 | 0 |
| shell | 5 / 0 | 2 / 7 | 0 / 0 | 0 |
| swift | 3 / 0 | 0 / 3 | 0 / 0 | 0 |
| terraform | 23 / 0 | 10 / 18 | 0 / 0 | 0 |
| **Total** | 726 / 5 | 190 / 1123 | 6 / 7 | 0 |
<!-- ebb-confidence-counts:end -->
