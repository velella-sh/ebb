---
layout: doc
title: Renovate feed
permalink: /renovate/
---

# Renovate feed

Expose Ebb lifecycle and deprecation data to [Renovate](https://docs.renovatebot.com/) through a static custom datasource and shareable preset.

## Quickstart

Add the Ebb shareable preset to your `renovate.json`:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": [
    "config:recommended",
    "github>velella-sh/ebb//renovate/eol"
  ]
}
```

That two-line addition configures Renovate's custom datasource against Ebb's static API feeds and maps major language runtimes and base container images to their Ebb lifecycle lines.

## What you will see

Renovate reads the Ebb feed for each dependency selected by the preset. The feed carries a deprecation flag for each named release line. In the locked lookup fixture, Renovate finds the `.nvmrc` value `18.x`, reads it as deprecated, and proposes `27.x` from the 2026-12-05 feed. The lookup proposes a change without opening a pull request.

The feed lists release lines rather than every package or image tag. The Docker fixture `FROM python:3.8` illustrates a gap. `check()` finds an open-ended end-of-life rule for that version, while the feed has no `3.8` row with a deprecation flag. Keep the existing datasource when you need exact package versions, published image tags, or digests.

The [configuration example](https://github.com/velella-sh/ebb/blob/main/renovate/upstream/custom-datasource-example.md) gives the same Node lookup without the shareable preset. CI extracts its JSON, validates it with Renovate's strict validator, and compares its result with the preset's fixture byte for byte.

## How Ebb compares with `endoflife-date` datasource

Renovate includes a built-in `endoflife-date` datasource that queries `endoflife.date`:

* **Configuration**: `endoflife-date` is configured as a native datasource using `registryUrls: ["https://endoflife.date/api/"]`.
* **Cycle mapping**: It parses `cycle` strings and matches them against `version: latest ?? cycle`. It evaluates `eol <= now` using client-side date comparison in its Zod schema.
* **Coverage differences**: `endoflife-date` covers popular products but lacks Ebb's package URL (pURL) standard alignment, confidence scoring, evidence citations, and package ecosystem rules.
* **Ebb's approach**: Ebb exposes clean static JSON feeds at `/renovate/<type>/<name>.json` with precomputed `isDeprecated` booleans evaluated against the build date, eliminating client-side clock drift and providing deterministic, offline-verifiable data.

## Component feeds and coverage

Ebb generates Renovate feeds for all components that define distinct **release lines** ({{numbers.renovate}} components across generic runtimes, Docker images, and package managers).

### Included components

A component receives a feed at `/ebb/api/v1/renovate/<type>/<name>.json` when Ebb rules define half-open release line bounds (`vers:semver/>=20.0.0|<21.0.0` for `20.x`, `vers:pypi/>=3.11|<3.12` for `3.11`, or `*` for universal deprecation):

* **Generic runtimes**: `generic/nodejs`, `generic/python`, `generic/golang`, `generic/ruby`, `generic/dotnet`, `generic/deno`, `generic/bun`, `generic/erlang`, `generic/elixir`, `generic/dart`.
* **Container images**: `docker/library/node`, `docker/library/python`, `docker/library/postgres`, `docker/library/redis`, `docker/library/ruby`, `docker/library/alpine`.
* **Databases & services**: `generic/postgresql`, `generic/mysql`, `generic/redis`, `generic/mongodb`, `generic/kubernetes`.
* **Ecosystem libraries**: Deprecated packages across `npm`, `pypi`, `nuget`, `cargo`, and `golang`.

### Omitted components

Components that have rules in Ebb but do **not** define discrete release lines are omitted:

* **Open-ended version bounds**: Rules that only assert open floor or ceiling bounds (for example, Android target SDK `vers:semver/<35.0.0` or Azure VM images) without bounded release lines.
* **Single individual version rules**: Rules that flag isolated patch versions or security advisories rather than release lines.

No synthetic versions are invented beyond what the authoritative rules and release line bounds specify.

## Static API feed format

Each feed served at `https://velella.sh/ebb/api/v1/renovate/<type>/<name>.json` adheres to Renovate's custom datasource JSON format:

```json
{
  "releases": [
    {
      "version": "18.x",
      "isDeprecated": true
    },
    {
      "version": "20.x",
      "isDeprecated": true
    },
    {
      "version": "22.x",
      "isDeprecated": false
    }
  ],
  "homepage": "https://nodejs.org",
  "sourceUrl": "https://github.com/nodejs/node"
}
```

## Feed stability

- **Address.** `https://velella.sh/ebb/api/v1/renovate/<type>/<name>.json`. Scoped or namespaced components include the namespace in that path.
- **Schema.** Use `format: "json"` under `customDatasources` in `https://docs.renovatebot.com/renovate-schema.json`. The feed uses Renovate's custom datasource JSON response format and has no separate Ebb `$id`.
- **Build and cache.** GitHub Pages serves generated static JSON. The verified response advertised `Cache-Control: max-age=600` and an `ETag` on 2026-12-05. Flags use the build's UTC date and the evidence selected for each release line. The feed can mark elapsed support or removal as deprecated. When a broad EOL rule and a narrower extended support rule both match, the narrower line can still be active.
- **Size.** In the 2026-12-05 verification build, the largest feed was [Spring Boot](https://velella.sh/ebb/api/v1/renovate/maven/org.springframework.boot/spring-boot.json) at 1,350 uncompressed bytes.
- **Changes.** Ebb announces changes to the feed contract in the [change log](https://github.com/velella-sh/ebb/blob/main/CHANGELOG.md). The `/api/v1` path identifies the contract; rule updates and date changes can change feed contents.

Renovate's [enrichment proposal](https://github.com/renovatebot/renovate/issues/40048) is a separate upstream effort. The Ebb example uses the released custom datasource mechanism.

## Verification

The [Renovate E2E workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/renovate-e2e.yml) uses the committed Renovate runner lockfile on pull requests. It serves the feeds from the checkout on loopback and compares the recorded lookups for `.nvmrc`, `.python-version`, Docker and a workflow Node runtime.

The weekly compatibility job resolves the current Renovate release from npm, verifies its archive against the published SHA-512 integrity value, and replays the standalone example against the same Node fixture. If a scheduled replay fails, the workflow reports the tested version and the failure output in one Ebb issue.
