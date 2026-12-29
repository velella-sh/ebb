---
title: "Lifecycle importers"
description: "An importer reads one authoritative, machine-readable source and drafts lifecycle rules from it."
layout: doc
permalink: /importers/
---

An importer reads one authoritative, machine-readable source and drafts [lifecycle rules](RULES.md) from it. Importers exist so the registry grows from sources instead of being typed in by hand. They are maintainer tooling: scans never run them, never use the network, and never read their drafts. The decision behind them is [Decision 0005](https://github.com/velella-sh/ebb/blob/main/records/decisions/0005-lifecycle-importers.md).

The runner records the source observation, importer ID and the importer origin marker required by the rule schema. Promotion assigns the versioned gate reviewer and derives confidence from the recorded outcomes. Only the registry is shipped with the package.

The [registry crawl](registry-crawl.md) collects release facts for the most used packages and drafts no rules.

## Browser extension policy

The offline [browser extension importer](https://github.com/velella-sh/ebb/blob/main/tools/importers/browser-extensions.ts) reads recorded vendor Markdown. It pairs Chrome's final runtime boundary with the stable release date, separates Edge consumer retirement from enterprise plans and checks API availability alongside migration guidance. Review changed wording against the [identifier table](/identifiers/#browser-extensions) before refreshing the captures. Replaying the evidence gates regenerates and compares each claim, including symbol spelling and successor.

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

The weekly workflow logs disagreements between importers that describe the same component and version range. An incumbent registry rule keeps its ID. New claims must pass the duplicate and conflict gates, and an incumbent owned by another importer or maintained by hand keeps its editorial ownership. Exact, previously reviewed observations in the frozen acknowledgement file retain their historical disposition.

### Freshness targets

Every importer has a freshness target in [`tools/importers/freshness.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/freshness.json): the most days that may pass before a rule drafted from that source is reviewed again. Freshness is the newest `provenance.reviewedAt` among registry rules whose `provenance.importer` is that importer, measured from committed files only. The accuracy dashboard lists every source with its target, its age, and `met`, `missed`, or `no reviewed rules` (hand-written rules carry no importer, so a source with none shows that instead of a pass). The Monday `freshness` job in [`sources.yml`](https://github.com/velella-sh/ebb/blob/main/.github/workflows/sources.yml) runs `node dist/tools/importers/freshness.js` and opens one issue per missed source, carrying an `ebb-source-freshness` marker; a source with an open issue is not filed again, and at most 10 are open at once. The command exits with 10 on a miss; `--dry-run` prints without opening issues. To change a target, edit the manifest and regenerate the JSON as shown below. Explain the target change in the pull request.

Promotion keeps the rule ID and importer attribution, records the source evidence, and replays the versioned gates against the proposed registry. The gate set records its identity and verification day for passing rules. The recorded outcomes determine confidence. Rules with failing checks remain drafts with reasons attached.

If you compare a draft with the registry and decide the registry should stay as it is (the draft overlaps a hand-written rule, or drops sources and wording you reviewed), acknowledge that exact draft instead of leaving the pull request open: `node dist/tools/importers/diff.js drafts.json registry/<ecosystem>.json --fingerprints` prints one `"<importer>:<rule id>": "<fingerprint>"` line per draft that still shows as added or changed. Add those lines to `acknowledged` in [`tools/importers/acknowledged.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/acknowledged.json) and a sentence for each in `reasons`. An acknowledged draft is counted as acknowledged, not added or changed, so it no longer opens the weekly pull request. The fingerprint covers the drafted claims and sources. Fetch dates and provenance can change while the same draft stays acknowledged.

Do not remove a rule only because an importer stopped drafting it. A source can stop listing something because the thing is gone, and a retired image or release is exactly what an old workflow needs to be told about. The diff reports such rules as "no longer drafted"; remove one only when its fact is no longer true.

## The weekly run

[`importers.yml`](https://github.com/velella-sh/ebb/actions/workflows/importers.yml) runs as part of the Monday [data schedule](https://github.com/velella-sh/ebb/actions/workflows/schedule.yml). NuGet and ranked Go have dedicated observations. The source jobs publish artifacts. The promotion job overlays each eligible rule on the registry, carries forward migration and usage fields, and writes the passing subset to a pull request on `importers/<importer-id>`. Auto-merge merges eligible pull requests after their required checks pass. A later usable observation replaces or closes that pull request. The workflow summary lists failures by gate, carried counts, quarantines and possible source withdrawals. Withdrawal requires independent evidence.

The versioned limits in `tools/safety/budget.ts` cap the per-run batch. An empty or failed response blocks the run. A publisher spike or an event mix shift holds the batch until a second run reads the same changes. When the source moved in between, only the additions, changes and removals that both runs read identically are admitted, and the rest wait for another run. A rollback or three failed runs pauses an importer. An observation held for confirmation leaves the switch counters unchanged. Two clean dry runs restore it. The importer persists quarantine and switch state on `safety/state/<importer-id>`.

The repository maintainer enables squash auto-merge and configures `EBB_DATA_AUTOMATION_TOKEN` for a dedicated identity with contents and pull-request write access whose PRs trigger Actions. The main ruleset requires CI, registry gates, offline accuracy and the canary without a bot bypass. Keep the existing history and schema rulesets active. Production acceptance records the scheduled run, its PR and merge commit, and the result of calling the packed package for a promoted rule. For an on-demand production check of the ranked npm path, dispatch `importers.yml` on the default branch with `npm-only=true`. It uses the weekly workflow’s acquisition, budgets and promotion gates and uploads one disposition report per npm importer.

### Why importers were held on 2026-12-24

- **Publisher spike on live registries** (npm, PyPI, NuGet, Go, Packagist, Helm, runtime schedules): confirmation needed the same source hash on two runs, and these sources change daily. Each change is now confirmed on its own, so what stayed identical between two runs is admitted.
- **Empty result** (`ci-images-1`, `swift-1`, `container-tags`): the source was read and yielded no rule, which the safety policy treats like a failure.
- **Source refuses automated clients**: `managed-google-database` received HTTP 403 from `docs.cloud.google.com`; `actions-archived` received HTTP 403 from the GitHub GraphQL API without a token.
- **Transient source failure**: `nuget-version-history`, `vendor-rhel` and `rust-2` ran cleanly when repeated locally.
- **Below the precision floor**: most of these rules are unverified, not wrong. See [accuracy](accuracy.md).

### Withdrawn registry flags

Reverification removes a rule when its registry withdrew the claim: an npm deprecation or a Packagist `abandoned` flag with no deadline. Two observations on different days must read the same response, the claim gate must fail, every cited source must be that registry's own record, and the per-run removal limit applies.

## Shared importer kit

Register implementations and policies in `tools/importers/manifest.ts`. The manifest supplies the CLI list,
registry path, rule kind, candidate source, schedule, freshness target, and request cap. After editing a freshness target:

```bash
npm run build --silent
node dist/tools/importers/manifest.js --write-freshness
```

Read sources through `ImporterContext.fetchText`. `tools/importers/kit/http.ts` handles transient retries,
host spacing and cooldowns, ETag and Last-Modified revalidation, and SHA-256 receipts. Use `--http-receipts`
with the draft runner for JSON Lines containing response URLs, statuses, and hashes. Use `--record` and
`--replay` for body-level fixtures. The offline replay test covers every manifest entry and hashes the complete
serialized drafts against the pre-kit baseline.

The ranked workflows save a checkpoint of completed reads keyed by importer and selection pin. An exhausted
budget fails the draft step so partial results cannot be promoted; the workflow still saves the checkpoint. A
resumed run keeps the original observation date. The incremental npm cache keeps projected lifecycle fields and
response hashes, follows the npm change feed, and rotates rechecks. PyPI revalidates compact Simple API
responses across runs. Cache directories are runtime state and are excluded from committed artifacts.

The baseline is `metrics/importers/inventory.json`. The weekly workflows retain `ebb-importer-http-*` artifacts
with HTTP attempts, source acquisition duration, selection pin where available, and failure status. The two
ranked npm modes share one measured acquisition. After the first complete scheduled run on `main`, collect:

```bash
gh run download "$RUN_ID" --pattern 'ebb-importer-http-*' --dir "$ARTIFACTS"
node dist/tools/importers/kit/after-kit.js "$RUN_ID" "$ARTIFACTS"
```

Commit `metrics/importers/after-kit.json` and cite the scheduled run in the release check. Only compare like-for-like
measurements with the same verified selection pin.

## Security support declared in SECURITY.md

Run `node dist/tools/importers/run.js security-md-lines --replay tests/importers/recordings/security-md-lines.json` after building. This manual importer reads a reviewed subset of the npm top-package selection. The recording contains the npm release manifests, GitHub repository metadata and policy bytes. Refresh a pin only after reading the surrounding policy and checking that it covers the named package. Use `--record` in place of `--replay` to capture a new observation.

| Package and release | Official repository | Supported Versions table | Decision |
|---|---|---|---|
| axios 1.22.0 | axios/axios | Version, emoji codes | Both lines supported |
| nanoid 6.0.2 | ai/nanoid | Version, emoji codes | Quarantine all six rows. The prose mentions 3.x and a seasonal plan while the table splits 3.x by minor version. |
| protobufjs 8.8.1 | protobufjs/protobuf.js | Release line, Unicode | Below 7 unsupported. Fixes target the latest patch on 7.x and 8.x. |
| socket.io 4.8.4 | socketio/socket.io | Version, emoji codes | Below 2.4.0 unsupported. The later vulnerability history is outside the table. |

The npm package name, version, root repository and full gitHead must match the selection. GitHub must confirm the repository name and exclude forks and mirrors. Each raw URL fixes a 40-character commit. Its SHA-256 must match the reviewed file. The immutable URL doubles as the archive reference. The gates replay the saved bytes and bind the row pointer, package, range and event. As with lifecycle declarations, provenance uses `upstream` and identifies the importer.

Only one level-two Supported Versions section qualifies. The two columns must be Version or Release line, then Supported. Accept `N.x`, `N.x.x`, `N.M.x` and strict upper bounds such as `< 7` or `< 2.4.0`. A check mark (✅ or `:white_check_mark:`) records support in the notes. A cross (❌ or `:x:`) creates an undated security end-of-support draft. An unknown marker, malformed row or overlapping range quarantines the whole table in the notes. A missing row conveys nothing.

The independent audit transcribes both negative rows. On 2026-12-20 both matched (2/2, 100%, initial floor 90%). This covers just two claims. The installed package reports `unsupported` for protobufjs 6.11.4 and socket.io 2.3.0. At 7.0.0 and 2.4.0 respectively it returns `ok`. The axios and quarantined nanoid examples also return `ok`, which means no matching warning and gives no support guarantee.

## Developer tool coverage

The [developer tool coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/dev-tools.json) records reviewed identities, primary sources, lifecycle verdicts and publication-history exceptions. The catalog measures coverage and helps identify projects. Lifecycle claims replay against archived maintainer responses through `tools/importers/dev-tools.ts` and the normal machine evidence gates.

History also covers products whose maintainers publish releases without a line retirement claim. Check the public verdict with `check(purl, version)` and the publication history with `ebb versions <purl> --json`. For example, Zig's release index supplies versions and artifacts, with no lifecycle finding for those versions.

## The importers

| Importer | Registry | Reads | Candidate list |
|---|---|---|---|
| `actions-archived` | `github-actions` | The GitHub archive flag for repositories with a root Action manifest. Only the owner README can name a successor, and only an active Action is accepted. | `tools/importers/selection/actions-top.json` |
| `rubygems-archived` | `ruby` | The GitHub archive flag of the repository a gem's RubyGems metadata names, only when that repository carries the gem's name. Gems without such a repository, forks and monorepos stay without a rule. | `tools/importers/selection/rubygems-archived.json` |
| `swiftpm-archived` | `swift` | The GitHub archive flag of the repository that is the Swift package's identity. | `tools/importers/selection/swiftpm-archived.json` |
| `android-1` | `android` | The Google Play target API level requirement page: one draft per form-factor floor for new apps/updates and for existing-app availability, with `x-android.formFactors` so a detector can avoid Wear / Automotive / TV / XR false positives. Before the stated starting date the drafts are `scheduled-end-of-life`; on or after it they are `end-of-support`. Not scheduled in the weekly workflow: developer.android.com rejects automated requests (HTTP 403); a maintainer runs it by hand against a captured copy (`--replay` or a local HTML file). | none |
| `ci-images-1` | `ci-images` | The runner-images README and the announcement issues it links, filtered to Azure DevOps: Azure Pipelines hosted images that are scheduled for removal or have been retired. | none |
| `cle` | `java` | The [Apache Maven release catalog CLE](https://release-catalog.apache.org/maven/cle.json), using the catalog software ID. Archive events draft removals scoped to the ASF’s primary download servers. See [CLE import and version details](https://velella.sh/ebb/cle/#importing). | none |
| `container-official-images` | `container` | The vendors' own Node.js and Python schedules: one "and older" `end-of-life` rule per image. The Docker Official Images files are read only to note which end-of-life lines still have published tags; they carry no lifecycle data. PostgreSQL, MySQL, and Ruby image rules stay hand-written. | none |
| `container-tags` | `container` | Joins version-bearing Docker Official Images aliases to dated PHP, Go, Ruby, Rust, PostgreSQL, and Eclipse Temurin product rules. Manual Tomcat 8.5 and 10.0 dates come from Apache. Git commit and blobs pin tag declarations. The weekly matrix can produce a draft on the default branch when `EBB_CONTAINER_TAGS` is enabled. | `tools/importers/selection/official-images-policy.json` |
| `cpp-1` | `cpp` | The `cmake_minimum_required` "Changed in version" notes: CMake policy-floor removals and deprecations, with deadlines from the matching Kitware GitHub release. Overlapping floors collapse so a removal wins and a remaining deprecation becomes a band above it. | none |
| `dart-1` | `dart` | The pub.dev package API: direct candidate packages whose publisher set `isDiscontinued`. A valid `replacedBy` package becomes replacement guidance. The package-wide flag produces `vers:semver/*`; scans remain offline and use only reviewed registry data. | `tools/importers/dart-1.ts` |
| `debian-support-depth` | `distro` | The pinned Debian security-support exception lists joined to exact binary builds through ftp-master madison metadata. Limited and ended support claims carry suite-specific scope, archived source references and row pointers; malformed or ambiguous records stay unresolved and out of promoted data. | [Debian support depth coverage](../metrics/coverage/debian-support-depth.json) |
| `database-1` | `database` | The PostgreSQL versioning policy table: one `end-of-life` rule per major version 10 or later that the page marks unsupported and whose final release date has passed. Majors still supported, or ending in the future, are noted, not drafted. The replacement is the oldest supported major with more than a year left. | none |
| `database-2` | `database` | The endoflife.date index for Redis and MongoDB Server: one `end-of-life` rule per `major.minor` release line (Redis 5 and later, MongoDB 4 and later) whose end date has passed. A product is drafted only when endoflife.date links the vendor's own support policy, which is the first source; lines with no end date, or an end date in the future, are noted, not drafted. | none |
| `declared` | `declared` | Validates lifecycle declarations pinned to the latest npm or PyPI release commit passes them through the release-commit, repository and schema gates, and drafts their Ebb milestones. `declared-run` then promotes the drafts through the machine gates and retires dropped declarations. If a checked-in vendor rule has the same range and event, the result is one rule with the declaration first and the other source second. Set `GH_TOKEN` for live runs beyond the unauthenticated GitHub API limit. | `tools/importers/declared-candidates.ts` |
| `dotnet-1` | `dotnet` | The official .NET releases index: one `end-of-support` rule per release line whose end-of-life date has passed, each with its date. Lines that end in the future are noted, not drafted. | none |
| `dotnet-2` | `dotnet` | The NuGet registration API supplies publisher-flagged ranges of stable listed versions, reasons, messages and alternates. CriticalBugs-only notices require a complete major. With `EBB_NUGET_RANKED=true`, the [weekly NuGet workflow](https://github.com/velella-sh/ebb/actions/workflows/nuget-drafts.yml) checks every registration in the pinned 4,000-package selection, plus seeds and previously tracked packages. The monthly selection workflow refreshes the ranking and all observations together. | `tools/importers/dotnet-candidates.ts`, `tools/importers/selection/nuget-top.json` |
| `nuget-version-history` | `dotnet` | The NuGet registration API supplies every version, including unlisted ones, with listed state, reasons, messages and alternate ranges kept separate. A package's inline and linked pages are traversed before the catalog cursor advances, revisions compare complete snapshots, and a missing page preserves the prior snapshot. | [NuGet version history coverage](../metrics/coverage/nuget-version-history.json) |
| `distro-alpine` | `container` | Alpine's official release branches JSON. | Packaged vendor feed acceptance |
| `distro-debian` | `container` | Debian `distro-info-data` CSV. Distinguishes standard support and LTS. | Packaged vendor feed acceptance |
| `distro-ubuntu` | `container` | Ubuntu `distro-info-data` CSV. Uses server end dates when available. | Packaged vendor feed acceptance |
| `distro-packages` | `distro` | Package lifecycles for Debian 11+, Ubuntu LTS 22+, Alpine 3.21+ and Red Hat Enterprise Linux 8+ (`pkg:deb`, `pkg:apk`, `pkg:rpm`). The release dates come from `distro-info-data`, Alpine's `releases.json` and the Red Hat life-cycle API. The package versions come from `sources.debian.org`, Launchpad, the Alpine APKBUILD files and Red Hat Security Data. The packages are the top entries of `tools/importers/selection/distro-top.json`, ranked by Debian popcon, with at most ten per distribution. A version with no recorded evidence stays uncovered. Not scheduled in the weekly workflow until the drafts pass the evidence gates; a maintainer runs it by hand with `--replay`. | `tools/importers/selection/distro-top.json` |
| `endoflife-date` | `container` | The endoflife.date API v1 as an index over a sorted candidate list: one "and older" `end-of-life` rule per official Docker image. A product is drafted only with an official image and a release-policy link to the vendor's own page, which becomes the first source; endoflife.date is cited only as an index. | `tools/importers/endoflife-candidates.ts` |
| `go-1` | `go` | The Go release history and support policy: one `end-of-support` rule per Go release line that has lost support, from the "two newest major releases" policy. | none |
| `go-2` | `go` | Official Go proxy deprecations for six reviewed modules, plus module deprecations and author retractions with the optional [ranked selection](https://github.com/velella-sh/ebb/blob/main/tools/importers/selection/go-top.json) passed to `--go-selection`. | `tools/importers/go-2.ts` |
| `java-1` | `java` | The Oracle Java SE Support Roadmap and the Eclipse Temurin support page: one `end-of-support` rule per group of non-LTS JDK feature releases whose last Premier Support month is over, citing Temurin where it lists a release as EOSL. LTS releases are never drafted. The sources give a month, so the rules have no `deadline`. | none |
| `java-2` | `java` | Maven Central: dependencies whose own POM declares a `<relocation>` to new coordinates, found by walking down from the newest version while each POM keeps the same relocation. A relocation that only changes the version is skipped. | `tools/importers/maven-candidates.ts` |
| `jvm-vendors` | `java` | Vendor support calendars for JDK distributions and lifecycle notices for Kotlin, Gradle and Maven. Run manually. Each product keeps its own identity and support phase. See [JVM coverage](jvm-coverage.md). | none |
| `kubernetes-1` | `kubernetes` | The Kubernetes Deprecated API Migration Guide: one `removed` rule per group, kind, and API version the guide says is no longer served. The guide names the release, not a date, so the `deadline` is the date of that release's announcement on kubernetes.io, from a small dated table in the importer. | none |
| `kubernetes-gates` | `kubernetes` | The official website front matter and release announcements establish the gate's exact removal minor and release day. Requires `--gate-website` and a local checkout. | none |
| `helm-deprecated` | `helm-charts` | Publisher index flags from independently checked locations for the committed Artifact Hub selection. Finds chart-wide flags and explicitly deprecated historical versions. | none |
| `kubernetes-2` | `kubernetes` | The Kubernetes release history: one `end-of-life` rule per minor release among the five newest whose published end-of-life date has passed. These rules describe Kubernetes itself (`pkg:generic/kubernetes`), not an API version, and no detector reads them yet. Not scheduled in the weekly workflow until one does; run it by hand. | none |
| `managed-aws-database` | `database` | RDS, Aurora, DocumentDB, MSK, MQ, Neptune, OpenSearch Service and Glue Spark calendars. | `tools/importers/managed/calendars.json` |
| `managed-aws-kubernetes` | `kubernetes` | Amazon EKS standard and extended support calendar. | `tools/importers/managed/calendars.json` |
| `managed-azure-database` | `database` | Azure Database standard and extended support tables. | `tools/importers/managed/calendars.json` |
| `managed-azure-kubernetes` | `kubernetes` | AKS release and long-term support calendars. | `tools/importers/managed/calendars.json` |
| `managed-google-database` | `database` | Cloud SQL version policies and support calendars. | `tools/importers/managed/calendars.json` |
| `managed-heroku-database` | `database` | Heroku Postgres end-of-life dates. | `tools/importers/managed/calendars.json` |
| `managed-google-kubernetes` | `kubernetes` | GKE standard and extended release schedule. | `tools/importers/managed/calendars.json` |
| `nodejs-schedule` | `nodejs` | The Node.js Release Working Group's `schedule.json`: one `end-of-life` rule per release line from v18 whose end date has passed. | none |
| `php-1` | `php` | The PHP release-branch JSON (`/releases/branches.php`), the machine-readable form of the [supported versions](https://www.php.net/supported-versions.php) / eol tables: one `end-of-life` rule per branch from 7.0 whose security-support end date has passed. Older lines are noted and skipped. Replacement is the lowest branch still in active support (`state: stable`), not security-only. | none |
| `php-2` | `php` | [Packagist list](https://packagist.org/apidoc#list-packages) with a floor of 100,000 lifetime downloads. Composer metadata confirms each `deprecated` draft. | Full abandonment list in the weekly scan |
| `platform-ad-manager` | `infrastructure` | The Ad Manager SOAP API deprecation and sunset schedule: one `scheduled-end-of-life` rule per reviewed `v2026xx` row with its sunset day. | none |
| `platform-aws-java` | `java` | The AWS SDK for Java 1.x README: one `end-of-support` rule per reviewed 1.x Maven artifact (`aws-java-sdk`, its BOM and four service artifacts). | none |
| `platform-aws-js` | `npm` | The AWS SDK for JavaScript v2 README: the 2.x end-of-support day and the v3 successor. | none |
| `platform-azure-servicebus` | `java` | The Microsoft Service Bus library retirement notice: the retirement day for `com.microsoft.azure:azure-servicebus` and its `com.azure` successor. | none |
| `platform-github-rest` | `infrastructure` | The GitHub REST API version table: the end-of-support day for the `2022-11-28` selector and the `2026-03-10` replacement. | none |
| `platform-google-genai` | `npm` | The Gemini API libraries notice: the deprecation day for `@google/generativeai` and the `@google/genai` successor. | none |
| `python-release-cycle` | `python` | `peps.python.org/api/release-cycle.json`: the single "Python X.Y and older" runtime rule the Python detector reads. | none |
| `python-release-lines` | `python` | Ended Wagtail, Ansible and Celery release lines from the Wagtail release schedule, the Ansible maintenance page and the Celery security policy. NumPy and pandas publish no end date, so they get no rule. | none |
| `models-anthropic-api` | `ai-models` | Claude API deprecation history and named model aliases. | [Model inventory](../metrics/coverage/ai-models.json) |
| `models-aws-bedrock` | `ai-models` | Bedrock EOL notices for named model IDs in published AWS Regions. | [Model inventory](../metrics/coverage/ai-models.json) |
| `models-gemini-api` | `ai-models` | Gemini API model shutdowns, earliest possible dates and reroutes. | [Model inventory](../metrics/coverage/ai-models.json) |
| `models-openai-api` | `ai-models` | OpenAI API shutdown and replacement tables for exact model IDs. | [Model inventory](../metrics/coverage/ai-models.json) |
| `support-policies` | `npm` | ESLint, Electron and React Native [rolling support policies](spec/support-policies.md) applied to npm publication dates. | Reviewed policies in `tools/importers/support-policies.ts` |
| `security-md-lines` | `npm` | Explicit security support tables pinned to npm release commits. | Reviewed npm top packages in `tools/importers/security-md.ts` |
| `npm-deprecated` | `npm` | `registry.npmjs.org/<name>`: packages whose latest version carries a deprecation notice, with publisher-named replacements when valid. | `tools/importers/selection/npm-top.json` plus `tools/importers/npm-candidates.ts` |
| `npm-deprecated-versions` | `npm` | `registry.npmjs.org/<name>`: whole major release lines deprecated by npm publishers when `latest` is not deprecated. | `tools/importers/selection/npm-top.json` plus `tools/importers/npm-candidates.ts` |
| `npm-version-depth` | `npm` | `registry.npmjs.org/<name>`: version-level npm deprecation ranges with sparse patch, partial-major and prerelease exclusions, exact messages and raw source revisions from the pinned cohort. | [npm version depth coverage](../metrics/coverage/npm-version-depth.json) |
| `osv` | `osv` | The OSV query API: for each candidate lifecycle rule, advisory ids whose affected ranges for that package name no fixed version. Drafts land in `registry/osv.json` and ship in the [data bundle](DATA.md); scans attach them to matching findings as `advisoryIds` offline. | `tools/importers/osv-candidates.ts` |
| `pypi-inactive` | `python` | PyPI's JSON API: an explicit Inactive release classifier or a deprecation notice at the start of the summary. | `tools/importers/selection/pypi-top.json` plus `tools/importers/pypi-candidates.ts` |
| `pypi-status` | `python` | PyPI's Simple API (PEP 792 project status markers): archived, deprecated, and quarantined projects. | `tools/importers/selection/pypi-top.json` plus `tools/importers/pypi-candidates.ts` |
| `pypi-yanked` | `python` | PyPI's Simple API: releases whose complete file inventory is yanked, preserving per-file reasons, reinstatements and partial-withdrawal notes from the pinned cohort. | [PyPI yanked coverage](../metrics/coverage/pypi-yanked.json) |
| `server-software-container` | `container` | Manual. Pinned Docker Official Images definitions and maintainer support policies. | [Server and database coverage](../metrics/coverage/server-software.json) |
| `server-software-database` | `database` | Manual. Published server maintenance and support schedules. Replay Oracle from the text extraction of its retained PDF. | [Server and database coverage](../metrics/coverage/server-software.json) |
| `server-software-infrastructure` | `infrastructure` | Manual. Maintainer lifecycle announcements and line schedules. | [Server and database coverage](../metrics/coverage/server-software.json) |
| `server-software-java` | `java` | Manual. Apache Tomcat support announcements. | [Server and database coverage](../metrics/coverage/server-software.json) |
| `framework-angular` | `npm` | Manual. Angular's historical support schedule and the published npm co-update group for Angular 20. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-angularjs` | `npm` | Manual. AngularJS's supported-versions policy and the 1.8.3 distribution build. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-electron` | `npm` | Manual. Electron's published major release schedule. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-laravel` | `php` | Manual. Laravel release support tables for 5.0 to 9, and the 8.83.0 manifest's `self.version` components for Laravel 8. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-phpunit` | `php` | Manual. PHPUnit's supported-versions table. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-quarkus` | `java` | Manual. Quarkus community end-of-life table and the 3.8.6.1 BOM. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-rails` | `ruby` | Manual. Rails maintenance policy editions, the end-of-support announcement, and the exact-version dependencies in the Rails 6.0.0 gemspec. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-react-native` | `npm` | Manual. The official release posts that declare each React Native line unsupported. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-spring-framework` | `java` | Manual. Spring Framework's open-source support announcement and the 5.3.39 and 6.0.23 BOMs. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `framework-symfony` | `php` | Manual. Symfony release JSON for every ended branch, and the 7.2.9 manifest's `self.version` components for 7.2. | [Framework coverage inventory](../metrics/coverage/frameworks.json) |
| `github-actions-runtime` | `github-actions` | Each action's own `action.yml` at every release tag and moving major tag: one rule for each retired Node.js runtime, covering only the releases that declare it. | `tools/importers/github-actions-candidates.ts` |
| `image-variants` | `image-variants` | Weekly Docker Official Images library snapshot with a seven-day freshness target. The workflow proposes a table draft for review when source files change. | Official images with container rules |
| `python-compatibility` | `runtime-support` | Fixed Django, Flask, FastAPI, NumPy and pandas release sources: documented Python support at patch boundaries, separate from PyPI `Requires-Python` metadata. Replays from a pinned selection and bounded checkpointed requests. | [Python compatibility coverage](../metrics/coverage/python-compatibility.json) |
| `javascript-compatibility` | `javascript-compatibility` | Monthly. Joint Angular Node.js, TypeScript and RxJS rows plus release-scoped Next.js documented and declared minima from the pinned selection. | `tools/importers/selection/javascript-compatibility.json` |
| `database-driver-compatibility` | `database-driver-compatibility` | Monthly. Joint pgJDBC and Connector/J driver rows binding releases to JVM minima and PostgreSQL or MySQL server ranges from the pinned selection. | `tools/importers/selection/database-driver-compatibility.json` |
| `gpu-compatibility` | `gpu-compatibility` | Monthly. NVIDIA driver minima and official PyTorch and TensorFlow CUDA build configurations. | `tools/importers/selection/gpu-compatibility.json` |
| `kubernetes-compatibility` | `kubernetes-compatibility` | Monthly. Directional Kubernetes API server, kubelet, kube-proxy and kubectl version skew policies from the official policy page and pinned selection. | `tools/importers/selection/kubernetes-compatibility.json` |
| `runtime-support` | `runtime-support` | npm `engines.node` and PyPI `Requires-Python`. Run on demand to draft a compatibility table. | npm and PyPI subjects in the registry and the documented frameworks |
| `rhel-appstreams` | `distro` | The Red Hat Enterprise Linux Application Streams lifecycle tables, retired rolling streams table and RHEL lifecycle API: scoped distribution claims for the frozen RHEL 8, 9 and 10 cohort, with Full Life and Rolling streams inheriting the RHEL major maintenance end only where the source calls them coextensive. Unresolved cohorts stay out of promoted data with reasons. | [RHEL Application Streams coverage](../metrics/coverage/rhel-appstreams.json) |
| `ruby-1` | `ruby` | The Ruby maintenance branches page: one `end-of-life` rule per release line the page marks eol, with its published end-of-life date. | none |
| `rust-1` | `rust` | `RELEASES.md` in the Rust repository: the one 'Rust 1.N and older are no longer supported' rule, from the policy that only the most recent stable release is supported. It moves every six weeks; headings dated in the future are ignored. | none |
| `rust-2` | `rust` | Pinned RustSec unmaintained advisories confirmed by the registry, plus yanked crate versions from the crates.io sparse index that Cargo itself reads. | [Cargo yanked coverage](../metrics/coverage/cargo-yanked.json) |
| `rustsec` | `rust` | Reviewed RustSec advisories marking a crate unmaintained. The weekly workflow keeps the original response and advisory ID pointer. | `tools/importers/rustsec.ts` |
| `serverless-1` | `serverless` | The AWS Lambda supported and deprecated runtimes tables: one rule per deprecated managed runtime identifier (`pkg:generic/aws-lambda-runtime/<id>`), with the published deprecation date. Past dates are `end-of-life`; dates within twelve months are `scheduled-end-of-life`. Replacement is up to two currently supported identifiers in the same language family. | none |
| `serverless-2` | `serverless` | The Google Cloud Functions / Cloud Run functions runtime support schedule: one rule per runtime identifier with a calendar decommission date (`pkg:generic/google-cloud-functions-runtime/<id>`). Past decommission dates are `end-of-life`; dates within twelve months are `scheduled-end-of-life`. Replacement is up to two non-preview runtimes in the same language family that are not yet decommissioned. | none |
| `shell-1` | `shell` | The PowerShell support lifecycle end-of-support tables: one `end-of-life` rule per PowerShell 7 release whose date has passed, plus one rule for all of PowerShell 6. Releases still supported are noted, not drafted. Windows PowerShell follows the Windows lifecycle and is never drafted. The replacement is the oldest release with more than a year of support left. | none |
| `swift-1` | `swift` | Apple's App Store upcoming-requirements listing: one `end-of-support` rule per Xcode upload floor band (versions below each dated "built with Xcode N" minimum). iOS/iPadOS deployment-target, notary, and tvOS-only entries are noted and skipped. | none |
| `vendor-rds-postgres` | `database` | Amazon RDS PostgreSQL major-version standard support calendar. | Packaged vendor feed acceptance |
| `vendor-rhel` | `container` | Red Hat Enterprise Linux minor-release retirement schedule. | Packaged vendor feed acceptance |
| `vendor-sles` | `container` | SUSE Linux Enterprise Server service pack and release support tables. | Packaged vendor feed acceptance |
| `terraform-1` | `terraform` | The `hashicorp/terraform` GitHub releases: one `end-of-support` rule per 1.x release line that is no longer one of the two most recent, with the date of the `.0` release two lines later as its deadline. Lines still inside that window are noted, not drafted. The window comes from the HashiCorp support policy, which the importer links but does not read. | none |
| `terraform-2` | `terraform` | The major-version upgrade guides of the `aws` (6), `azurerm` (4.0), and `google` (6.0.0) providers. The guides describe resource and argument changes, not provider-version support, so this importer drafts no rule: it reports dated service or resource lifecycle statements and explicitly named replacements in the guide section. The monthly provider workflow records the resulting evidence. | `tools/importers/terraform-2.ts` |
| `terraform-3` | `terraform` | Pinned provider schemas and release documentation. Drafts version-bounded resource, data source, and removed attribute rules with archived sources. | `tools/importers/terraform-3.ts` |
| `runner-images` | `github-actions` | GitHub-hosted runner retirement announcements. Each exact label has a `pkg:generic/github-runner/<label>` rule, scheduled until its announced day and removed beginning that day. | none |

The monthly PyPI selection refresh pins the [30-day download export](https://github.com/hugovk/top-pypi-packages) and takes the first 15,000 distinct PEP 503 names. The publisher queries [ClickPy](https://github.com/ClickHouse/clickpy), whose documented input is PyPI's public BigQuery download data. The selection supplies names and order. The importers read lifecycle evidence directly from PyPI. Index markers take precedence over classifier and summary evidence. A release upload day describes the release, and the draft carries no deprecation deadline. The live importer reads serially, respects server cooldown, and can revalidate a compact Simple response with its ETag on the next run. Failed reads are listed in the draft notes. The weekly jobs use ranked candidates and propose verified registry changes. The monthly job proposes changes to the selection. Set the repository variable `EBB_PYPI_RANKED` to `false` to pause ranked runs; the curated status importer remains available. A maintainer can run either importer with `--pypi-selection tools/importers/selection/pypi-top.json`. Without it, the command uses the curated candidates.

Keep the observed inputs with the coverage calculation. Run the capture against the pinned selection, then run the offline report from the saved evidence and reviewed registry.

```sh
node dist/tools/importers/pypi-audit.js scratch/pypi-observations.json scratch/ebb-pypi-status
node dist/tools/coverage/pypi-inactive.js scratch/pypi-observations.json
```

The audit checkpoints completed projects against the pinned ranking. Reuse the same observation file and cache directory to resume after a server cooldown. The observation date is the UTC day the scan started. A complete audit records the snapshot metadata and selection order so the offline report can be reproduced after a monthly refresh. Use `--partial` for a checkpoint or an explicitly sampled cohort. The [5,000-project observations](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/pypi-inactive-observations.json) report 25 archived projects, 25 Inactive classifiers and one summary notice after index priority. The [coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/pypi-inactive.json) matches flags against the canonical rules and lists the uncovered projects. It records `complete: false` because both endpoints returned HTTP 404 for one selected project.

Ranked scans follow base-install `Requires-Dist` metadata transitively and record each new project's first parent. Extra-only edges and edges that cannot be installed on supported CPython 3.11–3.14 are excluded. For a live audit that includes the closure, use the same checkpoint directory on each retry.

```sh
node dist/tools/importers/pypi-audit.js scratch/pypi-full.json scratch/ebb-pypi-status --closure scratch/ebb-pypi-full
```

The weekly Maven importer uses the pinned [GitRanks direct-dependent ranking](https://gitranks.com/packages/maven/dependents/1) and the two most-used [Hibernate group artifacts](https://mvnrepository.com/artifact/org.hibernate?repo=central) from the recorded snapshot. Maven Central POMs supply relocation evidence. The ranked importer bounds the rule to observed versions and checks a current POM for the successor. Run `node dist/tools/coverage/pypi-maven-full.js` to regenerate the [offline coverage report](../metrics/coverage/pypi-maven-full.json). It includes the full PyPI audit with dependency candidates, the original rank samples and scan cost estimates, and the Maven cohort with its workflow observation.

The first ranked PyPI review covers all 51 flags in the recorded audit. Verify the event against PyPI’s project page and the JSON classifier or summary, or against the Simple API marker for a status rule. Include a verified archive when available. Run `check()` and `rulesFor()` from a clean installation of the staged tarball for `rsa`, `bleach`, `opentracing`, and two promoted cases, then repeat against the published package.

The NuGet selection uses the 4,000 rows accessible through the public search API and orders those rows by their reported download counts. Registration observations include a row for every selected package, including packages with no qualifying deprecation. [The offline coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/nuget-deprecated.json) counts a package as covered when every observed qualifying stable version matches a published deprecation rule. A same-package alternate is an `upgrade`. If the publisher range includes an affected version, the registry records a verified unaffected release within that range. The alternate-target count includes both upgrades and successors.

The committed NuGet evidence snapshots preserve the official registration response's page links and lifecycle fields (`version`, `listed` and `deprecation`) and record the URL and SHA-256 of the response text read from NuGet. They omit unrelated package metadata. Registry archive URLs pin these snapshots to an immutable commit. The weekly workflow proposes new evidence for review through a draft PR. It updates that PR when it finds changes. Use the `publish-snapshot` input on a manual run to propose a fresh observed draft even when the lifecycle claims already match the registry.

Some registries have no list of what is deprecated (pub.dev, npm, and PyPI expose a flag per package), so those importers check a **candidate list**. To widen coverage, add a name to the list in a pull request: one line, in sorted order. A candidate that is not deprecated produces no rule, and the importer names it in its notes so it can be removed.

Set the repository variable `EBB_PACKAGIST_RANKED` to `true` to enable the monthly ranked selection proposal. A manual selection refresh produces a read-only artifact. Packagist orders the selection by weekly downloads. The stored count for the last package is the lifetime count returned on that row. The [coverage file](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/packagist-abandoned.json) counts package-wide deprecation and exact structured successors from the committed snapshot.

Prepare ranked Packagist drafts and look up their archive captures before registry review. The archive command only updates the pending draft file. Its progress file lets the lookup resume without repeating successful requests. The [first review sample](https://github.com/velella-sh/ebb/blob/main/tests/fixtures/importer-reviews/php-2-review-sample.json) records seven pairs of captures.

```sh
npm run build --silent
node dist/tools/importers/run.js php-2 --out scratch/ebb-packagist-drafts.json
node dist/tools/sources/archive-sources.js --backfill --draft scratch/ebb-packagist-drafts.json \
  --max-sources 50 --max-requests 50 --progress scratch/ebb-packagist-archives.json \
  --out scratch/ebb-packagist-archive-report.json
```

Completed sources drop out of the next batch. Use `--offset` to skip sources the report lists as unresolved. Use `--submit` for missing captures and inspect the replayed package page and Composer metadata before recording an archive check as passing. Keep proposals in download rank order. Record the verifier and passing evidence checks when promoting them. If a reviewed entry already exists, preserve its rule ID and stronger dated evidence.

Run `node dist/tools/coverage/packagist-abandoned.js metrics/coverage/packagist-abandoned.json` after promotion to measure coverage from the registry. Test the candidate tarball and then the published release against Swiftmailer, Doctrine Annotations, Symfony Debug, and three newly promoted packages.

The weekly Action retirement drafts and monthly selection refresh run on schedule now that the initial 48 archived Actions and 18 runner labels have explicit confidence and recorded evidence review in `registry/github-actions.json`. The [Action selection workflow](https://github.com/velella-sh/ebb/actions/workflows/actions-top.yml) refreshes the 100-star threshold across GitHub's `github-actions`, `github-action`, and `actions` topics and opens a selection-only draft pull request. The runtime registry and inventory continue to supply reviewed Actions below the threshold. A repository archive maps to `end-of-life` for all versions without a deadline. Check the official evidence and complete the review trail before accepting a draft. The [archive and runner coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/actions-archived.json) counts only committed registry rules. A matching runner label or a source conflict is recorded even after GitHub removes the label from its live README. To regenerate it, run `node dist/tools/coverage/actions-archived.js` after building.

For `macos-13`, GitHub Actions reported [deprecation earlier on December 8, 2025](https://github.com/WebGoat/WebGoat/actions/runs/20022484441) and [retirement later that day](https://github.com/FusionAuth/homebrew-fusionauth/actions/runs/20029743372). The date applies to the exact label in those runs. GitHub's notice also names the `-large` and `-xlarge` variants, whose actual retirement day is pending verification.

- `github-actions-runtime` relies on a small table of retired Node.js runtimes in `tools/importers/github-actions.ts`. Each row is a dated fact with the GitHub post that states it. Add a row, with its source, when GitHub retires another runtime.

The [NuGet search API](https://learn.microsoft.com/en-us/nuget/api/search-query-service-resource#search-for-packages) permits a maximum `skip` of 3,000 and `take` of 1,000. The monthly workflow preserves the previous 4,000-package selection when it cannot retrieve a complete replacement.

After building, run `node dist/tools/importers/nuget-audit.js metrics/coverage/nuget-deprecated-observations.json` to refresh every registration in the pinned selection. Run `node dist/tools/coverage/nuget-deprecated.js` to rebuild the report offline from those observations and the published registry.

## Expanded registry promotion

The Tuesday lifecycle workflow uses the same budgeted promotion jobs for NuGet, Packagist, Go and RustSec. Each registry gets its own generated pull request, and the required CI checks control auto-merge. The run artifacts record covered, carried, held and failed candidates. Updates preserve established rule IDs and require an archived registry response that passes the claim gate.

- NuGet uses a catalog cursor and confirms the affected versions against registration. New candidates require 10,000 lifetime downloads. The cursor starts on December 8, 2026, with the historical ranked data already in the registry. The importer saves its cursor after processing the catalog batch and revisits flagged packages in later runs.
- Packagist checks the complete official abandonment list and requires 100,000 lifetime downloads. The importer confirms the flag in the package's Composer metadata.
- Go checks the pinned 3,000-module list and two levels of explicit requirements from the proxy. The importer skips indirect requirements in dependency manifests, including those brought in only by tests.
- Rust reads the pinned RustSec advisory database. The importer verifies each crate-wide advisory against RustSec's OSV response and the crates.io package record.

To verify production without waiting behind the full weekly workflow, run
`gh workflow run importers.yml --ref main -f registry-scope=expanded`.
To retry one source, pass its importer ID as `registry-scope`. Both paths use
the same budget, gates and importer state as the weekly workflow.

Use the same `--scan-checkpoint` directory when retrying a scan. The weekly workflow saves progress between attempts. For a local run, use `--nuget-catalog-state FILE` with `dotnet-2`, `--full-packagist` with `php-2`, `--go-selection tools/importers/selection/go-top.json --go-closure` with `go-2`, or `--rustsec-db DIR` with `rust-2`. Use `--evidence-out FILE` to keep registry evidence.

The [coverage observations](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/registries-rest.json) identify where the denominator is a sample. Run `node dist/tools/coverage/registries-rest.js` after building to recalculate coverage against the checked-in rules. The release workflow checks all four registries from the installed tarball.

## Terraform provider schemas

The [monthly schema workflow](https://github.com/velella-sh/ebb/actions/workflows/terraform-schema.yml) records the first and last observed stable release of the current major and the last of the previous major for each of the three supported HashiCorp providers. Each schema artifact identifies its exact provider version and the SHA-256 verified against the package listed in the [Terraform Registry](https://registry.terraform.io/). The workflow uses a fresh minimal configuration and an isolated local provider mirror. It produces evidence artifacts with read-only repository permissions.

The offline report reads only those snapshots. It separates resource and data-source lifecycle flags from attribute counts, and reports a removal only where the item appears in the previous major's last recorded schema and is absent from the next major's first schema. A deprecation flag proves the item was deprecated by the sampled version. A guide or fully bounded consecutive releases must establish the first affected version before a rule can use that lower bound.

For example, the pinned [AWS v4 guide](https://github.com/hashicorp/terraform-provider-aws/blob/v4.0.0/website/docs/guides/version-4-upgrade.html.md#resource-aws_s3_bucket_object) explicitly names `aws_s3_object` for `aws_s3_bucket_object`. The [AzureRM v4 guide](https://github.com/hashicorp/terraform-provider-azurerm/blob/v4.0.0/website/docs/guides/4.0-upgrade-guide.html.markdown#azurerm_graph_account) records the `azurerm_graph_account` removal and names `azurerm_graph_services_account`. The pinned [Google v7 guide](https://github.com/hashicorp/terraform-provider-google/blob/v7.0.0/website/docs/guides/version_7_upgrade.html.markdown#resource-google_beyondcorp_application-is-now-removed) names the successor to `google_beyondcorp_application`. Scope includes the provider and distinguishes resources, data sources and attributes even if they reuse a name. The drafts use generic PURLs with the publisher, provider repository, and item kind in the namespace. No registered PURL type currently identifies a provider component. This keeps kinds distinct because Ebb ignores qualifiers and subpaths in component matching.

| Item | Draft PURL |
| --- | --- |
| Resource | `pkg:generic/hashicorp/terraform-provider-aws/resource/aws_s3_bucket_object` |
| Data source | `pkg:generic/hashicorp/terraform-provider-aws/data-source/aws_s3_bucket_object` |
| Resource attribute | `pkg:generic/hashicorp/terraform-provider-aws/resource-attribute/aws_api_gateway_deployment.invoke_url` |

The schema job produces ebb-importer rule drafts and per-provider coverage. It bounds each draft at the newest corroborating schema and keeps both reviewed and draft results visible. Registering these identities as public rule keys and enabling automated proposal PRs depend on evidence verification tracked in [#1286](https://github.com/velella-sh/ebb/issues/1286).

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

Chart rules live in their own registry, `registry/helm-charts.json`, and the `helm-deprecated` importer drafts into it. The [Helm chart contract](https://velella.sh/ebb/helm-charts/) defines the identity, the affected range and what never becomes a rule. A release also runs `tests/package-diet/helm-charts.ts` against the packed candidate and the published package. It checks deprecated charts, the dated `stable` and `incubator` repository end-of-life records (kept in the Kubernetes registry) and a chart with no declaration, whose result keeps `coverage: "none"`.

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

`npm run check` already verifies that every committed recording is valid and named for its importer, that no bundled rule is still `ebb-importer`, and that `npm test` includes tests in subdirectories.

## Official container image tag inventory

[Docker Official Images](https://github.com/docker-library/official-images/tree/4487920cec492d70ce10bf7e1a5cf8a6fd463014/library) records image definitions. Registry retention requires separate evidence. The pinned inventory covers 141 image definitions. It distinguishes vendor policies, product rules linked by stable ID, and files whose dated vendor policy could not be verified. Tag aliases qualify only when each declaring block resolves to the same explicit version. Distro, architecture, and unversioned aliases provide no lifecycle date. A grouped product rule must have a verified date for the selected release line.

The current pin omits `php:7.4-apache`, `tomcat:8.5`, and `golang:1.21`. Historical Git revisions establish which versioned spellings Docker declared at the time. The bundled PHP and Tomcat rules use these historical declarations alongside the vendor dates. Historical aliases that can follow newer release lines, such as `php:8`, stay outside the rules. Loose SemVer also treats `php:8.0-apache` and `php:8-apache` as equal, so the 8.0 rule uses versioned patch tags such as `php:8.0.30-apache`. The existing Go container rule agrees with the vendor's line-specific date for `1.21` but reports end of life instead of end of support. [PHP end-of-life table](https://www.php.net/eol.php) · [Go release history](https://go.dev/doc/devel/release) · [Tomcat 8.5 notice](https://tomcat.apache.org/tomcat-85-eol.html) · [Tomcat 10.0 notice](https://tomcat.apache.org/tomcat-10.0-eol.html)

Reproduce the offline report with `node dist/tools/coverage/container-tags.js` and the ebb-importer rules with `node dist/tools/coverage/container-tags.js --drafts`. The report records counts for the current pin and lists historical declarations and conflicts with their own commits. The separate `container-tags-capture` command reads each policy-bearing image definition at the recorded commit, checks the Git blob, and writes the current snapshot for review.

The weekly run uses the observed tag assignments and linked product rules. Only gated lifecycle changes are proposed for registry promotion.

## What importers are not

- They do not decide what is true. A source can be wrong or ambiguous; the reviewer decides.
- They do not run on a schedule yet. Scheduling importers to open data pull requests is a separate step.
- They do not touch scans. A repository scan uses only the bundled registry and never the network.

## Managed Kubernetes and database calendars

The [calendar inventory](https://github.com/velella-sh/ebb/blob/main/tools/importers/managed/calendars.json)
maps 23 AWS, Google Cloud, Azure and Heroku products to one PURL and one target registry per product.
The baseline counts record the first capture and its registry snapshot. The recordings preserve the vendor table cells and retrieval day. The coverage report uses
only those recordings and checked-in registries.

```sh
npm run build
node dist/tools/importers/managed.js aws kubernetes > scratch/managed-aws-kubernetes.json
node dist/tools/coverage/managed-versions.js
```

Pass `--live` after the registry to read the official tables instead of the recordings. The draft
runner also accepts `managed-aws-database`, `managed-aws-kubernetes`, `managed-azure-database`,
`managed-azure-kubernetes`, `managed-google-database` and `managed-google-kubernetes`, plus `managed-heroku-database`. Each has a
30-day freshness target. The weekly matrix runs managed drafts on the default branch. A parser error fails the draft job. When `EBB_MANAGED_CALENDARS` is enabled the failure job also opens or updates an issue for the affected calendar.

The [coverage report](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/managed-versions.json)
records 373 rows, 265 with at least one exact day. It compares exact phase, range and date and
explains each uncovered calendar row. The [archived sample](https://github.com/velella-sh/ebb/blob/main/tests/fixtures/importer-reviews/managed-versions-archive-sample.json)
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

### Managed service identities

The 2026-12-20 [product catalog](https://endoflife.date/api/v1/products/) check found ten matching
product names. Two Azure products already had rules. Eight more now have dated rules. Each identity
below takes the `pkg:generic/` prefix. The linked vendor tables supply the evidence for weekly
drafts and the source recheck. The per-calendar capture day in the inventory distinguishes newer
tables from the original December 5 recordings.

| Catalog product | Service identity | Scope and evidence |
| --- | --- | --- |
| amazon-documentdb | aws-documentdb | [Engine versions](https://docs.aws.amazon.com/documentdb/latest/devguide/docdb-version-support-dates.html) have separate standard and extended support dates. |
| amazon-msk | aws-msk | [Kafka builds](https://docs.aws.amazon.com/msk/latest/developerguide/supported-kafka-versions.html) match exactly unless AWS specifies a whole x line. The tiered suffix needs a separate identity. |
| amazon-mq-activemq | aws-mq/activemq | [ActiveMQ](https://docs.aws.amazon.com/amazon-mq/latest/developer-guide/activemq-version-management.html) broker minor lines. |
| amazon-mq-rabbitmq | aws-mq/rabbitmq | [RabbitMQ](https://docs.aws.amazon.com/amazon-mq/latest/developer-guide/rabbitmq-version-support.html) broker minor lines. |
| amazon-neptune | aws-neptune | [Engine releases](https://docs.aws.amazon.com/neptune/latest/userguide/engine-releases.html) use four numeric components. Adjacent patches can have different end dates. |
| amazon-opensearch | aws-opensearch/opensearch | [OpenSearch Service](https://docs.aws.amazon.com/opensearch-service/latest/developerguide/what-is.html) lists explicit minor ranges and revised extended dates. Exclude the separate Elasticsearch table. |
| amazon-glue | aws-glue/spark | [Spark jobs](https://docs.aws.amazon.com/glue/latest/dg/glue-version-support-policy.html) share an end-of-life date per line. Support end dates can depend on the language. Python shell and notebooks have separate schedules. |
| heroku-postgres | heroku-postgres | [Major versions](https://devcenter.heroku.com/articles/heroku-postgres-version-support) with exact end-of-life dates. Quarter estimates stay undated. |
| azure-database-for-mysql | azure-database-mysql | [Flexible Server](https://learn.microsoft.com/en-us/azure/mysql/concepts-version-policy) standard and extended support. |
| azure-database-for-postgresql | azure-database-postgresql | [Standard](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/concepts-version-policy) and [extended](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/extended-support) dates exclude preview regions. |

The catalog lists Cloud SQL Auth Proxy separately. [Cloud SQL](https://docs.cloud.google.com/sql/docs/db-versions)
keeps its existing `google-cloud-sql-postgresql`, `google-cloud-sql-mysql` and `google-cloud-sql-sql-server`
identities. PostgreSQL and MySQL drafts use the deprecation column. Paid support starts earlier.
The SQL Server rows require edition-specific identities.

## Ranked npm deprecations

The committed selection ranks 10,000 package names discovered through two pinned sampling catalogs and latest runtime dependencies. npm’s Downloads API provides the counts for a single seven-day window. Alphabetical order breaks ties. The selection records the discovery revision hashes and the download window. The [coverage report](../metrics/coverage/npm-full.json) records the estimates at 10,000, 25,000, 50,000 and 100,000 names and the measured registry coverage for the selected cohort.

The weekly scan follows `dependencies` and `optionalDependencies` transitively from latest versions. It includes a package outside the selection once npm reports at least 100,000 downloads for the pinned week. The report records the parent that discovered each dependency. Publisher deprecation flags come from the npm registry. A latest-version notice produces a rule for the observed flagged versions. Older adjacent majors form one range when their flagged releases share a notice. A lone flagged patch produces no major range. Named replacements must pass `successor-valid`.

Both draft importers share a cache and a 15,000-request cap. The npm replication feed identifies changed packages. A rolling twelfth of the remaining entries is checked each week. The checkpoint stores response URLs, upstream SHA-256 digests, modification timestamps and the fields needed for ranking or lifecycle claims. Keep the same cache directory to resume a scan or retry a rate-limited ranking. Start a ranking refresh with a fresh directory to pin a new download week.

```sh
npm run build --silent
node dist/tools/importers/selection/npm-top.js --cache scratch/ebb-npm-selection
node dist/tools/importers/npm-versions.js --mode both --cache scratch/ebb-npm-metadata --out scratch/ebb-npm-drafts
node dist/tools/coverage/npm-full.js \
  --latest scratch/ebb-npm-drafts/npm-deprecated/source.json \
  --versions scratch/ebb-npm-drafts/npm-deprecated-versions/source.json
```

The monthly selection job can propose a new ranking and recalculated coverage. The Tuesday lifecycle workflow uses the same ranked scan, then applies the existing promotion budgets, quarantine, claim gates and package checks. Each importer publishes a disposition report for its drafts. Candidates within budget carry compact official flag snapshots and matching cases so CI can replay the evidence. Set `EBB_NPM_RANKED=false` to suspend ranked npm acquisition.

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

## Vendor lifecycle feeds

The [manual rule audit](../metrics/vendor-feeds/manual.json) records the baseline, target, transferred rule IDs, and the source and reason for each retained manual rule. A transfer requires the same PURL, version range, event and deadline plus a passing evidence replay. The importer keeps the existing ID and preserves migration, usage and replacement guidance when the vendor publishes an amendment.

The Tuesday workflow captures distro feeds and the RHEL, SLES and Amazon RDS pages. The vendor page importer and the claim gate use the same release rows and deterministic locators. A release must have a unique, precise date to produce a draft. The existing budget, evidence, and canary checks apply to vendor candidates before promotion. `tests/packed-trail.test.ts` exercises the adopted rules in the packaged release check.

### AI model notices

The four `models-*` importers run on demand through the importer kit. Run
`node dist/tools/importers/run.js models-anthropic-api --record responses.json --out draft.json`
to capture and draft from the live source. Use `--replay responses.json` to reproduce the draft offline.
Rule claims and successor identities replay against the immutable provider snapshot. The vendor drift
scan compares live model rows with the registry and reports added, removed and changed notices for review.
Earlier recommendations that the same provider now lists as retired or deprecated remain in the
notice metadata. Active recommendations are exposed in the replacement fields. Date, state, scope
and successor amendments go through rule review together. Increment
`calendarSequence` when an existing date moves or is removed.

The initial Bedrock import uses the regional legacy schedule. For newer releases, consult AWS model
cards for a confirmed date. An EOL floor, a pricing transition, or an upstream model provider's direct
API shutdown does not set a Bedrock deadline.
