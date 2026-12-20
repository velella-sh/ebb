---
title: "Runtime release-line coverage"
description: "Which runtimes, official GitHub Actions, and npm package releases Ebb tracks, and the sources each list uses."
layout: doc
permalink: /coverage/
---

Ebb aims to know every release line for the runtimes below: ended lines and scheduled end dates, taken only from each project's own support schedule.

See [Server software and database coverage](server-software-coverage.md) for the separately measured server and database cohorts.

## What "complete" means

A runtime is **complete** when both are true:

1. **Every release line first released since 2018** has a registry rule that covers its end (end-of-life, end-of-support, or an equivalent catch-all that matches that line).
2. **Every still-supported line with an official end date** has a `scheduled-end-of-life` (or scheduled end-of-support) rule for that date.

Dates keep the precision the official source publishes. Month-only announcements stay month-precision in summaries, in `x-*.endOfLifeMonth` on the rule, and as `datePrecision: "month"` on `check()` / `upcoming()` results (with `date` / `deadline` kept as the last day of that month for day arithmetic). The checker compares scheduled milestones to the official date at that precision and requires one scheduled rule to cover the release line’s full `lineVers` range and match that deadline. Ebb does not invent a day-of-month from a month-only source, and it does not copy dates from third-party aggregators.

Runtimes with **no published support schedule** are listed only to document that limit. They are not treated as incomplete for lacking dated rules.

## Scope

| Runtime | Official schedule | In scope |
| --- | --- | --- |
| Node.js | [Node.js Release Working Group schedule](https://github.com/nodejs/Release/blob/main/schedule.json) | Yes |
| Python | [Status of Python versions](https://devguide.python.org/versions/) ([machine-readable cycle](https://peps.python.org/api/release-cycle.json)) | Yes |
| Go | [Go release history and support policy](https://go.dev/doc/devel/release) | Yes |
| Java | [Eclipse Temurin support](https://adoptium.net/support/) (OpenJDK / Temurin availability; vendor named per rule) | Yes |
| Ruby | [Ruby maintenance branches](https://www.ruby-lang.org/en/downloads/branches/) | Yes |
| PHP | [PHP supported versions](https://www.php.net/supported-versions.php) ([unsupported branches](https://www.php.net/eol.php)) | Yes |
| .NET | [.NET and .NET Core support policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core) | Yes |
| Rust | [Rust Book — maintenance time](https://doc.rust-lang.org/book/appendix-07-nightly-rust.html#maintenance-time) ([security policy](https://www.rust-lang.org/policies/security)) | Yes |
| Deno | [Deno stability and releases (LTS)](https://docs.deno.com/runtime/fundamentals/stability_and_releases/) | Yes (dated LTS lines only) |
| Bun | No official dated support schedule | Limits only — no dated rules required |

## Coverage status

The table below is filled at documentation build time by `tools/coverage/runtimes.ts` from the reviewed expected release lines under `tools/coverage/expected/` and the current registry. It is not edited by hand.

<!-- runtime-coverage:begin -->

| Runtime | Status | Missing lines | Missing scheduled |
| --- | --- | --- | --- |
| alpine | complete | — | — |
| amazon-linux | complete | — | — |
| bun | limit | — | — |
| centos | complete | — | — |
| debian | complete | — | — |
| deno | complete | — | — |
| dotnet | complete | — | — |
| go | complete | — | — |
| helm | complete | — | — |
| linux-cip | complete | — | — |
| odoo-enterprise | complete | — | — |
| linux | complete | — | — |
| java | complete | — | — |
| mariadb | complete | — | — |
| mongodb | complete | — | — |
| mysql | complete | — | — |
| mysql (official image) | complete | — | — |
| nodejs | complete | — | — |
| php | complete | — | — |
| postgresql | complete | — | — |
| postgresql (official image) | complete | — | — |
| python | complete | — | — |
| redis | complete | — | — |
| redis (official image) | complete | — | — |
| rhel | complete | — | — |
| ruby | complete | — | — |
| rust | complete | — | — |
| sles | complete | — | — |
| ubuntu | complete | — | — |

<!-- runtime-coverage:end -->

## Limits

- **Bun:** No official dated support or LTS schedule is published. Existing historical Bun entries in `registry/deno.json` are not expanded; new dated Bun rules are not added until Bun publishes a schedule.
- **Deno:** Coverage tracks the official LTS maintenance table on the Deno stability page. Undated stable-channel minors without an LTS row are not given invented end dates.
- **Ruby 3.4 / 4.0 / 4.1:** The maintenance branches page lists EOL as TBD; those lines stay policy-only until a date is published.
- **Java LTS (Temurin):** Java 11, 17, 21, and 25 are recorded as supported without a fixed EOL. Temurin’s “At least …” availability floors are not treated as end dates, so no scheduled rule is invented from them.

## Checker

```bash
npm run build --silent
node dist/tools/coverage/runtimes.js
```

The checker reads only local expected JSON and `registry/`. It does not fetch the network. Exit code `0` means complete, `1` means at least one in-scope runtime still has a gap (the docs table is still written with `--write-docs`), and `2` means a checker or write error.

## Grouped release rules

The December 5, 2026 baseline counted six grouped rules with individual dates and 47 without. The December 6 review of archived vendor calendars added 354 line dates across 33 grouped rules, counting each rule's recorded dates separately. That review's registry snapshot had 43 grouped rules with dates and 14 without.

The registry shipped in Ebb 0.2.2 audits at 43 grouped rules with line dates and 110 without. Run `node dist/tools/rules/release-lines-audit.js` after building to list the grouped rules and coverage gaps for the current checkout. Official GitHub Actions have their own coverage inventory.

The database and operating-system inventories record dates from project sources. If a database and its official image already have rules based on the same upstream engine policy, the report checks the two identities separately. Debian counts the end of Debian LTS for the grouped Debian rules. SUSE counts the end of General Support. RHEL counts the end of maintenance support. The Amazon Linux AMI date uses the end of its separate maintenance phase. When separate rules record standard support and final end of life, the checker compares each rule with its matching milestone. CentOS Linux and CentOS Stream have separate lifecycles. Traefik uses the end of security support when a separate security phase exists and the end of active support otherwise. Month-only dates retain month precision in the inventories.

`ebb versions` lists a dated line from a grouped rule when its range covers the whole line. `check()` uses the archived PostgreSQL date `2024-11-21` for `pkg:docker/library/postgres` version `12.5` and the upstream Kubernetes date `2024-07-16` for `pkg:generic/kubernetes` version `1.27.3`. Historical EKS and GKE rules use each provider's extended support dates. The archived AKS calendar defines month-only end-of-life entries as the last day of the month. That yields the end of LTS for AKS 1.27 and 1.28. Earlier AKS lines remain undated. Azure App Service uses the platform retirement dates for Python 3.8 and 3.9 and Java 7. App Service follows the .NET community support dates for the documented .NET Core 3.0, .NET Core 3.1, and .NET 5 stacks.

Ubuntu dates use the Release Team's archive and the standard-support notices for the dated LTS lines. Couchbase dates follow its published rule that end of life begins the day after the last month of support. CouchDB 3.3 left the two-series security support window when CouchDB 3.5 was published. Drupal and phpMyAdmin use the dates in the release and security-support records. Rust and Dart dates start with releases covered by the documented stable-only support policies.

A rule can cover versions beyond the vendor's dated inventory. For example, the upstream Kubernetes end-of-life table starts at release line 1.2, and the Node.js schedule omits early lines such as 0.6. `check()` leaves those line dates empty.

## Infrastructure lifecycle coverage

The [infrastructure API](https://velella.sh/ebb/api/v1/infrastructure.json) lists the lifecycle rules for these products. Pass the PURL for the release or support scope you are checking to `check(purl, version)`. A product without a rule has no recorded lifecycle verdict.

| Product | PURL and recorded coverage | Primary evidence |
| --- | --- | --- |
| Helm | `pkg:generic/helm`. Regular bug fixes and security updates ended for Helm 2 in August and November 2020, respectively. Regular bug fixes ended for Helm 3 in September 2026. Helm schedules its security support to end on 2027-02-10. | [Helm 2 timeline](https://docs.helm.sh/blog/helm-v2-deprecation-timeline/), [Helm 2 announcement](https://helm.sh/blog/helm-2-becomes-unsupported/), [Helm 3 timeline](https://docs.helm.sh/blog/helm-v3-end-of-life/), [version skew policy](https://helm.sh/docs/v3/topics/version_skew/) |
| Odoo | `pkg:generic/odoo` follows the public source repository's undated security policy for 15.0 and older. `pkg:generic/odoo-enterprise` records the end of standard support for 15.0 (October 2024), 16.0 (September 2025), 17.0 (September 2026), and the older-version group. Paid extended support has its own terms. | [Public security policy](https://github.com/odoo/odoo/security/policy), [standard and extended support](https://www.odoo.com/documentation/18.0/administration/supported_versions.html) |
| Linux kernel | Use `pkg:generic/linux` for kernel.org LTS lines 5.10, 5.15, 6.1, 6.6, 6.12, and 6.18. Use `pkg:generic/linux-cip` for CIP SLTS lines 4.4, 4.19, 5.10, 6.1, and 6.12, including the corresponding real-time builds where listed by CIP. Both projects publish projected end months. Distribution kernels have vendor-specific schedules. | [kernel.org projected EOL](https://www.kernel.org/releases.html), [CIP projected end of line](https://wiki.linuxfoundation.org/civilinfrastructureplatform/start#kernel_maintainership), [CIP schedule data](https://gitlab.com/cip-project/cip-lifecycle/-/raw/master/cip-kernel.yml) |
| OpenSSH | The reviewed upstream pages give dates for release and individual fixes. They give no dated support-end schedule for OpenSSH or Portable OpenSSH. | [Release notes](https://www.openssh.org/releasenotes.html), [security](https://www.openssh.org/security.html), [portable releases](https://www.openssh.org/portable.html) |
| curl | The public project documents how it handles old versions and dates each release. Its public schedule gives no support-end dates. Commercial Rock-solid curl has a separate schedule. | [Old versions](https://curl.se/docs/bugs.html#bugs-in-old-versions), [release table](https://curl.se/docs/releases.html), [Rock-solid curl terms](https://rock-solid.curl.dev/details.html) |
| MinIO | `pkg:generic/minio` records the Community Edition moving into maintenance mode on 2025-12-03. MinIO said it might consider critical security fixes case by case. The distinct `pkg:generic/minio-community-binary` records the end of updates for legacy precompiled binaries. MinIO gives no date for that cutoff. | [Maintenance announcement](https://github.com/minio/minio/commit/27742d469462e1561c776f88ca7a1f26816d69e2), [legacy binary policy](https://github.com/minio/minio/blob/master/README.md#legacy-binary-releases) |

The [coverage inventories](#openssh-and-curl-upstream-support) have the full OpenSSH and curl source review. The runtime coverage checker also validates the reviewed Helm, Linux LTS, Linux CIP, and Odoo Enterprise release lines listed in the table above.

## Linux distribution coverage

The first host batch covers the end of Alpine 3.21 main repository support and Debian 12 full support. Debian 12's limited Long Term Support has its own 2028 cutoff. The [OS distribution inventory](#os-distributions) lists checked boundaries, support tiers, and remaining gaps for Alpine, Debian, Amazon Linux, Ubuntu, and RHEL.

## Official base-image coverage

The [official base-image inventory](#official-base-images) links the 19 tracked Docker library entries to their release-level lineage and support evidence. For an image with known lineage, pass the base distribution PURL and release returned by `baseImageOf` to `check`. Alpine 3.22–3.24 have scheduled end dates for regular main repository support.

## PyPI package coverage

The first PyPI batch covers the end of support for urllib3 1.26 and the end of mainstream support for Django 6.0. The [PyPI coverage inventory](#pypi-packages) records the source evidence, tested versions, and remaining gaps.


## Framework coverage

The [framework inventory](#frameworks) records runtime compatibility and framework support phases for five framework packages. The first batch adds Laravel 12's bug-fix cutoff and the scheduled security endpoints for Laravel 12 and 13.

## Official Actions

Ebb records which major versions of official GitHub Actions run on a Node.js runtime GitHub has removed from Actions runners.

An action is **complete** when every published major whose `action.yml` sets `runs.using` to `node12`, `node16`, or `node20` is matched by a registry end rule (`end-of-support`, `end-of-life`, or `removed`) for that action. The rule's VERS range must contain version `N.0.0`. A catch-all such as `vers:semver/<5.0.0` covers major 4. When the inventory lists `releases` because `runs.using` changes inside a major, the checker also requires an end rule for each retired release version, such as `6.0.0` and `6.1.0` under `actions/setup-go` while `6.2.0` stays on Node.js 24.

Node.js 20 was removed from GitHub-hosted Actions runners on 2026-09-23 ([changelog](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/)). Node.js 12 was removed on 2023-08-14 and Node.js 16 on 2024-11-12. This list was reviewed on 2026-11-15, after all three dates, so those majors are `end-of-support` or `removed`. They are not `scheduled-end-of-life`.

A **coverage limit** explains why an action has no Node.js rule: it is composite, Docker, a starter template, or it has no retired JavaScript major. The limit does not hide a retired runtime the inventory lists, and an in-scope action missing from the inventory is incomplete. Majors that set `runs.using` to `node24`, `composite`, or `docker` do not need a retired-runtime rule.

Third-party actions already in the registry (`docker/*`, `softprops/action-gh-release`, `hashicorp/setup-terraform`, `astral-sh/setup-uv`) stay there. They are not part of this completeness list.

Rules keep a string `replacement`, and cases keep matching that string. Structured replacement objects wait on [#418](https://github.com/velella-sh/ebb/issues/418). This page does not close #544 or #381.

### Scope

Reviewed on 2026-11-15 from the non-archived repositories in the [`actions` organization](https://github.com/orgs/actions/repositories) that have a root `action.yml` or `action.yaml` (39 repositories), plus the JavaScript subpaths of [`github/codeql-action`](https://github.com/github/codeql-action): `init`, `autobuild`, `analyze`, and `upload-sarif`. The root CodeQL action is composite and is not a separate scope entry. Callers pin the subpath, and the PURL identity drops it, so the rules use `pkg:github/github/codeql-action`. The majors, release boundaries, and `runs.using` values are the reviewed inventory at `tools/coverage/expected/github-actions-inventory.json`. The scope list is `tools/coverage/expected/github-actions.json`. A maintainer tool, `tools/coverage/refresh-actions-inventory.ts`, refreshes that inventory from GitHub. It does not write rules. The weekly importers workflow opens an inventory-only pull request when the snapshot changes.

### Coverage status

The table below is filled by `tools/coverage/actions.ts`. It is not edited by hand.

<!-- actions-coverage:begin -->

| Action | Status | Missing majors |
| --- | --- | --- |
| actions/add-to-project | complete | — |
| actions/ai-inference | complete | — |
| actions/attest | complete | — |
| actions/attest-build-provenance | limit | — |
| actions/attest-sbom | limit | — |
| actions/cache | complete | — |
| actions/checkout | complete | — |
| actions/component-detection-dependency-submission-action | limit | — |
| actions/configure-pages | complete | — |
| actions/container-action | limit | — |
| actions/container-prebuilt-action | limit | — |
| actions/container-toolkit-action | limit | — |
| actions/create-github-app-token | complete | — |
| actions/delete-package-versions | complete | — |
| actions/dependency-review-action | complete | — |
| actions/deploy-pages | complete | — |
| actions/download-artifact | complete | — |
| actions/first-interaction | complete | — |
| actions/github-script | complete | — |
| actions/go-dependency-submission | complete | — |
| actions/gradle-build-tools-actions | limit | — |
| actions/hello-world-docker-action | limit | — |
| actions/hello-world-javascript-action | limit | — |
| actions/javascript-action | limit | — |
| actions/jekyll-build-pages | limit | — |
| actions/labeler | complete | — |
| actions/maven-dependency-submission-action | limit | — |
| actions/publish-action | complete | — |
| actions/publish-immutable-action | complete | — |
| actions/setup-dotnet | complete | — |
| actions/setup-go | complete | — |
| actions/setup-java | complete | — |
| actions/setup-node | complete | — |
| actions/setup-python | complete | — |
| actions/stale | complete | — |
| actions/typescript-action | limit | — |
| actions/upload-artifact | complete | — |
| actions/upload-code-coverage | limit | — |
| actions/upload-pages-artifact | limit | — |
| github/codeql-action/init | complete | — |
| github/codeql-action/autobuild | complete | — |
| github/codeql-action/analyze | complete | — |
| github/codeql-action/upload-sarif | complete | — |

<!-- actions-coverage:end -->

### Limits

- **Templates:** `typescript-action`, `container-action`, `container-toolkit-action`, and `container-prebuilt-action` are starter repositories with no integer major at 1 or above. `hello-world-docker-action` publishes majors that set `runs.using` to `docker`. `hello-world-javascript-action` and `javascript-action` publish v1 with `runs.using` set to node12, covered by their node12 end rules.
- **Composite, no Node runtime:** `upload-pages-artifact`, `attest-build-provenance`, `attest-sbom`, and `upload-code-coverage`. `gradle-build-tools-actions` has no version tags. Its root `action.yml` is a composite stub that tells callers to use `gradle/actions/setup-gradle` or `gradle/actions/dependency-submission`.
- **CodeQL subpaths:** `init`, `autobuild`, `analyze`, and `upload-sarif` use node12 on v1, node16 on v2, node20 on v3, and node24 on v4. One set of end rules on `pkg:github/github/codeql-action` covers all four.
- **Pages on GitHub.com:** From 2025-01-30, custom Pages workflows must use `actions/upload-pages-artifact@v3` and `actions/deploy-pages@v4` ([changelog](https://github.blog/changelog/2024-12-05-deprecation-notice-github-pages-actions-to-require-artifacts-actions-v4-on-github-com/)). That requirement does not affect GitHub Enterprise Server. `configure-pages` and `deploy-pages` keep their Node.js runtime rules.
- **Docker:** `jekyll-build-pages` sets `runs.using` to `docker`.
- **No major tags:** `publish-action` (v0.1.0–v0.4.0) and `publish-immutable-action` (v0–v0.0.4) publish only 0.x tags. `maven-dependency-submission-action` and `component-detection-dependency-submission-action` had no git tags on 2026-11-15.
- **delete-package-versions:** v1–v2 use node12, v3–v4 use node16, and v5 uses node20. The default branch still uses node20, so the replacement does not name a major.
- **go-dependency-submission:** v1 uses node16 and v2 uses node20. The default branch uses node24 and has no major tag, so the replacement does not name v2.
- **Artifact and cache:** `github-actions.upload-artifact.v1-v2` and `github-actions.download-artifact.v1-v2` cover versions below 3.0.0, removed on 2024-06-30. `github-actions.upload-artifact.retired` and `github-actions.download-artifact.retired` cover v3 (`>=3.0.0|<4.0.0`), removed on 2025-01-30, with brownouts on 2025-01-09, 2025-01-16, and 2025-01-23. That service removal does not affect GitHub Enterprise Server ([v1 and v2](https://github.blog/changelog/2024-02-13-deprecation-notice-v1-and-v2-of-the-artifact-actions/), [v3](https://github.blog/changelog/2024-04-16-deprecation-notice-v3-of-the-artifact-actions/)). Later node20 majors are separate end-of-support rules: upload `>=4.0.0|<6.0.0` and download `>=4.0.0|<7.0.0`, so upload 6.0.0 is clean. `github-actions.cache.service-v1-v2` covers cache below 3.0.0, retired on 2025-03-01, with brownouts on 2025-02-04, 2025-02-11, and 2025-02-18, and does not affect GitHub Enterprise Server. `github-actions.cache.node20` is the runtime band `>=3.0.0|<5.0.0` only.

### Checker

```bash
npm run build --silent
node dist/tools/coverage/actions.js
```

The checker reads only the scope file, the inventory, and `registry/github-actions.json`. It does not fetch the network. Exit code `0` means complete, `1` means at least one in-scope action still has a gap (the docs table is still written with `--write-docs`), and `2` means a checker or write error. The weekly importers workflow refreshes the inventory snapshot (network, in that workflow only), including actions that have a coverage limit. The inventory job is the only step that opens a coverage-gap issue. When the refreshed file differs from the default branch, that job copies only that file onto a branch cut from the default branch, checks that the pull request diff is exactly that file, and then pushes. It does not edit `registry/`.

## npm packages

This first review for [#1007](https://github.com/velella-sh/ebb/issues/1007) covers high-download candidates among older dependencies, Babel proposal plugins, and TypeScript declarations. It includes the 26 shortlisted packages with at least seven million downloads from 2026-11-20 through 2026-11-26, ranked by the [npm downloads endpoint](https://github.com/npm/registry/blob/main/docs/download-counts.md). On 2026-11-28, Ebb checked the [npm registry's per-version deprecation flags](https://github.com/npm/registry/blob/main/docs/responses/package-metadata.md) at the sources below. Download counts determine review order. Each lifecycle claim uses the flag and notice for the affected versions.

Seven rules cover six packages in this batch. Each rule has released matching and nonmatching versions in `cases/npm.json`. The notices for these releases give no deprecation day, so the rules leave the deadline unset.

| Package and registry evidence | Canonical PURL | Downloads | Coverage result |
| --- | --- | ---: | --- |
| [glob](https://registry.npmjs.org/glob) | `pkg:npm/glob` | 528,585,876 | Deferred. Reconcile the distinct notices and releases without a flag before forming ranges. |
| [uuid](https://registry.npmjs.org/uuid) | `pkg:npm/uuid` | 382,637,497 | Added through 10.0.0. The notice says 10 and earlier are unsupported. 11.0.0 and its prerelease have no flag. |
| [rimraf](https://registry.npmjs.org/rimraf) | `pkg:npm/rimraf` | 204,726,104 | Deferred. Separate the maintenance notice for older majors from release-specific replacement notices. |
| [jsdom](https://registry.npmjs.org/jsdom) | `pkg:npm/jsdom` | 158,130,827 | No version carries a deprecation flag in the inspected metadata. |
| [node-domexception](https://registry.npmjs.org/node-domexception) | `pkg:npm/node-domexception` | 108,138,872 | Deferred. All 4 published versions are flagged, so the shortlist review found no released comparison version. |
| [whatwg-encoding](https://registry.npmjs.org/whatwg-encoding) | `pkg:npm/whatwg-encoding` | 95,501,545 | Deferred. All 10 published versions are flagged, so the shortlist review found no released comparison version. |
| [@types/qs](https://registry.npmjs.org/@types%2Fqs) | `pkg:npm/%40types/qs` | 83,151,432 | No version carries a deprecation flag in the inspected metadata. |
| [@types/jest](https://registry.npmjs.org/@types%2Fjest) | `pkg:npm/%40types/jest` | 54,873,118 | Added 26.0.5, the release with the mock typing regression. 26.0.6 has no flag. |
| [@babel/plugin-proposal-private-property-in-object](https://registry.npmjs.org/@babel%2Fplugin-proposal-private-property-in-object) | `pkg:npm/%40babel/plugin-proposal-private-property-in-object` | 49,748,446 | Deferred. The unflagged 7.21.0-placeholder-for-preset-env.2 needs an explicit exception when defining the range. |
| [@types/uuid](https://registry.npmjs.org/@types%2Fuuid) | `pkg:npm/%40types/uuid` | 45,552,525 | Added 3.3.27 and 3.3.28 for the uuid.js declarations, and 11.0.0 for the uuid declaration stub. 3.4.0 and 10.0.0 have no flag. |
| [asn1js](https://registry.npmjs.org/asn1js) | `pkg:npm/asn1js` | 38,944,887 | No version carries a deprecation flag in the inspected metadata. |
| [@types/fs-extra](https://registry.npmjs.org/@types%2Ffs-extra) | `pkg:npm/%40types/fs-extra` | 26,319,301 | No version carries a deprecation flag in the inspected metadata. |
| [@types/minimatch](https://registry.npmjs.org/@types%2Fminimatch) | `pkg:npm/%40types/minimatch` | 22,776,568 | Added the 6.0.0 stub. 5.1.2 has no flag. |
| [querystring](https://registry.npmjs.org/querystring) | `pkg:npm/querystring` | 17,334,305 | Already covered by an npm registry rule. |
| [@babel/plugin-proposal-class-properties](https://registry.npmjs.org/@babel%2Fplugin-proposal-class-properties) | `pkg:npm/%40babel/plugin-proposal-class-properties` | 16,299,944 | Deferred. All 65 published versions are flagged, so the shortlist review found no released comparison version. |
| [har-validator](https://registry.npmjs.org/har-validator) | `pkg:npm/har-validator` | 13,416,570 | Already covered by an npm registry rule. |
| [source-map-resolve](https://registry.npmjs.org/source-map-resolve) | `pkg:npm/source-map-resolve` | 12,703,649 | Deferred. All 14 published versions are flagged, so the shortlist review found no released comparison version. |
| [@babel/plugin-proposal-object-rest-spread](https://registry.npmjs.org/@babel%2Fplugin-proposal-object-rest-spread) | `pkg:npm/%40babel/plugin-proposal-object-rest-spread` | 12,614,919 | Deferred. All 86 published versions are flagged, so the shortlist review found no released comparison version. |
| [@babel/plugin-proposal-optional-chaining](https://registry.npmjs.org/@babel%2Fplugin-proposal-optional-chaining) | `pkg:npm/%40babel/plugin-proposal-optional-chaining` | 11,319,813 | Deferred. All 70 published versions are flagged, so the shortlist review found no released comparison version. |
| [@babel/plugin-proposal-nullish-coalescing-operator](https://registry.npmjs.org/@babel%2Fplugin-proposal-nullish-coalescing-operator) | `pkg:npm/%40babel/plugin-proposal-nullish-coalescing-operator` | 10,896,262 | Deferred. All 59 published versions are flagged, so the shortlist review found no released comparison version. |
| [resolve-url](https://registry.npmjs.org/resolve-url) | `pkg:npm/resolve-url` | 10,281,458 | Already covered by an npm registry rule. |
| [urix](https://registry.npmjs.org/urix) | `pkg:npm/urix` | 10,199,842 | Deferred. All 1 published versions are flagged, so the shortlist review found no released comparison version. |
| [@npmcli/move-file](https://registry.npmjs.org/@npmcli%2Fmove-file) | `pkg:npm/%40npmcli/move-file` | 9,179,182 | Already covered by an npm registry rule. |
| [@babel/plugin-proposal-numeric-separator](https://registry.npmjs.org/@babel%2Fplugin-proposal-numeric-separator) | `pkg:npm/%40babel/plugin-proposal-numeric-separator` | 8,616,169 | Deferred. All 56 published versions are flagged, so the shortlist review found no released comparison version. |
| [@types/dompurify](https://registry.npmjs.org/@types%2Fdompurify) | `pkg:npm/%40types/dompurify` | 8,346,208 | Added the 3.2.0 stub. 3.0.5 has no flag. |
| [@types/bcryptjs](https://registry.npmjs.org/@types%2Fbcryptjs) | `pkg:npm/%40types/bcryptjs` | 7,943,601 | Added the 3.0.0 stub. 2.4.6 has no flag. |

A candidate check installs the built npm tarball and validates representative matches through `check()` and the generated static API. The [0.2.4 release verification](https://github.com/velella-sh/ebb/issues/1023) tracks the same checks against the published package and deployed API.


## Coverage inventories

The [generated coverage report](coverage-report.md) carries the current tables, signed snapshot totals and recorded gaps. The [dated inventory evidence at 2156bf4](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md) keeps the original per-product source notes, investigated dates, first-batch identifiers and before/after counts for reproducibility.

Compare exact PURLs across all registries in an identified checkout and a pinned signed bundle. Count rules for each PURL, including a zero when no rule covers the product. Record evidence access day, release identifiers and checksums, and describe each known gap before proposing new ranges. Treat the archived counts as dated observations. Match and nonmatch examples come from published versions where available, with synthetic comparator boundaries labeled separately. Compare the installed tarball with signed site API examples.

### Top 20 gaps

The 2026-12-05 UTC ranking used main at [3a48ff6](https://github.com/velella-sh/ebb/tree/3a48ff6b98fe7cf4e7cabfd64c49afc856347cf6) and the [December 4 coverage artifact](https://github.com/velella-sh/ebb/actions/runs/47286959499). The 754 published gap keys include 583 absent from the checkout report, comprising 545 text successor entries, 37 release-line entries and one stale-rule entry. This compares report keys. It leaves questions about vendor evidence and any change in report classification to the relevant review batch. The checkout reports 230 total gaps and the scoped ranking yields 50 rows. A replay using the registry and issue inputs at [5456c11](https://github.com/velella-sh/ebb/tree/5456c115d9e41528e5b8490ea1fc4ef54eaa9f66) reproduced the counts and all 20 rows in the same order.

The [ranking tool](https://github.com/velella-sh/ebb/blob/main/tools/coverage/rank.ts) scores the documented UTC day, distinct linked open requests, and a cited evidence URL. Existing stale reviews are immediately due. Month-only or absent boundaries contribute no date urgency. Ties use the known distance to the boundary and then the stable gap key. The [machine-readable inventory](https://github.com/velella-sh/ebb/blob/main/tools/coverage/inventory-gaps.json) transcribes the unresolved portions of the [dated source notes](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md). Where a covered phase can be checked, the tool requires the full affected range and the same event and day.

The queue records candidate work, the vendor phase and the published date precision. Adding a rule requires official evidence, explicit confidence and a review record. Verified archives can preserve the evidence. The previously stale Rust toolchain rule was reviewed on 2026-11-28.

| Rank | Gap | Registry | Batch | Score | Evidence |
| ---: | --- | --- | --- | ---: | --- |
| 1 | `mariadb-community-10.6` | `database.json` | `gaps-to-rules-4` | 367 | [Source](https://mariadb.org/about/#maintenance-policy) |
| 2 | `rust.crate.ansi-term.unmaintained` | `rust.json` | `gaps-to-rules-7` | 367 | [Source](https://rustsec.org/advisories/RUSTSEC-2021-0139.html) |
| 3 | `rust.crate.atty.unmaintained` | `rust.json` | `gaps-to-rules-7` | 367 | [Source](https://rustsec.org/advisories/RUSTSEC-2024-0375.html) |
| 4 | `rust.crate.failure.unmaintained` | `rust.json` | `gaps-to-rules-7` | 367 | [Source](https://rustsec.org/advisories/RUSTSEC-2020-0036.html) |
| 5 | `rust.crate.tempdir.unmaintained` | `rust.json` | `gaps-to-rules-7` | 367 | [Source](https://rustsec.org/advisories/RUSTSEC-2018-0017.html) |
| 6 | `azure-postgresql-14-standard` | `database.json` | `gaps-to-rules-4` | 310 | [Source](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/concepts-version-policy#support-policy) |
| 7 | `cloud-sql-postgresql-14-extended-start` | `database.json` | `gaps-to-rules-4` | 309 | [Source](https://docs.cloud.google.com/sql/docs/postgres/db-versions) |
| 8 | `mariadb-community-10.11` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://mariadb.org/about/#maintenance-policy) |
| 9 | `aurora-15-standard` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html) |
| 10 | `mariadb-community-11.8` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://mariadb.org/about/#maintenance-policy) |
| 11 | `mariadb-community-11.4` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://mariadb.org/about/#maintenance-policy) |
| 12 | `mariadb-community-12.3` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://mariadb.org/about/#maintenance-policy) |
| 13 | `cloud-sql-postgresql-14-deprecation` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://docs.cloud.google.com/sql/docs/postgres/db-versions) |
| 14 | `aurora-15-extended` | `database.json` | `gaps-to-rules-4` | 2 | [Source](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html) |
| 15 | `azure-postgresql-14-extended` | `database.json` | `gaps-to-rules-4` | 1 | [Source](https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/extended-support) |
| 16 | `ef6-6.0` | `dotnet.json` | `gaps-to-rules-5` | 1 | [Source](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/support) |
| 17 | `ef6-6.1` | `dotnet.json` | `gaps-to-rules-5` | 1 | [Source](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/support) |
| 18 | `ef6-6.2` | `dotnet.json` | `gaps-to-rules-5` | 1 | [Source](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/support) |
| 19 | `ef6-6.3` | `dotnet.json` | `gaps-to-rules-5` | 1 | [Source](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/support) |
| 20 | `ef6-6.4` | `dotnet.json` | `gaps-to-rules-5` | 1 | [Source](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/support) |

The December 5 re-review confirmed the four Rust deprecations. Each RustSec source is linked to its matching immutable advisory revision. The recorded re-review names the Codex agent and retains the prior human reviewer’s entry. The case fixtures check a published version of each affected crate and a separate replacement crate. [failure](https://github.com/rust-lang-deprecated/failure/pull/347) · [tempdir](https://github.com/rust-lang-deprecated/tempdir/pull/46) · [ansi_term](https://github.com/ogham/rust-ansi-term/issues/72) · [atty](https://github.com/softprops/atty/commit/5bfdbe9e48c6ca6a4909e8d5b04f5e843a257e93)

| Reviewed rule batch | Reviewed vendor evidence | Archived document |
| --- | --- | --- |
| Aurora PostgreSQL 15 | Major-line standard support ends 2028-02-29. AWS names 15.10 for the paid phase ending 2031-02-28 and leaves other eligible minors open. | [December 3 capture](https://web.archive.org/web/20261203204847/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html) |
| Azure Flexible Server PostgreSQL 14 | Standard support ends 2027-01-31. The current Extended Support table names 2027-02-01 as the start and 2029-11-11 as the end. The July capture confirms the Extended Support end and carries older standard and transition dates. | [Standard](https://web.archive.org/web/20261205032239/https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/concepts-version-policy) · [Extended](https://web.archive.org/web/20260731141722/https://learn.microsoft.com/en-us/azure/postgresql/configure-maintain/extended-support) |
| Cloud SQL PostgreSQL 14 | Extended Support starts 2027-02-01. The deprecation column gives 2030-02-01. | [December 3, 2025 capture](https://web.archive.org/web/20251203083258/https://cloud.google.com/sql/docs/postgres/db-versions) |
| MariaDB Server Community | The Community column gives dates for 10.6, 10.11, 11.4 and 11.8. For 11.8 the date applies to binary maintenance, with critical and security source fixes extending two more years. The 12.3 row stays in review because the table gives 2029-06-12 while a [Foundation article](https://mariadb.org/still-on-mariadb-10-6-why-your-next-upgrade-is-a-security-decision/) gives 2029-05-29 for Community binaries. | [November 20 capture](https://web.archive.org/web/20261120001940/https://mariadb.org/about/) |
| Entity Framework 6 | Microsoft identifies 6.0–6.4 as unsupported. The policy gives no cutoff day for those lines. | [Official policy revision](https://raw.githubusercontent.com/dotnet/EntityFramework.Docs/d4254f3cea750cb49bb3d26e76abc8fb731675e2/entity-framework/efcore-and-ef6/support.md) |

On 2026-12-06 `claude-agent` reread the live vendor pages for the Aurora, Azure, Cloud SQL and MariaDB rows and the EF6 policy, and the dates matched. The 15 rules from the former drafts are now in `registry/database.json` (10) and `registry/dotnet.json` (5), each with matching and non-matching cases. The EF6 rules carry `noDeadline` with `vendor-gives-no-date`, because Microsoft names no cutoff day. MariaDB 12.3 stays without a rule until the Foundation and the maintenance table agree on one day. The clean tarball test checks the four previously reviewed Rust entries, checks all 15 new rules through the installed client, and confirms that the held MariaDB 12.3 case has no match.

The current checked-in importer drafts yield zero unreviewed additions after the registry and acknowledgment comparison. The importer batch can use the same filter when it receives new drafts. MySQL 8.4 remains in the ranked queue. Oracle describes separate Premier and Extended support, and the Community identity still needs its own confirmed day. Rows outside the defined database, .NET, importer and stale-review batches stay in the ranked output. [MySQL release model](https://dev.mysql.com/doc/refman/8.4/en/mysql-releases.html)

The archived coverage artifact holds the baseline `coverage-report.json` with SHA-256 `f6fa6c8ce2953693f7c8fc7f4cf1a94d9755ea0481cd322db310416ed1412a58`. The product-request and open importer-issue snapshots were both empty on the reference run. From the pinned registry checkout with this ranker available, run:

```sh
node dist/tools/coverage/rank.js --as-of 2026-12-05 \
  --checkout 3a48ff6b98fe7cf4e7cabfd64c49afc856347cf6 \
  --baseline scratch/coverage-report.json --out scratch/coverage-rank.json \
  --top scratch/top-gaps.json
```

### Databases

Keep the PostgreSQL community engine separate from provider and edition PURLs. Match the vendor's stated phase and precision. Compare major-line and minor-version schedules separately, and identify extended-support eligibility before recording a paid phase. See the [database inventory and first batch](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#databases).

### OS distributions

Use host PURLs and the container registry's version scheme for distribution release lines. Keep OS support separate from Docker image tags and preserve the vendor's support tier and scope. See the [OS distribution inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#os-distributions).

### Frameworks

Cross-check runtime compatibility and framework support phases independently. Use the reviewed compatibility table, a package's exact identity, and documented upstream release scope. See the [framework inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#frameworks) and [runtime support](runtime-support.md).

### Official base images

Pin the Docker Official Images library snapshot. Use exact tags and resolve the distribution and release through its lineage. Treat unresolved, conflicting and unsupported variants as coverage gaps. Apply the result's OS rule independently of the application's own support policy. See the [base-image inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#official-base-images) and [image variants](image-variants.md).

### PyPI packages

Identify packages with exact PyPI PURLs. Keep usage signals separate from the maintainer's support statements and preserve whether the source gives a day, announces a phase, or leaves the date unknown. See the [PyPI evidence and first batch](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#pypi-packages).

### Maven packages

Use exact coordinates, keeping the generic JDK outside the counts. Use MvnRepository's rank and indexed dependents for prioritization and maintainer statements for lifecycle evidence. Treat Maven group changes and exceptional-fix policy separately. See the [Maven inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#maven-packages).

### NuGet packages

Compare exact NuGet package identities and exclude the generic .NET runtime. Gallery totals span versions and help prioritize evidence checks. Keep EF Core and EF6 separate, and verify each package and support phase against maintainer policy. See the [NuGet inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#nuget-packages).

### npm inventory method

Rank the same sampled packages using the pinned UTC npm downloads window and sort by download count descending, then name ascending. Count per-version registry flags, including prereleases, separately from dated lifecycle events. Read each notice and verify its version scope before writing a rule. The [original npm inventory](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#npm-packages) records the exact API requests, sample and dates.

### OpenSSH and curl upstream support

Keep fixed security incidents, distribution backports, and commercial offers separate from public upstream support schedules. The [OpenSSH and curl source review](https://github.com/velella-sh/ebb/blob/2156bf4/docs/coverage-inventories.md#openssh-and-curl-upstream-support) records why the checked documents did not establish lifecycle dates for public upstream release lines.

## Distribution packages

Ebb identifies distribution packages by purl type and a distribution namespace. A rule lists the exact package versions a release published, because a distribution package version does not say which release it belongs to. A version with no recorded evidence has no rule, and `check()` leaves it uncovered.

| Distribution | Purl identity | Version scheme | First release covered | Release dates from | Package versions from |
| --- | --- | --- | --- | --- | --- |
| Debian | `pkg:deb/debian/<source>` | `vers:deb` | 11 | [`distro-info-data` `debian.csv`](https://salsa.debian.org/debian/distro-info-data/-/raw/main/debian.csv) | [sources.debian.org](https://sources.debian.org/doc/api/) |
| Ubuntu | `pkg:deb/ubuntu/<source>` | `vers:deb` | 22.04 LTS | [`distro-info-data` `ubuntu.csv`](https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv) | [Launchpad](https://api.launchpad.net/devel.html) published sources |
| Alpine | `pkg:apk/alpine/<package>` | `vers:apk` | 3.21 | [`releases.json`](https://alpinelinux.org/releases.json) | APKBUILD files of each release branch in [aports](https://github.com/alpinelinux/aports) |
| Red Hat Enterprise Linux | `pkg:rpm/redhat/<package>` | `vers:rpm` | 8 | [Red Hat product life cycles](https://access.redhat.com/product-life-cycles/api/v1/products) | [Red Hat Security Data](https://access.redhat.com/hydra/rest/securitydata/) |

The qualifiers `distro`, `arch` and `epoch` do not change which rule matches. The namespace separates distributions, so `pkg:deb/debian/tar` and `pkg:deb/ubuntu/tar` have different rules and dates.

Packages are chosen by Debian popularity-contest rank: a binary package ranks only when its name is also a source package. The importer takes at most ten packages per distribution, in rank order, that have recorded versions. The ranked candidates are in [`tools/importers/selection/distro-top.json`](https://github.com/velella-sh/ebb/blob/main/tools/importers/selection/distro-top.json), with the hashes of the popcon files they come from.

| Distribution | Published package rules |
| --- | ---: |
| Debian | 30 |
| Ubuntu | 30 |
| Alpine Linux | 36 |
| Red Hat Enterprise Linux | 23 |

The Ubuntu rules cover ten source packages across Ubuntu 22.04, 24.04, and 26.04 LTS. They pair exact Launchpad source versions with the server end-of-life dates from `distro-info-data`.

The Alpine rules cover ten packages across Alpine 3.21–3.25, using the exact builds in archived APKBUILD files and the release feed's dates for each repository. `debconf`, `adduser`, `base-passwd`, and `hostname` had no usable package records and remain uncovered.

The Debian rules cover ten source packages across Debian 11, 12, and 13. Each rule matches exact versions listed for that release by Debian Sources and uses the `distro-info-data` LTS cutoff, excluding commercial ELTS.

The Red Hat rules cover ten packages across RHEL 8, 9, and 10 where Red Hat Security Data records the exact build. They use the end of Maintenance Support, excluding the optional Extended Life Cycle Support add-on.
