---
title: "Registry crawl"
description: "Sources, terms, request limits and cadence of the crawl of the 100,000 most used packages."
layout: doc
permalink: /registry-crawl/
---

The registry crawl reads publication dates, abandonment markers and the dependencies of each release line for 100,000 popular packages. It is maintainer tooling: scans never run it and never read its output. It records registry facts only and drafts no rules.
[How much of npm sits on old lines](ecosystem-report.md) is computed from one crawl.

A release line is one major version, or one minor version below 1.0. Its entry names the newest stable release of the line, or the newest prerelease when the line has no stable one. A missing date stays `null`.

## Release line states

`node dist/tools/importers/line-states.js <registry> <state-directory>` turns a finished crawl into `<registry>.lines.jsonl.gz`: one row per line with its [state](spec/line-states.md), date and registry link. The weekly workflow runs it after the crawl. Pass the rows you need to `check` as `lineStates`.

## Sources and terms

Terms were read on 2026-12-27. Each request sends `ebb-importer (+https://github.com/velella-sh/ebb)` as its `User-Agent`, which gives a contact route without a personal address. The crawl sends only the names in the public cohort, never names from a user's project.

| Registry  | Packages | Metadata source                        | Ranking source                                        | Request limit used               |
| --------- | -------- | -------------------------------------- | ----------------------------------------------------- | -------------------------------- |
| npm       | 61,000   | `registry.npmjs.org` and `_changes`    | `download-counts` 2.20260901.0 (MIT)                  | 5 per second                     |
| PyPI      | 15,000   | JSON API and Simple API                | `top-pypi-packages` 2026.12 on Zenodo (CC BY 4.0)     | 10 per second                    |
| RubyGems  | 8,000    | weekly PostgreSQL dump                 | `gem_downloads` table of the dump                     | one dump per week                |
| crates.io | 7,000    | daily database dump                    | `crate_downloads` table of the dump                   | one dump per week                |
| Packagist | 5,000    | `repo.packagist.org/p2`                | `explore/popular.json`                                | 10 per second, at most 8 at once |
| NuGet     | 4,000    | V3 registration and catalog            | V3 search `totalDownloads`                            | 10 per second                    |

- **npm.** The [Open-Source Terms](https://docs.npmjs.com/policies/open-source-terms) allow replicating public registry data through the public APIs, forbid other automated access to the website and call five million requests in a month unreasonable. A first run makes about 61,000 requests. The terms forbid passing on npm's security data, so the crawl keeps none. The `download-counts` package is published under MIT.
- **PyPI.** The [Terms of Service](https://policies.python.org/pypi.org/Terms-of-Service/) allow API use and suspend abusive or excessively frequent clients. The [API documentation](https://docs.pypi.org/api/) reports no edge rate limit and asks for an identifying `User-Agent`. The `top-pypi-packages` repository has no licence file, so the crawl uses only its [release archived on Zenodo](https://zenodo.org/records/24709135), which is licensed CC BY 4.0.
- **RubyGems.** The [Terms of Service](https://rubygems.org/policies/terms-of-service) let users download and reproduce gem content, and the [acceptable use policy](https://rubygems.org/policies/acceptable-use) forbids automated bulk activity that burdens the servers. The project [publishes weekly dumps](https://rubygems.org/pages/data) with user data removed. It states no separate licence for them. Ebb keeps version numbers, dates, yank flags and dependency requirements, and reads one dump a week instead of calling the API.
- **crates.io.** The [data access policy](https://crates.io/data-access) asks for the database dump ahead of the API, and limits the API to one request a second. The crawl reads one dump a week.
- **Packagist.** The [API documentation](https://packagist.org/apidoc) asks for contact details in the `User-Agent`, at most 10 parallel requests (20 for static files) and schedules away from the full hour. No reuse licence is stated; the crawl keeps facts from the public Composer metadata.
- **NuGet.** The [terms of use](https://www.nuget.org/policies/Terms) forbid scraping and require Microsoft's publicly supported interfaces, throttling responses included. The crawl uses only the documented [V3 API](https://learn.microsoft.com/en-us/nuget/api/overview), which has [no rate limit for V3 search](https://learn.microsoft.com/en-us/nuget/api/rate-limits).

Excluded sources: the unlicensed `top-pypi-packages` repository files, `ecosyste.ms`, paid APIs, and Maven Central, which waits for a source with compatible terms.

## Cohort

`metrics/coverage/top-packages.json.gz` holds the ranked names and the URL and SHA-256 of every input. Packagist and NuGet reuse the committed selections under `tools/importers/selection/`. To rebuild it (about 4 GB of downloads):

```bash
npm ci && npm run build
node dist/tools/top-packages/build.js <download-directory>
```

crates.io keeps only its newest dump, so a later rebuild can rank crates differently. The committed file is the record of this version.

## Running and resuming

```bash
node dist/tools/importers/registry-crawl.js npm <state-directory> --max-minutes 300
```

The state directory holds one record per package as it arrives, so a stopped run continues where it ended. A package that fails, including a `429` that outlasts three attempts, is read again by the next run. A `Retry-After` of up to ten minutes is waited out, which npm asks for between two reads of a very large package. A `429` asking for longer, or over 100 failed packages, stops the run. A finished run writes `<registry>.jsonl.gz` in cohort order.

The [weekly workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/registry-crawl.yml) keeps the state in the Actions cache and uploads each output as an artifact. After the first run it fetches only what changed: the npm change feed, PyPI project serials, the NuGet catalog, `If-Modified-Since` for Packagist, and a dump only when a new one exists. The first full run and the first refresh are measured in `metrics/importers/registry-crawl.json`. A second job of the same run resolves the npm crawl for the [dependency X-ray](xray.md), with the last five years.

The first crawl with historical dependency metadata refreshes cached npm packages and rebuilds
the crates.io records from the dump. PyPI records preserve requirements from earlier crawls
and continue collecting metadata for selected releases. See the [dated dependency graph](spec/dependency-graph.md#historical-releases).
