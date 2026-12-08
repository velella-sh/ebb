---
title: "Lifecycle importers"
description: "An importer reads one authoritative, machine-readable source and drafts lifecycle rules from it."
layout: doc
permalink: /importers/
---

An importer reads one authoritative, machine-readable source and drafts [lifecycle rules](RULES.md) from it. Importers exist so the registry grows from sources instead of being typed in by hand. They are maintainer tooling: scans never run them, never use the network, and never read their drafts. The decision behind them is [Decision 0005](decisions/0005-lifecycle-importers.md).

Two rules hold for every importer:

- **Importers produce drafts.** Promotion runs the evidence gates and writes passing drafts to the registry in a data pull request. The auto-promote workflow will merge eligible pull requests after the safety checks pass ([#1861](https://github.com/velella-sh/ebb/issues/1861)). Blocked drafts retain their gate results.
- **Drafts are marked unreviewed.** The runner stamps every draft with `provenance.reviewer: "pending-review"`, and a test fails if that value ever appears in a bundled registry.

## The workflow

```bash
npm ci && npm run build

# 1. Draft rules from the source (network)
node dist/tools/importers/run.js nodejs-schedule --out drafts.json

# 2. See exactly what would change in the registry
node dist/tools/importers/diff.js drafts.json registry/nodejs.json

# 3. Write the pull-request description, with an evidence table
node dist/tools/importers/pr-body.js drafts.json registry/nodejs.json --out body.md
```

`run.js --list` lists the importers. `diff.js` exits with 10 when there are changes, 0 when there are none, and 1 on an error. Only `run.js` uses the network.

### Reviewing drafts

The diff classifies each draft as **added**, **changed** (split into dates, sources, and other fields), **removed**, or **unchanged**, and flags **duplicates**: a draft with the same component and versions as an existing rule under a different id. Applying a draft means overlaying the fields the importer sets on the existing rule, so fields an importer never sets (migration steps, usage matchers, hand-written text) are never reported and never lost.

### Disagreements between sources

When two importers draft a rule for the same component and affected versions (same `purl` and `vers`) but differ in the event or the deadline, neither draft wins. The weekly workflow's `disagreements` job runs `node dist/tools/importers/disagreements.js all-drafts/*/drafts.json` over every importer's drafts and opens one issue per component with both claims and their sources, for resolution against the cited evidence. Each issue holds a `ebb-source-disagreement` marker: a component with an open or closed issue is not filed again, and at most 10 are open at once. The command exits with 10 when it finds a disagreement; `--dry-run` prints without opening issues.

### Freshness targets

Every importer has a freshness target in [`tools/importers/freshness.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/freshness.json): the most days that may pass before a rule drafted from that source is reviewed again. Freshness is the newest `provenance.reviewedAt` among registry rules whose `provenance.importer` is that importer, measured from committed files only. The accuracy dashboard lists every source with its target, its age, and `met`, `missed`, or `no reviewed rules` (hand-written rules carry no importer, so a source with none shows that instead of a pass). The Monday `freshness` job in [`sources.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/sources.yml) runs `node dist/tools/importers/freshness.js` and opens one issue per missed source, carrying an `ebb-source-freshness` marker; a source with an open issue is not filed again, and at most 10 are open at once. The command exits with 10 on a miss; `--dry-run` prints without opening issues. To change a target, edit the JSON file in a pull request and say why; a new importer needs an entry, and a test fails without one.

Promotion keeps the rule ID and importer attribution, records the source evidence, and replays the versioned gates against the proposed registry. The gate set records its identity and verification day for passing rules. The recorded outcomes determine confidence. Rules with failing checks remain drafts with reasons attached.

If you compare a draft with the registry and decide the registry should stay as it is (the draft overlaps a hand-written rule, or drops sources and wording you reviewed), acknowledge that exact draft instead of leaving the pull request open: `node dist/tools/importers/diff.js drafts.json registry/<ecosystem>.json --fingerprints` prints one `"<importer>:<rule id>": "<fingerprint>"` line per draft that still shows as added or changed. Add those lines to `acknowledged` in [`tools/importers/acknowledged.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/acknowledged.json) and a sentence for each in `reasons`. An acknowledged draft is counted as acknowledged, not added or changed, so it no longer opens the weekly pull request. The fingerprint covers the drafted claims and sources. Fetch dates and provenance can change while the same draft stays acknowledged.

Do not remove a rule only because an importer stopped drafting it. A source can stop listing something because the thing is gone, and a retired image or release is exactly what an old workflow needs to be told about. The diff reports such rules as "no longer drafted"; remove one only when its fact is no longer true.

## The weekly run

[`importers.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/importers.yml) runs every importer that has a registry file each Tuesday (and on manual dispatch), except importers whose source rejects automated fetches (`android-1`) and importers whose drafts nothing can use yet (`kubernetes-2` and `rust-2`), and the Terraform provider importers that run in the separate monthly schema workflow; see their rows below. For each one it drafts rules, compares them with the registry, and, only when they differ, opens or updates one pull request on the branch `importers/<importer-id>`. The pull request adds `importer-drafts/<importer-id>.json` and the evidence table from `pr-body.js`; it never edits `registry/`. A separate change can promote rules to the registry after the required evidence checks pass. Python has two importers, so it gets two pull requests.

### Registry safety checks

Scheduled lifecycle-rule drafts use the versioned limits in `tools/safety/budget.ts`. The plan orders changes by rule ID and reports how many remain for the next run. An empty or failed response blocks the run. A publisher spike or an event mix shift holds the batch until a second run produces the same source hash. The importer keeps its quarantine history and switch state on `safety/state/<importer-id>`.

A rollback or three failed runs pauses proposals. Scheduled checks still collect the source and verify the batch in dry-run mode. Two clean runs restore the switch. An importer stopping publication alone does not establish that a previous rule should be removed. The budget limits removal candidates, and the draft notes retain them for evidence review.

To enable registry promotion and rollback PRs, enable squash auto-merge in GitHub and configure `EBB_DATA_AUTOMATION_TOKEN` with repository contents and pull-request write access. Use an automation identity whose pull requests trigger CI. The required Schema compatibility check includes the offline accuracy and canary checks. The `Registry data rollback` workflow also reruns the checks after registry pushes to main. It restores the original blobs only when the affected paths still match the bad commit.

The drafting jobs have read-only permissions. Proposal jobs can push their draft branch and open a pull request. The candidate job can open issues and applies any requested labels that exist in the repository. It logs missing labels and keeps the candidate marker in the issue body for deduplication. The repository setting "Allow GitHub Actions to create and approve pull requests" must be on. Check the proposal’s workflow results before promoting its rules.

## The importers

| Importer | Registry | Reads | Candidate list |
|---|---|---|---|
| `actions-archived` | `github-actions` | The GitHub archive flag for repositories with a root Action manifest. Only the owner README can name a successor, and only an active Action is accepted. | `tools/importers/selection/actions-top.json` |
| `android-1` | `android` | The Google Play target API level requirement page: one draft per form-factor floor for new apps/updates and for existing-app availability, with `x-android.formFactors` so a detector can avoid Wear / Automotive / TV / XR false positives. Before the stated starting date the drafts are `scheduled-end-of-life`; on or after it they are `end-of-support`. Not scheduled in the weekly workflow: developer.android.com rejects automated requests (HTTP 403); a maintainer runs it by hand against a captured copy (`--replay` or a local HTML file). | none |
| `ci-images-1` | `ci-images` | The runner-images README and the announcement issues it links, filtered to Azure DevOps: Azure Pipelines hosted images that are scheduled for removal or have been retired. | none |
| `cle` | `java` | The [Apache Maven release catalog CLE](https://release-catalog.apache.org/maven/cle.json), using the catalog software ID. Archive events draft removals scoped to the ASF’s primary download servers. See [CLE import and version details](https://velella.sh/ebb/cle/#importing). | none |
| `container-official-images` | `container` | The vendors' own Node.js and Python schedules: one "and older" `end-of-life` rule per image. The Docker Official Images files are read only to note which end-of-life lines still have published tags; they carry no lifecycle data. PostgreSQL, MySQL, and Ruby image rules stay hand-written. | none |
| `container-tags` | `container` | Joins version-bearing Docker Official Images aliases to dated PHP, Go, Ruby, Rust, PostgreSQL, and Eclipse Temurin product rules. Manual Tomcat 8.5 and 10.0 dates come from Apache. Git commit and blobs pin tag declarations. The weekly matrix can produce a draft on the default branch when `EBB_CONTAINER_TAGS` is enabled. | `tools/importers/selection/official-images-policy.json` |
| `cpp-1` | `cpp` | The `cmake_minimum_required` "Changed in version" notes: CMake policy-floor removals and deprecations, with deadlines from the matching Kitware GitHub release. Overlapping floors collapse so a removal wins and a remaining deprecation becomes a band above it. | none |
| `dart-1` | `dart` | The pub.dev package API: direct candidate packages whose publisher set `isDiscontinued`. A valid `replacedBy` package becomes replacement guidance. The package-wide flag produces `vers:semver/*`; scans remain offline and use only reviewed registry data. | `tools/importers/dart-1.ts` |
| `database-1` | `database` | The PostgreSQL versioning policy table: one `end-of-life` rule per major version 10 or later that the page marks unsupported and whose final release date has passed. Majors still supported, or ending in the future, are noted, not drafted. The replacement is the oldest supported major with more than a year left. | none |
| `database-2` | `database` | The endoflife.date index for Redis and MongoDB Server: one `end-of-life` rule per `major.minor` release line (Redis 5 and later, MongoDB 4 and later) whose end date has passed. A product is drafted only when endoflife.date links the vendor's own support policy, which is the first source; lines with no end date, or an end date in the future, are noted, not drafted. | none |
| `declared` | `declared` | Validates lifecycle declarations pinned to the latest npm or PyPI release commit and drafts their Ebb milestones. If a checked-in vendor rule overlaps a declaration for the same milestone, the draft notes describe both sources for review. Set `GH_TOKEN` for live runs beyond the unauthenticated GitHub API limit. | `tools/importers/declared-candidates.ts` |
| `dotnet-1` | `dotnet` | The official .NET releases index: one `end-of-support` rule per release line whose end-of-life date has passed, each with its date. Lines that end in the future are noted, not drafted. | none |
| `dotnet-2` | `dotnet` | The NuGet registration API supplies publisher-flagged ranges of stable listed versions, reasons, messages and alternates. CriticalBugs-only notices require a complete major. With `EBB_NUGET_RANKED=true`, the [weekly NuGet workflow](https://github.com/velella-sh/ebb/actions/workflows/nuget-drafts.yml) checks every registration in the pinned 4,000-package selection, plus seeds and previously tracked packages. The monthly selection workflow refreshes the ranking and all observations together. | `tools/importers/dotnet-candidates.ts`, `tools/importers/selection/nuget-top.json` |
| `endoflife-date` | `container` | The endoflife.date API v1 as an index over a sorted candidate list: one "and older" `end-of-life` rule per official Docker image. A product is drafted only with an official image and a release-policy link to the vendor's own page, which becomes the first source; endoflife.date is cited only as an index. | `tools/importers/endoflife-candidates.ts` |
| `go-1` | `go` | The Go release history and support policy: one `end-of-support` rule per Go release line that has lost support, from the "two newest major releases" policy. | none |
| `go-2` | `go` | Official Go proxy deprecations for six reviewed modules, plus module deprecations and author retractions with the optional [ranked selection](https://github.com/velella-sh/ebb/blob/main/tools/importers/selection/go-top.json) passed to `--go-selection`. | `tools/importers/go-2.ts` |
| `java-1` | `java` | The Oracle Java SE Support Roadmap and the Eclipse Temurin support page: one `end-of-support` rule per group of non-LTS JDK feature releases whose last Premier Support month is over, citing Temurin where it lists a release as EOSL. LTS releases are never drafted. The sources give a month, so the rules have no `deadline`. | none |
| `java-2` | `java` | Maven Central: dependencies whose own POM declares a `<relocation>` to new coordinates, found by walking down from the newest version while each POM keeps the same relocation. A relocation that only changes the version is skipped. | `tools/importers/maven-candidates.ts` |
| `kubernetes-1` | `kubernetes` | The Kubernetes Deprecated API Migration Guide: one `removed` rule per group, kind, and API version the guide says is no longer served. The guide names the release, not a date, so the `deadline` is the date of that release's announcement on kubernetes.io, from a small dated table in the importer. | none |
| `kubernetes-gates` | `kubernetes` | The official website front matter and release announcements establish the gate's exact removal minor and release day. Requires `--gate-website` and a local checkout. | none |
| `helm-deprecated` | `kubernetes` | Publisher index flags from independently checked locations for the committed Artifact Hub selection. Finds chart-wide flags and explicitly deprecated historical versions. | none |
| `kubernetes-2` | `kubernetes` | The Kubernetes release history: one `end-of-life` rule per minor release among the five newest whose published end-of-life date has passed. These rules describe Kubernetes itself (`pkg:generic/kubernetes`), not an API version, and no detector reads them yet. Not scheduled in the weekly workflow until one does; run it by hand. | none |
| `managed-aws-database` | `database` | Amazon RDS and Aurora major and minor support calendars. | `tools/importers/managed/calendars.json` |
| `managed-aws-kubernetes` | `kubernetes` | Amazon EKS standard and extended support calendar. | `tools/importers/managed/calendars.json` |
| `managed-azure-database` | `database` | Azure Database standard and extended support tables. | `tools/importers/managed/calendars.json` |
| `managed-azure-kubernetes` | `kubernetes` | AKS release and long-term support calendars. | `tools/importers/managed/calendars.json` |
| `managed-google-database` | `database` | Cloud SQL version policies and support calendars. | `tools/importers/managed/calendars.json` |
| `managed-google-kubernetes` | `kubernetes` | GKE standard and extended release schedule. | `tools/importers/managed/calendars.json` |
| `nodejs-schedule` | `nodejs` | The Node.js Release Working Group's `schedule.json`: one `end-of-life` rule per release line from v18 whose end date has passed. | none |
| `php-1` | `php` | The PHP release-branch JSON (`/releases/branches.php`), the machine-readable form of the [supported versions](https://www.php.net/supported-versions.php) / eol tables: one `end-of-life` rule per branch from 7.0 whose security-support end date has passed. Older lines are noted and skipped. Replacement is the lowest branch still in active support (`state: stable`), not security-only. | none |
| `php-2` | `php` | [Packagist list](https://packagist.org/apidoc#list-packages) and the committed top 5,000 selection, plus direct dependencies in `php-candidates.ts`. Composer metadata confirms each `deprecated` draft. | Ranked packages and watched direct dependencies |
| `python-release-cycle` | `python` | `peps.python.org/api/release-cycle.json`: the single "Python X.Y and older" runtime rule the Python detector reads. | none |
| `npm-deprecated` | `npm` | `registry.npmjs.org/<name>`: packages whose latest version carries a deprecation notice, with publisher-named replacements when valid. | `tools/importers/selection/npm-top.json` plus `tools/importers/npm-candidates.ts` |
| `npm-deprecated-versions` | `npm` | `registry.npmjs.org/<name>`: whole major release lines deprecated by npm publishers when `latest` is not deprecated. | `tools/importers/selection/npm-top.json` plus `tools/importers/npm-candidates.ts` |
| `osv` | `osv` | The OSV query API: for each candidate lifecycle rule, advisory ids whose affected ranges for that package name no fixed version. Drafts land in `registry/osv.json` and ship in the [data bundle](DATA.md); scans attach them to matching findings as `advisoryIds` offline. | `tools/importers/osv-candidates.ts` |
| `pypi-inactive` | `python` | PyPI's JSON API: an explicit Inactive release classifier or a deprecation notice at the start of the summary. | `tools/importers/selection/pypi-top.json` plus `tools/importers/pypi-candidates.ts` |
| `pypi-status` | `python` | PyPI's Simple API (PEP 792 project status markers): archived, deprecated, and quarantined projects. | `tools/importers/selection/pypi-top.json` plus `tools/importers/pypi-candidates.ts` |
| `github-actions-runtime` | `github-actions` | Each action's own `action.yml` at its major tags: releases that run on a Node.js runtime GitHub has retired. | `tools/importers/github-actions-candidates.ts` |
| `image-variants` | `image-variants` | Weekly Docker Official Images library snapshot with a seven-day freshness target. The workflow proposes a table draft for review when source files change. | Official images with container rules |
| `runtime-support` | `runtime-support` | npm `engines.node` and PyPI `Requires-Python`. Run on demand to draft a compatibility table. | npm and PyPI subjects in the registry and the documented frameworks |
| `ruby-1` | `ruby` | The Ruby maintenance branches page: one `end-of-life` rule per release line the page marks eol, with its published end-of-life date. | none |
| `rust-1` | `rust` | `RELEASES.md` in the Rust repository: the one 'Rust 1.N and older are no longer supported' rule, from the policy that only the most recent stable release is supported. It moves every six weeks; headings dated in the future are ignored. | none |
| `rust-2` | `rust` | The crates.io sparse index (what Cargo reads): one rule per candidate crate listing its yanked versions. Not scheduled in the weekly workflow: the Rust registry tests accept only `deprecated` crate rules that cite RustSec, so a yanked-version rule cannot be accepted yet; run it by hand. | `tools/importers/rust-candidates.ts` |
| `rustsec` | `rust` | Reviewed RustSec advisories marking a crate unmaintained. The weekly workflow keeps the original response and advisory ID pointer. | `tools/importers/rustsec.ts` |
| `serverless-1` | `serverless` | The AWS Lambda supported and deprecated runtimes tables: one rule per deprecated managed runtime identifier (`pkg:generic/aws-lambda-runtime/<id>`), with the published deprecation date. Past dates are `end-of-life`; dates within twelve months are `scheduled-end-of-life`. Replacement is up to two currently supported identifiers in the same language family. | none |
| `serverless-2` | `serverless` | The Google Cloud Functions / Cloud Run functions runtime support schedule: one rule per runtime identifier with a calendar decommission date (`pkg:generic/google-cloud-functions-runtime/<id>`). Past decommission dates are `end-of-life`; dates within twelve months are `scheduled-end-of-life`. Replacement is up to two non-preview runtimes in the same language family that are not yet decommissioned. | none |
| `shell-1` | `shell` | The PowerShell support lifecycle end-of-support tables: one `end-of-life` rule per PowerShell 7 release whose date has passed, plus one rule for all of PowerShell 6. Releases still supported are noted, not drafted. Windows PowerShell follows the Windows lifecycle and is never drafted. The replacement is the oldest release with more than a year of support left. | none |
| `swift-1` | `swift` | Apple's App Store upcoming-requirements listing: one `end-of-support` rule per Xcode upload floor band (versions below each dated "built with Xcode N" minimum). iOS/iPadOS deployment-target, notary, and tvOS-only entries are noted and skipped. | none |
| `terraform-1` | `terraform` | The `hashicorp/terraform` GitHub releases: one `end-of-support` rule per 1.x release line that is no longer one of the two most recent, with the date of the `.0` release two lines later as its deadline. Lines still inside that window are noted, not drafted. The window comes from the HashiCorp support policy, which the importer links but does not read. | none |
| `terraform-2` | `terraform` | The major-version upgrade guides of the `aws` (6), `azurerm` (4.0), and `google` (6.0.0) providers. The guides describe resource and argument changes, not provider-version support, so this importer drafts no rule: it reports dated service or resource lifecycle statements and explicitly named replacements in the guide section. The monthly provider workflow records the resulting evidence. | `tools/importers/terraform-2.ts` |
| `terraform-3` | `terraform` | Pinned provider schemas and release documentation. Drafts version-bounded resource, data source, and removed attribute rules with archived sources. | `tools/importers/terraform-3.ts` |
| `runner-images` | `github-actions` | GitHub-hosted runner retirement announcements. Each exact label has a `pkg:generic/github-runner/<label>` rule, scheduled until its announced day and removed beginning that day. | none |

The monthly PyPI selection refresh pins the [30-day download export](https://github.com/hugovk/top-pypi-packages) and takes the first 5,000 distinct PEP 503 names. The publisher queries [ClickPy](https://github.com/ClickHouse/clickpy), whose documented input is PyPI's public BigQuery download data. The selection supplies names and order. The importers read lifecycle evidence directly from PyPI. Index markers take precedence over classifier and summary evidence. A release upload day describes the release, and the draft carries no deprecation deadline. The live importer reads serially, respects server cooldown, and can revalidate a compact Simple response with its ETag on the next run. Failed reads are listed in the draft notes. The weekly jobs use ranked candidates and propose draft pull requests when the registry differs. The monthly job proposes changes to the selection. Set the repository variable `EBB_PYPI_RANKED` to `false` to pause ranked runs; the curated status importer remains available. A maintainer can run either importer with `--pypi-selection tools/importers/selection/pypi-top.json`. Without it, the command uses the curated candidates.

Keep the observed inputs with the coverage calculation. Run the capture against the pinned selection, then run the offline report from the saved evidence and reviewed registry.

```sh
node dist/tools/importers/pypi-audit.js /tmp/pypi-observations.json /tmp/ebb-pypi-status
node dist/tools/coverage/pypi-inactive.js /tmp/pypi-observations.json
```

The audit checkpoints completed projects against the pinned ranking. Reuse the same observation file and cache directory to resume after a server cooldown. The observation date is the UTC day the scan started. A complete audit records the snapshot metadata and selection order so the offline report can be reproduced after a monthly refresh. Use `--partial` for a checkpoint or an explicitly sampled cohort. The [5,000-project observations](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/pypi-inactive-observations.json) report 25 archived projects, 25 Inactive classifiers and one summary notice after index priority. The [coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/pypi-inactive.json) matches flags against the canonical rules and lists the uncovered projects. It records `complete: false` because both endpoints returned HTTP 404 for one selected project.

The first ranked PyPI review covers all 51 flags in the recorded audit. Verify the event against PyPI’s project page and the JSON classifier or summary, or against the Simple API marker for a status rule. Include a verified archive when available. Run `check()` and `rulesFor()` from a clean installation of the staged tarball for `rsa`, `bleach`, `opentracing`, and two promoted cases, then repeat against the published package.

The NuGet selection uses the 4,000 rows accessible through the public search API and orders those rows by their reported download counts. Registration observations include a row for every selected package, including packages with no qualifying deprecation. [The offline coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/nuget-deprecated.json) counts a package as covered when every observed qualifying stable version matches a published deprecation rule. A same-package alternate is an `upgrade`. If the publisher range includes an affected version, the registry records a verified unaffected release within that range. The alternate-target count includes both upgrades and successors.

The committed NuGet evidence snapshots preserve the official registration response's page links and lifecycle fields (`version`, `listed` and `deprecation`) and record the URL and SHA-256 of the response text read from NuGet. They omit unrelated package metadata. Registry archive URLs pin these snapshots to an immutable commit. The weekly workflow proposes new evidence for review through a draft PR. It updates that PR when it finds changes. Use the `publish-snapshot` input on a manual run to propose a fresh observed draft even when the lifecycle claims already match the registry.

Some registries have no list of what is deprecated (pub.dev, npm, and PyPI expose a flag per package), so those importers check a **candidate list**. To widen coverage, add a name to the list in a pull request: one line, in sorted order. A candidate that is not deprecated produces no rule, and the importer names it in its notes so it can be removed.

Set the repository variable `EBB_PACKAGIST_RANKED` to `true` to enable the weekly Packagist draft and monthly selection proposal. A manual selection refresh produces a read-only artifact. Packagist orders the selection by weekly downloads. The stored count for the last package is the lifetime count returned on that row. The [coverage file](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/packagist-abandoned.json) counts package-wide deprecation and exact structured successors from the committed snapshot.

Prepare ranked Packagist drafts and look up their archive captures before registry review. The archive command only updates the pending draft file. Its progress file lets the lookup resume without repeating successful requests. The [first review sample](https://github.com/velella-sh/ebb/blob/main/importer-drafts/php-2-review-sample.json) records seven pairs of captures.

```sh
npm run build --silent
node dist/tools/importers/run.js php-2 --out /tmp/ebb-packagist-drafts.json
node dist/tools/archive-sources.js --backfill --draft /tmp/ebb-packagist-drafts.json \
  --max-sources 50 --max-requests 50 --progress /tmp/ebb-packagist-archives.json \
  --out /tmp/ebb-packagist-archive-report.json
```

Completed sources drop out of the next batch. Use `--offset` to skip sources the report lists as unresolved. Use `--submit` for missing captures and inspect the replayed package page and Composer metadata before recording an archive check as passing. Keep proposals in download rank order. Record the verifier and passing evidence checks when promoting them. If a reviewed entry already exists, preserve its rule ID and stronger dated evidence.

Run `node dist/tools/coverage/packagist-abandoned.js metrics/coverage/packagist-abandoned.json` after promotion to measure coverage from the registry. Test the candidate tarball and then the published release against Swiftmailer, Doctrine Annotations, Symfony Debug, and three newly promoted packages.

The weekly Action retirement drafts and monthly selection refresh run on schedule now that the initial 48 archived Actions and 18 runner labels have explicit confidence and recorded evidence review in `registry/github-actions.json`. The [Action selection workflow](https://github.com/velella-sh/ebb/actions/workflows/actions-top.yml) refreshes the 100-star threshold across GitHub's `github-actions`, `github-action`, and `actions` topics and opens a selection-only draft pull request. The runtime registry and inventory continue to supply reviewed Actions below the threshold. A repository archive maps to `end-of-life` for all versions without a deadline. Check the official evidence and complete the review trail before accepting a draft. The [archive and runner coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/actions-archived.json) counts only committed registry rules. A matching runner label or a source conflict is recorded even after GitHub removes the label from its live README. To regenerate it, run `node dist/tools/coverage/actions-archived.js` after building.

For `macos-13`, GitHub Actions reported [deprecation earlier on December 8, 2025](https://github.com/WebGoat/WebGoat/actions/runs/20022484441) and [retirement later that day](https://github.com/FusionAuth/homebrew-fusionauth/actions/runs/20029743372). The date applies to the exact label in those runs. GitHub's notice also names the `-large` and `-xlarge` variants, whose actual retirement day is pending verification.

- `github-actions-runtime` relies on a small table of retired Node.js runtimes in `tools/importers/github-actions.ts`. Each row is a dated fact with the GitHub post that states it. Add a row, with its source, when GitHub retires another runtime.

The [NuGet search API](https://learn.microsoft.com/en-us/nuget/api/search-query-service-resource#search-for-packages) permits a maximum `skip` of 3,000 and `take` of 1,000. The monthly workflow preserves the previous 4,000-package selection when it cannot retrieve a complete replacement.

After building, run `node dist/tools/importers/nuget-audit.js metrics/coverage/nuget-deprecated-observations.json` to refresh every registration in the pinned selection. Run `node dist/tools/coverage/nuget-deprecated.js` to rebuild the report offline from those observations and the published registry.

## Terraform provider schemas

The [monthly schema workflow](https://github.com/velella-sh/ebb/actions/workflows/terraform-schema.yml) records the first and last observed stable release of the current major and the last of the previous major for each of the three supported HashiCorp providers. Each schema artifact identifies its exact provider version and the SHA-256 verified against the package listed in the [Terraform Registry](https://registry.terraform.io/). The workflow uses a fresh minimal configuration and an isolated local provider mirror. It produces evidence artifacts with read-only repository permissions.

The offline report reads only those snapshots. It separates resource and data-source lifecycle flags from attribute counts, and reports a removal only where the item appears in the previous major's last recorded schema and is absent from the next major's first schema. A deprecation flag proves the item was deprecated by the sampled version. A guide or fully bounded consecutive releases must establish the first affected version before a rule can use that lower bound.

For example, the pinned [AWS v4 guide](https://github.com/hashicorp/terraform-provider-aws/blob/v4.0.0/website/docs/guides/version-4-upgrade.html.md#resource-aws_s3_bucket_object) explicitly names `aws_s3_object` for `aws_s3_bucket_object`. The [AzureRM v4 guide](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.0.0/website/docs/guides/4.0-upgrade-guide.html.markdown#azurerm_graph_account) records the `azurerm_graph_account` removal and names `azurerm_graph_services_account`. The pinned [Google v7 guide](https://github.com/hashicorp/terraform-provider-google/blob/v7.0.0/website/docs/guides/version_7_upgrade.html.markdown#resource-google_beyondcorp_application-is-now-removed) names the successor to `google_beyondcorp_application`. Scope includes the provider and distinguishes resources, data sources and attributes even if they reuse a name. The drafts use generic PURLs with the publisher, provider repository, and item kind in the namespace. No registered PURL type currently identifies a provider component. This keeps kinds distinct because Ebb ignores qualifiers and subpaths in component matching.

| Item | Draft PURL |
| --- | --- |
| Resource | `pkg:generic/hashicorp/terraform-provider-aws/resource/aws_s3_bucket_object` |
| Data source | `pkg:generic/hashicorp/terraform-provider-aws/data-source/aws_s3_bucket_object` |
| Resource attribute | `pkg:generic/hashicorp/terraform-provider-aws/resource-attribute/aws_api_gateway_deployment.invoke_url` |

The schema job produces pending-review rule drafts and per-provider coverage. It bounds each draft at the newest corroborating schema and keeps both reviewed and draft results visible. Registering these identities as public rule keys and enabling automated proposal PRs depend on evidence verification tracked in [#1286](https://github.com/velella-sh/ebb/issues/1286).

## Recorded Kubernetes gates and Helm charts

The Kubernetes recorder reads English feature-gate front matter from a local checkout of a pinned website commit. It keeps the published gate name, final stage and version, and source-file digest. Older removals and ambiguous versions remain visible in the report. Drafts for removal in 1.25 or later use the release announcement date and the Kubernetes minor version as their lower bound.

The Helm selection uses Artifact Hub for chart names, repository URLs and star rank. The publisher's `index.yaml` supplies the deprecation flag. A newest flagged entry applies to the whole chart under Helm's deprecation policy. Flags confined to older entries apply only to those exact versions. The recorder keeps a chart entry's creation timestamp as discovery evidence. A deprecation deadline requires an explicit publisher date. An explicitly named active chart in the same repository can be a successor. [Helm chart deprecation policy](https://helm.sh/docs/v3/topics/charts/#deprecating-charts)

These commands produce evidence files for local review. Stage the search responses in numeric offset order. Put independently checked publisher indexes in the input directory as `<repository>.yaml`.

```bash
node dist/tools/importers/kubernetes-gates.js "$GATE_SOURCE_DIR" "$WEBSITE_COMMIT" tests/importers/recordings/k8s-helm-removals/kubernetes-gates.json "$WEBSITE_COMMIT_UTC_DAY"
node dist/tools/importers/selection/helm-top.js "$OBSERVED_DAY" tools/importers/selection/helm-top.json "${SEARCH_PAGES[@]}"
node dist/tools/importers/helm-deprecated.js tools/importers/selection/helm-top.json "$PUBLISHER_INDEX_DIR" tests/importers/recordings/k8s-helm-removals/helm-deprecated.json
node dist/tools/coverage/k8s-helm-removals.js
```

Weekly gate and chart drafts and the monthly selection proposal run on the default branch. To run just these two importers on the default branch, dispatch `importers.yml` with `k8s-helm-only=true`. The gate job reads the current upstream website commit, records immutable copies of the gate files, and includes the verified archives of release announcements. The chart job fetches each approved publisher index once. The monthly job reads all 17 ranked Artifact Hub pages and proposes only the selection file. The two weekly proposals use distinct importer branches. Verify the publisher evidence before copying a rule into the registry. Include any verified archives and record the checks that ran.

The report covers 490 gate records and a ranked selection of 1,000 charts. The publisher allowlist records the README links that advertise the added GitHub Pages repositories. The 184 inspected indexes yielded 423 chart observations, including 35 chart-wide and five older-version-only deprecations. The registry includes 154 verified gate removals and all 40 observed chart deprecations. Of the 40 chart rules, 23 have verified archives for all cited sources. The coverage report lists the remaining entries and their gaps, including OCI charts with no HTTP index.

The release workflow verifies the SDK verdict, date and source and repeats the same cases through the installed CLI. It runs once from the packed candidate and again after installing the exact published npm version.

The gate and chart consumers use `pkg:generic/kubernetes/feature-gate/APIListChunking` and `pkg:generic/helm-chart/grafana/loki-stack`, keeping feature and chart identities distinct from the host project repositories.

## Writing an importer

An importer is one module that implements `Importer` from [`tools/importers/types.ts`](https://github.com/velella-sh/ebb/blob/main/tools/importers/types.ts):

```ts
export interface Importer {
  readonly id: string;        // lowercase letters, numbers, hyphens; becomes provenance.importer
  readonly ecosystem: string; // the registry its drafts belong to, for example "nodejs"
  readonly description: string;
  readonly sources: readonly { title: string; url: string }[];
  import(context: ImporterContext): Promise<{ rules: DraftRule[]; notes: string[] }>;
}
```

[`tools/importers/example.ts`](https://github.com/velella-sh/ebb/blob/main/tools/importers/example.ts) is a complete, small importer to copy from. The real ones next to it are the best reference for each kind of source.

### What the context gives you

`context.fetchText(url, { accept? })` is how an importer reads anything. It returns a response body, or throws an `ImporterError` for a failed response. `fetchJson(context, url)` parses JSON. `context.now` is the date of the run. An importer must not read files, the clock, or the environment, so a run can be replayed from a recording and gives the same drafts every time.

### What you return

Return complete [v2 rules](RULES.md) **without `provenance`**; the runner adds it. Return `notes`, a list of plain sentences for the reviewer about what you skipped and why, in a stable order. The runner sorts the rules by id, puts their fields in registry order, validates them as a v2 registry for your ecosystem, and fails with every problem listed.

Follow these as you write the rules:

- **Cite what you read.** The sources are the pages you fetched or the posts that state the fact. If you cannot establish a fact, do not draft it; write a note.
- **Set only what the source tells you.** Leave out `replacement` or `migration` unless the source gives it. A field you set overwrites the registry's value when a draft is applied; a field you leave out is left alone.
- **Use the ids and wording the registry already uses**, so a draft for an existing rule shows up as a change rather than a second rule. If an id would differ from an existing rule for the same component, the diff flags it.
- **Fill in the detector hint** (`x-<ecosystem>`) the ecosystem's detector reads, and make it agree with `purl` and `vers`.
- **Let time decide.** Compare dates to `context.now`, never to a fixed day, so a later run drafts the right thing.
- **Treat a missing thing and a failure differently.** A 404 for one candidate is worth a note. Any other failure should stop the run: an outage must never look like "nothing is deprecated".
- **Write for the detector as it is.** The Python detector reads one runtime rule; the drafts for it are one rule. A rule no detector can use is data, not protection.

### Recordings and tests

Tests never use the network. An importer is tested against a recording of its real responses:

```bash
# Capture today's responses (network) and write the drafts
node dist/tools/importers/run.js <id> --record tests/importers/recordings/<id>.json --out drafts.json

# Replay them (no network). Without --now, the run uses the day the recording was made.
node dist/tools/importers/run.js <id> --replay tests/importers/recordings/<id>.json
```

A recording holds every response, including failures such as a 404, keyed by URL and `Accept` header. Replay refuses a request nothing recorded, and refuses a recording that holds responses the importer no longer reads, so recordings cannot go stale unnoticed. Name the file after the importer's id.

Put the tests in `tests/importers/<id>.test.ts`. Test the recording end to end, then test the cases a recording cannot show with small inline contexts: the calendar moving (`now`), partial or malformed data, a missing item, and a failure. The tests for `nodejs-schedule` and `github-actions-runtime` are good models. Also check how your drafts compare with the existing registry using `diffDrafts` from `tools/importers/diff.ts`; that is how the first run of each importer found real differences between the sources and the hand-written rules.

### Registering it

Export the importer and add it to the list in [`tools/importers/index.ts`](https://github.com/velella-sh/ebb/blob/main/tools/importers/index.ts); `run.js --list` then shows it. If it needs a candidate list, keep the list in its own file, sorted, with a test that every entry is valid and distinct.

### Checks you do not have to write

`npm run check` already verifies that every committed recording is valid and named for its importer, that no bundled rule is still `pending-review`, and that `npm test` includes tests in subdirectories.

## Official container image tag inventory

[Docker Official Images](https://github.com/docker-library/official-images/tree/4487920cec492d70ce10bf7e1a5cf8a6fd463014/library) records image definitions. Registry retention requires separate evidence. The pinned inventory covers 141 image definitions. It distinguishes vendor policies, product rules linked by stable ID, and files whose dated vendor policy could not be verified. Tag aliases qualify only when each declaring block resolves to the same explicit version. Distro, architecture, and unversioned aliases provide no lifecycle date. A grouped product rule must have a verified date for the selected release line.

The current pin omits `php:7.4-apache`, `tomcat:8.5`, and `golang:1.21`. Historical Git revisions establish which versioned spellings Docker declared at the time. The bundled PHP and Tomcat rules use these historical declarations alongside the vendor dates. Historical aliases that can follow newer release lines, such as `php:8`, stay outside the rules. Loose SemVer also treats `php:8.0-apache` and `php:8-apache` as equal, so the 8.0 rule uses versioned patch tags such as `php:8.0.30-apache`. The existing Go container rule agrees with the vendor's line-specific date for `1.21` but reports end of life instead of end of support. [PHP end-of-life table](https://www.php.net/eol.php) · [Go release history](https://go.dev/doc/devel/release) · [Tomcat 8.5 notice](https://tomcat.apache.org/tomcat-85-eol.html) · [Tomcat 10.0 notice](https://tomcat.apache.org/tomcat-10.0-eol.html)

Reproduce the offline report with `node dist/tools/coverage/container-tags.js` and the pending-review rules with `node dist/tools/coverage/container-tags.js --drafts`. The report records counts for the current pin and lists historical declarations and conflicts with their own commits. The separate `container-tags-capture` command reads each policy-bearing image definition at the recorded commit, checks the Git blob, and writes the current snapshot for review.

The weekly run compares the tag assignments and linked product rules to the reviewed state in `importer-drafts/container-tags-weekly.json`. Changes can open a draft pull request even when no currently declared tag yields a new lifecycle rule. The weekly file is separate from the historical review drafts.

## What importers are not

- They do not decide what is true. A source can be wrong or ambiguous; the reviewer decides.
- They do not run on a schedule yet. Scheduling importers to open data pull requests is a separate step.
- They do not touch scans. A repository scan uses only the bundled registry and never the network.

## Managed Kubernetes and database calendars

The [calendar inventory](https://github.com/velella-sh/ebb/blob/main/tools/importers/managed/calendars.json)
maps 15 AWS, Google Cloud, and Azure products to one PURL and one target registry per product.
The baseline counts record the first capture and its registry snapshot. The recordings preserve the vendor table cells and retrieval day. The coverage report uses
only those recordings and checked-in registries.

```sh
npm run build
node dist/tools/importers/managed.js aws kubernetes > /tmp/managed-aws-kubernetes.json
node dist/tools/coverage/managed-versions.js
```

Pass `--live` after the registry to read the official tables instead of the recordings. The draft
runner also accepts `managed-aws-database`, `managed-aws-kubernetes`, `managed-azure-database`,
`managed-azure-kubernetes`, `managed-google-database` and `managed-google-kubernetes`. Each has a
30-day freshness target. The weekly matrix only prepares draft pull requests on the default branch
when `EBB_MANAGED_CALENDARS` is enabled. Keep the opt-in disabled until the existing IDs, source archives
and lifecycle evidence are reconciled. A parser error fails the draft job, then opens or updates an issue for the affected calendar.

The [coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/managed-versions.json)
records 273 rows, 185 with at least one exact day. It compares exact phase, range and date and
explains each uncovered calendar row. The [archived sample](https://github.com/velella-sh/ebb/blob/main/importer-drafts/managed-versions-archive-sample.json)
records four pending phases for EKS 1.31, GKE 1.30, RDS PostgreSQL 13 and Azure PostgreSQL 12. It
keeps the original source row text for maintainers. The current EKS and GKE recordings omit EKS
1.31 and GKE 1.30. The verified historical rows retain their dates without treating a missing row
as a date change.

The managed Kubernetes rules live in the Kubernetes registry. The 15 former copies matched the
canonical rules' VERS, event, date, severity and replacement. The historical
`pkg:generic/google-kubernetes-engine` and `pkg:generic/azure-kubernetes-service` identifiers
resolve through the PURL aliases to their Kubernetes rules.

A published month or quarter stays visible in coverage with no inferred day. An extended support start,
deprecation, forced upgrade date, and end of paid support carry different meanings. Drafts require
a day-level date for the selected event and an unambiguous product version range. Edition-specific
SQL Server rows, conditional Oracle upgrade dates, vendor build suffixes outside the numeric VERS scheme,
and Aurora's paid-support eligibility remain explicit in the report.

AKS 1.29 shows the standard and LTS endpoints at month precision. Retain the verified historical
registry evidence for those lines.

## Rehearse a ranked npm deprecation import

The selection tool takes package names from the public sampling catalogs and expands only their latest manifest dependencies. It ranks the resulting sample by npm's official weekly download counts. The selection identifies both pinned input revisions, their SHA-256 digests, the request date and the shared download window. It does not claim to rank every package on npm.

The larger catalog comes from npm search candidates. The second catalog covers popular names missed by the first. Neither catalog supplies lifecycle facts. The abbreviated npm registry packuments supply the publisher messages and their exact version flags. The tool records npm’s last available week before the crawl and queries that exact date range throughout the run. Source reads stay capped at eight new requests per second and honor Retry-After. A missing row, mixed date window, or failed observation prevents the tool from writing a selection. The optional cache retains the pinned week and completed reads when a same-day retry is needed.

```sh
npm run build --silent
node dist/tools/importers/selection/npm-top.js --cache /tmp/ebb-npm-selection
node dist/tools/importers/npm-versions.js --mode latest --out /tmp/ebb-npm-latest.json
node dist/tools/importers/npm-versions.js --mode versions --out /tmp/ebb-npm-versions.json
node dist/tools/coverage/npm-deprecated.js --latest /tmp/ebb-npm-latest.json --versions /tmp/ebb-npm-versions.json
```

The version importer groups adjacent majors only when all their observed stable releases are flagged. It leaves out incomplete majors and gaps. If a latest flag leaves older releases unflagged, the package draft retains only the correctly flagged versions. Publisher text stays in the draft. The importer attaches a structured replacement only after checking that target's latest registry manifest.

The [four-package evidence sample](../metrics/coverage/npm-deprecated-review-sample.json) records archive replays and offline coverage for inflight, glob, rimraf and acorn-import-assertions. These candidates were deliberately selected to exercise an existing rule, deprecated major ranges and a publisher-named successor. The sample does not count toward the full ranking or its 90% coverage target.

Both rehearsal modes write drafts with pending reviewer provenance. Verify the archives and record the passing evidence checks before registry promotion. The regular weekly importer continues to use its existing hand-reviewed candidate list until the ranked inventory and evidence requirements are complete.

The [ranked npm workflow](https://github.com/velella-sh/ebb/actions/workflows/npm-ranked.yml) is disabled unless the repository explicitly sets `EBB_NPM_RANKED=true`. The monthly path can propose a PR for the selection file only. The weekly acquisition job requires the committed selection and uploads its drafts and coverage with read-only repository permissions. A separate default-branch job can propose those three artifacts in one draft PR for evidence verification. It does not update the canonical registry.

## Go module selection and retractions

The monthly selection searches the 1,000 most-starred Go repositories returned by
[GitHub Search](https://docs.github.com/en/rest/search/search#search-repositories). Each root `go.mod` contributes
at most once per required module. Indirect requirements count. A `replace` directive does not add another
requirement. Repository names, default branches and manifest SHA-256 digests are recorded alongside the ranking.
The GitHub list and default branches can change between refreshes.

The default `go-2` run reads deprecations for the six curated modules. Its diff can report removals only for packages checked in that run. Passing `--go-selection tools/importers/selection/go-top.json` also reads the ranked modules and drafts retractions. A retraction drafts a
`deprecated` event limited to the exact versions or inclusive ranges the author retracted. Its rationale
comes from the directive's comments. Neither a deprecation paragraph nor a retraction sets an Ebb deadline.
A replacement must be named by the author and resolve to its own non-deprecated module on the Go proxy.
Ranked drafts record explicit confidence and the source of the undated notice. The weekly workflow requests
Wayback captures within a 12-request budget and uploads the archive report with the drafts. Continue with `archive-sources --backfill --submit --draft` and confirm each draft's archive and review
evidence before applying it.

The [coverage snapshot](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/go-module-deprecated.json)
records the outcome for all 3,000 ranked modules in the December 5, 2026 capture. The Go proxy supplied
matching metadata for 2,969 modules. The report lists 24 declared module-path mismatches and seven names
without the namespace required by the [Go Package URL definition](https://github.com/package-url/purl-spec/blob/main/types/golang-definition.json).
It records 46 deprecations, 22 replacements recognized by the importer, and 151 modules with retractions.
The bundled registry covers all of those deprecations and retractions. For the new rules, the
[archive manifest](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/go-module-deprecated-archives.json)
records the publisher commit and SHA-256 of each byte-matched Go proxy manifest. The registry cites the
author's versioned directive as its lifecycle source. Go Packages is a view of upstream module metadata.

The [ranked Go workflow](https://github.com/velella-sh/ebb/actions/workflows/go-selection.yml)
requires `EBB_GO_RANKED=true` on the default branch. The monthly run captures a refreshed ranking and the
weekly run reads the committed ranking. Both producers upload artifacts with read-only permissions. A separate
job opens a selection-only or draft-only review PR. Registry promotion requires passing evidence checks. The
weekly `go-2` freshness target is 30 days.
