---
title: Structured successors
description: Read evidence-backed replacement packages, supported release lines, and API migration targets from Ebb.
layout: doc
permalink: /successors/
---

Ebb records structured migration targets when a lifecycle source identifies a package, supported release line, or API version. Each item supplies the target's canonical Package URL (PURL), display name, relationship, and a note where the migration needs context.

| Kind | Relationship |
| --- | --- |
| `successor` | The project directs users to a follow-up package, API, or managed runtime identifier. |
| `upgrade` | The same component has a newer supported release or API version. |
| `alternative` | A different package or product is an option for the same job. |

## Read the target

The library's [replacement helpers](/rules-for/) match a source PURL and version. `replacementFor()` returns a PURL or readable guidance. `replacementsFor()` returns the structured candidates from the first matching rule with such data.

```ts
import { replacementFor, replacementsFor, rulesFor } from "@velella/ebb";

const component = "pkg:pypi/superlinked";
const version = "5.0.0";
const guidance = replacementFor(component, version);
const candidates = replacementsFor(component, version);
const rule = rulesFor(component).find((entry) => entry.id === "python.package.superlinked.deprecated");

console.log(guidance, candidates[0]?.purl, rule?.requires?.python);
// The candidate is pkg:pypi/sie-sdk and requires Python 3.12 or later.
```

The [MCP server](/mcp/) exposes the same guidance and candidates in the `replacement_for` tool. Use the rule returned by `rulesFor()` or the [static API](/static-api/) when you need the rule's evidence and runtime requirements.

Pass `{ details: true }` to `replacementFor()` to read the guidance, candidates, and any documented absence together. A rule can carry `noSuccessor` when its cited vendor evidence states that no successor is named or documents a removal without a replacement. A matching absence appears with empty `replacements`, its reason, and its source URL. An empty list without that field leaves the evidence unresolved. `ebb replacement --json` and the MCP tool return the same fields. Symbol-level evidence stays available from `rulesFor()`.

## Evaluate a migration

Follow the [inflight and uuid migration guides](/migrations/) to check a locked version and exercise its replacement.

1. Match the source package and version, and read the relevant rule's sources and migration steps.
2. Resolve the target PURL in the package registry. If the candidate has a [VERS range](/vers/), select an available version within it and check the target's lifecycle status.
3. Check the rule's optional `requires.node` or `requires.python` against your pinned runtime. These fields record a minimum. Check the chosen release's package metadata for any further constraints. When the rule lists multiple alternatives, verify each candidate separately.
4. Verify changes to imports, APIs, and configuration in a clean install and with the project's tests. A Kubernetes API target represents a Kubernetes resource kind and API version. A Lambda target represents the provider's runtime identifier.

Next.js 16, Angular 22, and Django 5.2 illustrate minimum runtime versions. Check each upstream support matrix for upper limits and supported release lines. [Next.js 16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16), [Angular compatibility](https://angular.dev/reference/versions), [Django 5.2 release notes](https://docs.djangoproject.com/en/5.2/releases/5.2/)

An empty candidate list leaves the text guidance as the consumer's starting point. A candidate without `vers` names a target whose compatible version still needs to be selected for the project.

A Maven relocation names the target coordinates. Read the affected version’s POM for the target version. A relocation without a `version` element keeps the original version. For example, MySQL Connector/J 8.0.33 moves from `mysql:mysql-connector-java` to `com.mysql:mysql-connector-j` at 8.0.33. [Maven relocation reference](https://maven.apache.org/pom.html#relocation) · [MySQL 8.0.33 POM](https://repo1.maven.org/maven2/mysql/mysql-connector-java/8.0.33/mysql-connector-java-8.0.33.pom)

For older Spring Boot lines outside open-source support, the structured upgrade target is Spring Boot 4.1.x. Choose its latest general-availability patch and use Java 17 or later. Follow the vendor's staged migration guidance when crossing major versions. Spring lists 4.1.x open-source support through July 31, 2027. [Spring Boot 4.1 support dates](https://api.spring.io/projects/spring-boot/generations/4.1.x) · [Spring Boot 4.1 system requirements](https://docs.spring.io/spring-boot/4.1/system-requirements.html) · [Upgrade guide](https://docs.spring.io/spring-boot/upgrading.html)

## Coverage

The [successor audit](https://github.com/velella-sh/ebb/blob/main/tools/rules/successors-audit.ts) counts structured targets, evidence of absence, text-only guidance, and rules with neither. Text classification flags possible evidence of absence for review. Run `npm run build` and `node dist/tools/rules/successors-audit.js --json` from a checkout to reproduce the counts or pass `--registry` to inspect a saved snapshot. Add `--require-complete` to fail when any lifecycle rule lacks structured successor evidence.

The 2026-12-05 successor candidate audit covered 922 rules. It found structured targets for 638 entries and explicit absence for 10. Another 181 carried text-only guidance, and 93 had neither field. The strict check reports 274 unresolved entries.

After the full-coverage pass on 2026-12-06, the audit covers 2,666 rules: 1,491 carry structured `replacements`, 1,175 carry an explicit `noSuccessor` absence (`vendor-names-none` or `removed-without-replacement` with a cited source), 0 are text-only, and 0 have neither. `tests/successors/coverage.test.ts` enforces zero unresolved lifecycle rules in CI.

The following audit compares the 892-rule registry from November 28, 2026 before and after the structured successor update.

| Candidate class | Before | After |
| --- | ---: | ---: |
| Installable package | 1 | 0 |
| Same-component release line | 113 | 4 |
| API version | 34 | 2 |
| Product | 0 | 0 |
| Explicitly no target | 5 | 5 |
| Needs review | 494 | 219 |
| **Text-only total** | **647** | **230** |

The historic roadmap count of 757 used every non-empty text replacement in the 2026-11-26 snapshot, including 151 rules that had structured candidates. The text-only count for that snapshot was 606. See the [audit record](https://github.com/velella-sh/ebb/issues/693) for the revisions and replay command.

Remaining text-only guidance includes native functions and configuration changes, unnamed vendor targets, and intermediate API versions the vendor has since removed. For named package successors, the audit leaves the compatible version open when the source provides no shared API range. For example, the published migration notes for Pragmatic drag and drop, dnd-kit, tox, Celery, Hatch, PDM, runipy, and SIE SDK identify the targets and describe workflow changes.

The audit classifies the affected cloud and infrastructure registries as follows.

| Ecosystem | Text-only before | Text-only after |
| --- | ---: | ---: |
| Serverless | 134 | 0 |
| Kubernetes | 80 | 6 |
| Terraform | 33 | 2 |
| Database | 30 | 0 |
| Container | 48 | 11 |

The available container targets include Amazon Linux 2023, Ubuntu 24.04 LTS, Alpine Linux 3.22, and official image tags. The remaining entries cover Dockerfile instructions, Debian 11 paid ELTS, and Ubuntu paid extended support. For the remaining Ubuntu rules, the current supported release schedule gives no newer standard-support line that outlasts their full paid-extension windows. The remaining Terraform entries are HCL expression or function rewrites. The Kubernetes entries cover an admission-policy migration, chart-specific destinations, and intermediary API versions. [Ubuntu release cycle](https://ubuntu.com/about/release-cycle), [Kubernetes API migration guide](https://kubernetes.io/docs/reference/using-api/deprecation-guide/)

The December 3, 2026 review identified Python 3.11 as the oldest supported branch for older Python versions. For the scheduled Python 3.11 through 3.14 cutoffs, the structured candidate is the next published branch, whose support is scheduled to continue past the source branch's cutoff. Bun's 0.x and 1.0.x rules name the exact 1.4.5 security release. The Bun project recommends the latest stable release and publishes no maintenance end date for the 1.4 line. [Python version status](https://devguide.python.org/versions/), [Bun 1.4.5 security release](https://bun.com/blog/release-notes/bun-v1.4.5), [Bun stable upgrade guide](https://bun.com/guides/util/upgrade)

The December 5, 2026 audit still lists 11 text-only GitHub Actions rules. Four describe workflow commands that migrate to environment files. The others cover Go dependency submission, package deletion, and JavaScript starter actions without a published Node.js 24 tag. The separately tracked `actions/publish-immutable-action` publishes an OCI container. GitHub's `actions/publish-action` v0.4.0 uses Node.js 24 and updates Git tags. Check a published tag and its manifest before adding a successor. [Workflow environment files](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#environment-files), [Immutable publish action](https://github.com/actions/publish-immutable-action/blob/v0.0.4/README.md), [Tag publish action](https://github.com/actions/publish-action/blob/v0.4.0/README.md), [Tag publish action manifest](https://github.com/actions/publish-action/blob/v0.4.0/action.yml)

| Action | Latest listed release or tag reviewed | Runtime in the tagged manifest |
| --- | --- | --- |
| `actions/go-dependency-submission` | [v2.0.3](https://github.com/actions/go-dependency-submission/releases/tag/v2.0.3) | [Node.js 20](https://github.com/actions/go-dependency-submission/blob/f35d5c9af13ce9cc32f7930b171e315e878f6921/action.yml) |
| `actions/delete-package-versions` | [v5.0.0](https://github.com/actions/delete-package-versions/releases/tag/v5.0.0) | [Node.js 20](https://github.com/actions/delete-package-versions/blob/e5bc658cc4c965c472efe991f8beea3981499c55/action.yml) |
| `actions/hello-world-javascript-action` | [v1.1](https://github.com/actions/hello-world-javascript-action/releases/tag/v1.1) | [Node.js 12](https://github.com/actions/hello-world-javascript-action/blob/ad41a6c27317e688719c813b0d6a25685a9bce54/action.yml) |
| `actions/javascript-action` | [v1.0.1](https://github.com/actions/javascript-action/tree/v1.0.1) | [Node.js 12](https://github.com/actions/javascript-action/blob/4be183afbd08ddadedcf09f17e8e112326894107/action.yml) |
| `actions/publish-immutable-action` | [v0.0.4](https://github.com/actions/publish-immutable-action/releases/tag/v0.0.4) | [Node.js 20](https://github.com/actions/publish-immutable-action/blob/4bc8754ffc40f27910afb20287dbbbb675a4e978/action.yml) |

Two same-component release suggestions still need different evidence.

- Debian 11's existing paid ELTS window ends in 2031. Debian 13's project-supported LTS window ends in 2030. Confirm the target's vendor-supported window before recommending a release at the end of ELTS. [Debian release schedule](https://www.debian.org/releases/index)
- On December 5, 2026, Eclipse Adoptium listed Java 27 as its latest generally available feature release. The Java 27 rule advises waiting for Temurin 28 general availability before upgrading and checking project compatibility before moving to the older Java 25 LTS. [Adoptium release catalogue](https://api.adoptium.net/v3/info/available_releases) · [Oracle Java SE roadmap](https://www.oracle.com/java/technologies/java-se-support-roadmap.html)

For FlowSchema and PriorityLevelConfiguration, the structured candidate is stable v1 on Kubernetes 1.29 or later. The Kubernetes migration guide records the historical v1beta2 path for earlier clusters. [Kubernetes API migration guide](https://kubernetes.io/docs/reference/using-api/deprecation-guide/#flow-control-resources)

### Reading the installed result

For a matching version, inspect each entry in `check(purl, version).matches`. The optional `noSuccessor` field carries the recorded reason and source. Read `migration` for ordered steps and verification commands and `requires` for runtime minimums. A missing candidate alone says nothing about a project's plans.

The [coverage snapshot](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/successors.json) compares the registry with v0.2.7. The number of rules with structured targets rose from 1,566 to 1,579. All 13 additions are npm notices where every covered version names the same target. For example, header-case 3.0.0 directs users to import trainCase from change-case. The notices for hoek, lodash.template and @hapi/address differ across versions and need separate range review.

The audit counts recorded absence markers in `noSuccessor`. The snapshot separates 1,147 cited absences with a passing source claim from 338 follow-ups. A passing claim confirms the lifecycle event. It cannot prove that a project will never name a successor. Check the pinned scan findings in `canary.priorityReview` first, then review the remaining IDs by action.

- `review-guidance` flags replacement text or possible migration language. Compare the notice for each covered version with the proposed target before changing the rule.
- `verify-source` calls for replaying the source claim under the recorded reviewer.
- `cite-absence` calls for a matching citation or a verified target.

Run the JSON audit on both revisions using the same built tool and assembled registry files. For each ecosystem subtract the baseline structured count to get the change. Count follow-ups as unresolved and subtract those with absence markers from the raw absence count. After building, run `node --test dist/tests/packed-check-statuses.test.js` to compare the five guidance fields with the registry across component cases in a fresh tarball installation. Source-only cases require a source scan and stay outside this check.
