---
title: 0012 · Group documentation by reader task
description: Primary guides, redirects, and the documentation map for Ebb.
layout: doc
permalink: /decisions/0012-docs-structure/
---

## Reader tasks

| Task | Start here |
| --- | --- |
| Install Ebb | [Quickstart](../QUICKSTART.md) |
| Check a dependency | [Command-line guide](../cli.md) |
| Batch check an SBOM | [SBOM enrichment](../sbom.md) |
| Add a lifecycle check to CI | [GitHub Action quickstart](../QUICKSTART.md#5-github-action-quickstart) |
| Use Ebb with an agent | [MCP server](../mcp.md) |
| Verify published data | [Verify an Ebb release](../verify.md) |
| Declare a project's lifecycle | [Lifecycle declaration file](../lifecycle-file.md) |
| Read the standard | [Ebb Lifecycle Format](../spec/README.md) |
| Contribute a rule | [Writing a rule](../RULES.md) |

Use five navigation groups. **Start** covers installation, runtimes, readers and errors. **Check dependencies** covers the CLI, API, batches, inventories, recommendations and dates. **Integrate** covers CI, agents, offline use and feeds. **Use and verify data** covers releases, freshness, accuracy and coverage. **Standard and contribute** covers declarations, the specification and contributor guides. This page links the publications outside the main navigation.

## Consolidated pages

| Old documents | Current guide |
| --- | --- |
| Trust and verification | [Verify an Ebb release](../verify.md) |
| Browser, Bun, Deno and Edge | [Ebb runtimes](../runtimes.md) |
| Fixed-date evaluation | [Deadlines and fixed-date checks](../upcoming.md#evaluate-at-a-fixed-date) |
| Calendar subscriptions and monthly deadlines | [Upcoming lifecycle deadlines](../upcoming.md) |
| Stale rule review | [Data freshness](../freshness.md#stale-rule-review) |
| Coverage inventories | [Coverage methods](../coverage.md#coverage-inventories) |

Mizzen emits the compatibility redirects from the site configuration. Individual month pages keep their existing addresses. The data bundle page documents bundle contents, formats and attribution. Operational material moved to the verification and freshness guides.

## Boundaries

The specification and its proposals retain their own change process and addresses. The format references stay available for their additional field descriptions, examples and matching guidance. Scorecard guidance remains independent. The generated coverage report, datasets and API routes keep their own build and publication process. Historical reports, integrations, decision records and the API reference keep their published routes.

The baseline from commit [2156bf4](https://github.com/velella-sh/ebb/tree/2156bf4/docs) has 136 Markdown sources, 81 navigation links and 129 public documentation addresses. This includes six implicit routes. Of these addresses, 48 fall outside the original navigation. Templates and the unpublished launch draft are excluded from the route count. The permalink fixture records the complete baseline.

## Maintenance and review

The Ebb maintainers own every guide, redirect and generated collection below.
The last route and example review was **2026-12-19**, based on
[faaf1434](https://github.com/velella-sh/ebb/tree/faaf1434/docs) and
[the documentation review](https://github.com/velella-sh/ebb/issues/2414).
This date covers the inventory and runnable examples. Rule review dates come
from the individual evidence records. Keep historical reports as published.
Review generated pages through their templates and collection definitions in
`mizzen.yml` on each data release.

Before each software release, compare `node dist/tools/docs/docs-inventory.js`
with this table, record new routes and update the review date from the release
checklist. After building, pass the exact candidate archive to
`node dist/tools/docs-examples/check.js --tarball <archive.tgz>`.
After deployment, dispatch **Documentation examples** with the published
npm version and record the run and archive digest in the release checklist.
For a site-only retest, run
`EBB_DOCS_LIVE=1 node --test dist/tests/docs-redirects.test.js`.

The fixed-date and deadline guides shared CLI and TypeScript sections.
The combined guide tests the deadline boundary and drops the stale handwritten
`AsOfClient` declaration and observation-date assumptions. Go and Python share
headings but require different installation steps. Decision and proposal
templates intentionally repeat headings.

## Documentation inventory

- [/spec/evidence-resolution/](/spec/evidence-resolution/)
- [/spec/support-context/](/spec/support-context/)
- [/spec/lifecycle-consequences/](/spec/lifecycle-consequences/)
- [/spec/python-compatibility/](/spec/python-compatibility/)
- [/spec/javascript-compatibility/](/spec/javascript-compatibility/)
- [/spec/database-driver-compatibility/](/spec/database-driver-compatibility/)
- [/spec/gpu-compatibility/](/spec/gpu-compatibility/)
- [/spec/kubernetes-compatibility/](/spec/kubernetes-compatibility/)
- [/spec/decision-diff/](/spec/decision-diff/)
- [/spec/npm-version-depth/](/spec/npm-version-depth/)
- [/spec/pypi-yanked/](/spec/pypi-yanked/)
- [/spec/cargo-yanked/](/spec/cargo-yanked/)
- [/spec/rhel-appstreams/](/spec/rhel-appstreams/)
- [/spec/nuget-version-history/](/spec/nuget-version-history/)
- [/spec/ubuntu-esm-depth/](/spec/ubuntu-esm-depth/)
- [/spec/lambda-consequences/](/spec/lambda-consequences/)
- [/spec/alpine-branches/](/spec/alpine-branches/)
- [/spec/managed-database-depth/](/spec/managed-database-depth/)
- [/spec/hackage-deprecations/](/spec/hackage-deprecations/)
- [/spec/bioconductor-lifecycle/](/spec/bioconductor-lifecycle/)
- [/spec/apple-submission-rules/](/spec/apple-submission-rules/)
- [/spec/web-api-removals/](/spec/web-api-removals/)
- [/spec/hex-retirements/](/spec/hex-retirements/)
- [/spec/maven-relocations/](/spec/maven-relocations/)
- [/spec/serverless-lifecycle/](/spec/serverless-lifecycle/)
- [/spec/managed-kubernetes-depth/](/spec/managed-kubernetes-depth/)
| Original source | Disposition and destination |
| --- | --- |
| _templates/ai-model.md | Kept as a build template. |
| _templates/image.md | Kept as a build template. |
| _templates/data-release.md | Kept as a build template. |
| _templates/deadline-month.md | Kept as a build template. |
| _templates/product.md | Kept as a build template. |
| _templates/release-comparison.md | Kept as a build template. |
| _templates/release-line.md | Kept as a build template. |
| _templates/rule.md | Kept as a build template. |
| 404.md | Reached from this map · [/404.html](/404.html) |
| accuracy.md | Kept in Use and verify data · [/accuracy/](/accuracy/) |
| ai-models.md | Linked from upcoming deadlines · [/ai-models/](/ai-models/) |
| add-a-product.md | Kept in Standard and contribute · [/add-a-product/](/add-a-product/) |
| agent-evals.md | Reached from this map · [/agent-evals/](/agent-evals/) |
| API-STABILITY.md | Reached from this map · [/api-stability/](/api-stability/) |
| api/README.md | Kept in Check dependencies · [/api/](/api/) |
| as-of.md | Merged into [/upcoming/#evaluate-at-a-fixed-date](/upcoming/#evaluate-at-a-fixed-date) |
| benchmarks.md | Reached from this map · [/benchmarks/](/benchmarks/) |
| BROWSER.md | Merged into [/runtimes/#browser](/runtimes/#browser) |
| BUN.md | Merged into [/runtimes/#bun](/runtimes/#bun) |
| calendar.md | Merged into [/upcoming/#subscribable-calendar](/upcoming/#subscribable-calendar) |
| cards.md | Reached from this map · [/cards/](/cards/) |
| check-all.md | Kept in Check dependencies · [/check-all/](/check-all/) |
| cle.md | Reached from this map · [/cle/](/cle/) |
| cli.md | Kept in Check dependencies · [/cli/](/cli/) |
| compare.md | Reached from this map · [/compare/](/compare/) |
| confidence.md | Reached from this map · [/confidence/](/confidence/) |
| conformance.md | Kept in Standard and contribute · [/conformance/](/conformance/) |
| coverage-inventories.md | Merged into [/coverage/](/coverage/) |
| coverage-report.md | Kept in Use and verify data · [/coverage-report/](/coverage-report/) |
| coverage.md | Kept in Use and verify data · [/coverage/](/coverage/) |
| cutoff-report.md | Reached from this map · [/cutoff-report/](/cutoff-report/) |
| data-changelog.md | Reached from this map · [/data-changelog/](/data-changelog/) |
| data-releases.md | Reached from this map · [/data-releases/](/data-releases/) |
| DATA.md | Kept in Use and verify data · [/data/](/data/) |
| dataset.md | Kept in Use and verify data · [/dataset/](/dataset/) |
| deadlines.md | Rule audit · [/deadline-coverage/](/deadline-coverage/) |
| deadlines.md (original calendar) | Merged into [/upcoming/#deadlines-by-month](/upcoming/#deadlines-by-month) |
| decisions/0004-registry-v2.md | Reached from this map · [/decisions/0004-registry-v2/](/decisions/0004-registry-v2/) |
| decisions/0005-lifecycle-importers.md | Reached from this map · [/decisions/0005-lifecycle-importers/](/decisions/0005-lifecycle-importers/) |
| decisions/0006-data-bundle.md | Reached from this map · [/decisions/0006-data-bundle/](/decisions/0006-data-bundle/) |
| decisions/0010-scheduled-end-of-life.md | Reached from this map · [/decisions/0010-scheduled-end-of-life/](/decisions/0010-scheduled-end-of-life/) |
| decisions/0011-check-incomplete-purls.md | Reached from this map · [/decisions/0011-check-incomplete-purls/](/decisions/0011-check-incomplete-purls/) |
| decisions/compatibility-size-budget.md | Reached from this map · [/decisions/compatibility-size-budget/](/decisions/compatibility-size-budget/) |
| decisions/conformance-size-budget.md | Reached from this map · [/decisions/conformance-size-budget/](/decisions/conformance-size-budget/) |
| decisions/infrastructure-size-budget.md | Reached from this map · [/decisions/infrastructure-size-budget/](/decisions/infrastructure-size-budget/) |
| decisions/lifecycle-badge-size-budget.md | Reached from this map · [/decisions/lifecycle-badge-size-budget/](/decisions/lifecycle-badge-size-budget/) |
| decisions/package-diet-budget.md | Reached from this map · [/decisions/package-diet-budget/](/decisions/package-diet-budget/) |
| decisions/pick-version.md | Reached from this map · [/decisions/pick-version/](/decisions/pick-version/) |
| decisions/purl-alias-size-budget.md | Reached from this map · [/decisions/purl-alias-size-budget/](/decisions/purl-alias-size-budget/) |
| decisions/successor-data-budget.md | Reached from this map · [/decisions/successor-data-budget/](/decisions/successor-data-budget/) |
| declared-badge.md | Reached from this map · [/declared-badge/](/declared-badge/) |
| declared.md | Kept in Standard and contribute · [/declared/](/declared/) |
| demo/agent-session/README.md | Reached from this map · [/demo/agent-session/](/demo/agent-session/) |
| demo/agent.md | Reached from this map · [/demo/agent/](/demo/agent/) |
| demo/README.md | Reached from this map · [/demo/](/demo/) |
| DENO.md | Merged into [/runtimes/#deno-and-jsr](/runtimes/#deno-and-jsr) |
| EDGE.md | Merged into [/runtimes/#edge-and-workers](/runtimes/#edge-and-workers) |
| endoflife-compat.md | Reached from this map · [/endoflife-compat/](/endoflife-compat/) |
| ERRORS.md | Kept in Start · [/errors/](/errors/) |
| explorer.md | Kept in Check dependencies · [/explorer/](/explorer/) |
| extended-support.md | Reached from this map · [/extended-support/](/extended-support/) |
| formats/compat.v1.md | Reached from this map · [/formats/compat.v1/](/formats/compat.v1/) |
| formats/image-variants.v1.md | Reached from this map · [/formats/image-variants-v1/](/formats/image-variants-v1/) |
| formats/prediction.v1.md | Reached from this map · [/formats/prediction.v1/](/formats/prediction.v1/) |
| freshness.md | Kept in Use and verify data · [/freshness/](/freshness/) |
| gaps.md | Reached from this map · [/gaps/](/gaps/) |
| go.md | Reached from this map · [/go/](/go/) |
| identifiers.md | Reached from this map · [/identifiers/](/identifiers/) |
| image-variants.md | Reached from this map · [/image-variants/](/image-variants/) |
| images.md | Linked from official image base distributions · [/images/](/images/) |
| IMPORTERS.md | Reached from this map · [/importers/](/importers/) |
| server-software-coverage.md | Reached from runtime coverage · [/server-software-coverage/](/server-software-coverage/) |
| jvm-coverage.md | Reached from this map · [/jvm-coverage/](/jvm-coverage/) |
| index.md | Kept in Start · [/](/) |
| integrations.md | Reached from this map · [/integrations/](/integrations/) |
| LABELS.md | Reached from this map · [/labels/](/labels/) |
| launch/spec.md | Kept as an unpublished draft. |
| lifecycle-file.md | Kept in Standard and contribute · [/lifecycle-file/](/lifecycle-file/) |
| listings.md | Reached from this map · [/listings/](/listings/) |
| mcp.md | Kept in Integrate · [/mcp/](/mcp/) |
| MIGRATION-0.2.md | Reached from this map · [/migration-0.2/](/migration-0.2/) |
| MIGRATION-canonical-purls.md | Reached from this map · [/migration-canonical-purls/](/migration-canonical-purls/) |
| monitoring.md | Reached from this map · [/monitoring/](/monitoring/) |
| offline.md | Kept in Integrate · [/offline/](/offline/) |
| openeox.md | Reached from this map · [/openeox/](/openeox/) |
| pick-version.md | Kept in Check dependencies · [/pick-version/](/pick-version/) |
| predict.md | Reached from this map · [/predict/](/predict/) |
| products/by-ecosystem.md | Reached from this map · [/products/by-ecosystem/](/products/by-ecosystem/) |
| products/by-status.md | Reached from this map · [/products/by-status/](/products/by-status/) |
| products/index.md | Reached from this map · [/products/](/products/) |
| python.md | Reached from this map · [/python/](/python/) |
| QUICKSTART.md | Kept in Integrate · [/quickstart/](/quickstart/) |
| readers.md | Kept in Start · [/readers/](/readers/) |
| readiness.md | Kept in Start · [/readiness/](/readiness/) |
| unpatched-after-eol.md | Linked from measured release lines · [/unpatched-after-eol/](/unpatched-after-eol/) |
| release-comparisons.md | Reached from this map · [/release-comparisons/](/release-comparisons/) |
| renovate.md | Kept in Integrate · [/renovate/](/renovate/) |
| unmaintained-evidence.md | Reached from this map · [/unmaintained-evidence/](/unmaintained-evidence/) |
| result-model.md | Reached from this map · [/result-model/](/result-model/) |
| rules-for.md | Kept in Check dependencies · [/rules-for/](/rules-for/) |
| RULES.md | Kept in Standard and contribute · [/rules/](/rules/) |
| runtime-support.md | Reached from this map · [/runtime-support/](/runtime-support/) |
| runtimes.md | Kept in Start · [/runtimes/](/runtimes/) |
| sbom.md | Kept in Check dependencies · [/sbom/](/sbom/) |
| scanners.md | Reached from this map · [/scanners/](/scanners/) |
| schema-evolution.md | Reached from this map · [/schema-evolution/](/schema-evolution/) |
| scorecard.md | Reached from this map · [/scorecard/](/scorecard/) |
| site-data.md | Reached from this map · [/site-data/](/site-data/) |
| SIZE.md | Reached from this map · [/size/](/size/) |
| skills.md | Kept in Integrate · [/skills/](/skills/) |
| source-heal.md | Reached from this map · [/source-heal/](/source-heal/) |
| sources-of.md | Reached from this map · [/sources/](/sources/) |
| spec/CHANGELOG.md | Reached from this map · [/spec/changelog/](/spec/changelog/) |
| spec/component-data.md | Reached from this map · [/spec/component-data/](/spec/component-data/) |
| spec/conformance-claims.md | Reached from this map · [/spec/conformance-claims/](/spec/conformance-claims/) |
| spec/declaration.md | Reached from this map · [/spec/declaration/](/spec/declaration/) |
| spec/distribution.md | Reached from this map · [/spec/distribution/](/spec/distribution/) |
| spec/events.md | Reached from this map · [/spec/events/](/spec/events/) |
| spec/evidence.md | Reached from this map · [/spec/evidence/](/spec/evidence/) |
| spec/incremental-data-updates.md | Reached from this map · [/spec/incremental-data-updates/](/spec/incremental-data-updates/) |
| spec/lifecycle-consequences.md | Reached from this map · [/spec/lifecycle-consequences/](/spec/lifecycle-consequences/) |
| spec/python-compatibility.md | Reached from this map · [/spec/python-compatibility/](/spec/python-compatibility/) |
| spec/mapping.md | Reached from this map · [/spec/mapping/](/spec/mapping/) |
| spec/matching.md | Reached from this map · [/spec/matching/](/spec/matching/) |
| spec/predictions.md | Reached from this map · [/spec/predictions/](/spec/predictions/) |
| spec/proposals/0000-template.md | Reached from this map · [/spec/proposals/template/](/spec/proposals/template/) |
| spec/proposals/0001-extended-support.md | Reached from this map · [/spec/proposals/0001-extended-support/](/spec/proposals/0001-extended-support/) |
| spec/proposals/0002-predictions.md | Reached from this map · [/spec/proposals/0002-predictions/](/spec/proposals/0002-predictions/) |
| spec/proposals/0003-historical-projection.md | Reached from this map · [/spec/proposals/0003-historical-projection/](/spec/proposals/0003-historical-projection/) |
| spec/proposals/0004-component-identifiers.md | Reached from this map · [/spec/proposals/0004-component-identifiers/](/spec/proposals/0004-component-identifiers/) |
| spec/proposals/0005-schema-addresses.md | Reached from this map · [/spec/proposals/0005-schema-addresses/](/spec/proposals/0005-schema-addresses/) |
| spec/proposals/0006-declaration-discovery.md | Reached from this map · [/spec/proposals/0006-declaration-discovery/](/spec/proposals/0006-declaration-discovery/) |
| spec/proposals/0007-declaration-projection.md | Reached from this map · [/spec/proposals/0007-declaration-projection/](/spec/proposals/0007-declaration-projection/) |
| spec/proposals/README.md | Reached from this map · [/spec/proposals/](/spec/proposals/) |
| spec/README.md | Kept in Standard and contribute · [/spec/](/spec/) |
| spec/rule.md | Reached from this map · [/spec/rule/](/spec/rule/) |
| spec/schemas.md | Reached from this map · [/schemas/lifecycle/](/schemas/lifecycle/) |
| spec/versioning.md | Reached from this map · [/spec/versioning/](/spec/versioning/) |
| stale.md | Merged into [/freshness/#stale-rule-review](/freshness/#stale-rule-review) |
| static-api.md | Kept in Integrate · [/static-api/](/static-api/) |
| successors.md | Reached from this map · [/successors/](/successors/) |
| migrations.md | Check dependencies · [/migrations/](/migrations/) |
| tide-report.md | Reached from this map · [/tide-report/](/tide-report/) |
| tide-report/2026-12.md | Reached from this map · [/tide-report/2026-12/](/tide-report/2026-12/) |
| trust.md | Merged into [/verify/](/verify/) |
| TYPES.md | Reached from this map · [/types/](/types/) |
| upcoming.md | Kept in Check dependencies · [/upcoming/](/upcoming/) |
| upgrade-rules.md | Reached from this map · [/upgrade-rules/](/upgrade-rules/) |
| validate.md | Reached from this map · [/validate/](/validate/) |
| vendor-drift.md | Kept in Use and verify data · [/vendor-drift/](/vendor-drift/) |
| verify.md | Kept in Use and verify data · [/verify/](/verify/) |
| vers.md | Reached from this map · [/vers/](/vers/) |
| automated-merge-threat-model.md | Reached from this map · [/automated-merge-threat-model/](/automated-merge-threat-model/) |
| ci-surface-migration.md | Reached from this map · [/ci-surface-migration/](/ci-surface-migration/) · [xeol](/ci-surface-migration/#xeol-replacement-workflow) · [pre-commit](/ci-surface-migration/#pre-commit-hooks) |
| decisions/0012-docs-structure.md | Kept in Standard and contribute · [/decisions/0012-docs-structure/](/decisions/0012-docs-structure/) |
| decisions/0013-no-data-exit-code.md | Reached from this map · [/decisions/0013-no-data-exit-code/](/decisions/0013-no-data-exit-code/) |
| decisions/0014-range-verdicts.md | Reached from this map · [/decisions/0014-range-verdicts/](/decisions/0014-range-verdicts/) |
| decisions/runtime-baseline-0.2.7.md | Reached from this map · [/decisions/runtime-baseline-0.2.7/](/decisions/runtime-baseline-0.2.7/) |
| decisions/thin-registries.md | Reached from this map · [/decisions/thin-registries/](/decisions/thin-registries/) |
| formats/release-history.v1.md | Reached from this map · [/formats/release-history/](/formats/release-history/) |
| formats/release-metadata.v1.md | Reached from this map · [/formats/release-metadata/](/formats/release-metadata/) |
| helm-charts.md | Kept in Standard and contribute · [/helm-charts/](/helm-charts/) |
| pep440.md | Kept in Check dependencies · [/pep440/](/pep440/) |
| read-cle-openeox.md | Reached from this map · [/read-cle-openeox/](/read-cle-openeox/) |
| depth-review.md | [Depth-first roadmap review](/depth-review/) from the release checklist |
| release-verification-0.2.2.md | Reached from this map · [/release-verification/0.2.2/](/release-verification/0.2.2/) |
| release-verification-0.2.3.md | Reached from this map · [/release-verification/0.2.3/](/release-verification/0.2.3/) |
| release-verification-0.2.4.md | Reached from this map · [/release-verification/0.2.4/](/release-verification/0.2.4/) |
| release-verification-0.2.5.md | Reached from this map · [/release-verification/0.2.5/](/release-verification/0.2.5/) |
| repo-scan-report.md | Kept in Use and verify data · [/repo-scan-report/](/repo-scan-report/) |
| spec/proposals/0008-calendar-days.md | Reached from this map · [/spec/proposals/0008-calendar-days/](/spec/proposals/0008-calendar-days/) |
| spec/proposals/0009-reader-verification.md | Reached from this map · [/spec/proposals/0009-reader-verification/](/spec/proposals/0009-reader-verification/) |
| spec/proposals/0010-automated-evidence.md | Reached from this map · [/spec/proposals/0010-automated-evidence/](/spec/proposals/0010-automated-evidence/) |
| spec/proposals/0011-rule-fields.md | Reached from this map · [/spec/proposals/0011-rule-fields/](/spec/proposals/0011-rule-fields/) |
