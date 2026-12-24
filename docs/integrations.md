---
title: Ebb integration status
description: Published integrations, checked compatibility and the status of upstream proposals.
layout: doc
permalink: /integrations/
---

## Published integrations

Ebb publishes a Renovate preset and custom datasource. The Node.js datasource returned ten release lines on 28 November 2026. This row counts as a published Ebb integration. [Preset and setup](https://velella.sh/ebb/renovate/) · [Live Node.js feed](https://velella.sh/ebb/api/v1/renovate/generic/nodejs.json)

## Compatibility evidence

Ebb documents the CycloneDX properties it writes and the import of an enriched CycloneDX 1.6 SBOM into Dependency-Track 4.13.6. These checks cover the documented artifact and importer version. [SBOM enrichment and import evidence](https://velella.sh/ebb/sbom/#verified-dependency-track-import)

## Upstream proposals

Release-day status and reaction counts were checked on 4 December 2026 UTC against the Ebb tasks and linked public upstream sources. A dash marks a field awaiting a sent Ebb proposal. The proposal reaction count starts with the published upstream request.

| Target | Ebb task | Status | Date sent | Proposal reactions | Public upstream context |
| --- | --- | --- | --- | --- | --- |
| SchemaStore | [Declaration schema catalog submission](https://github.com/velella-sh/ebb/issues/965) | [Merged, catalog URL needs an update](https://github.com/SchemaStore/schemastore/pull/6798) | 2026-12-03 | 0 | [Catalog source](https://github.com/SchemaStore/schemastore/blob/master/src/api/json/catalog.json) |
| purl-spec | [Share the identifier audit](https://github.com/velella-sh/ebb/issues/935) | [Evidence posted](https://github.com/package-url/purl-spec/issues/698#issuecomment-7371357591) | 2026-12-03 | 0 | [GitHub Actions PURL proposal](https://github.com/package-url/purl-spec/issues/698) |
| CycloneDX and Ecma TC54 | [Share the lifecycle mapping](https://github.com/velella-sh/ebb/issues/966) | On hold for owner review of the text (19 December 2026) | — | — | [Property taxonomy](https://github.com/CycloneDX/cyclonedx-property-taxonomy) · [Ecma TC54](https://ecma-international.org/technical-committees/tc54/) |
| OpenEoX | [Share the experimental mapping](https://github.com/velella-sh/ebb/issues/948) | [Feedback posted](https://github.com/oasis-tcs/openeox/issues/232) | 2026-12-24 | 0 | [OASIS OpenEoX committee](https://www.oasis-open.org/tc-openeox/) |
| Dependency-Track | [Offer CLE and conformance examples](https://github.com/velella-sh/ebb/issues/953) | [Offer posted](https://github.com/DependencyTrack/dependency-track/issues/3108#issuecomment-8045265060) | 2026-12-24 | 0 | [Component lifecycle issue](https://github.com/DependencyTrack/dependency-track/issues/3108) |
| Renovate | [Offer maintainer declarations](https://github.com/velella-sh/ebb/issues/981) | Not sent | — | — | [Package enrichment proposal](https://github.com/renovatebot/renovate/issues/40048) |

On 19 December 2026 the owner kept OpenEoX, Dependency-Track and Renovate outreach open without authorizing publication. No proposal was sent to those projects or to CycloneDX and Ecma TC54.

On 24 December 2026 the owner authorized the Dependency-Track offer, and it was [posted](https://github.com/DependencyTrack/dependency-track/issues/3108#issuecomment-8045265060) with the [CLE example](https://github.com/velella-sh/ebb/tree/main/examples/cle). No answer had arrived at the time of posting.

On 24 December 2026 UTC the owner authorized the OpenEoX feedback, and it was [posted](https://github.com/oasis-tcs/openeox/issues/232) with the [mapping](spec/mapping.md) and the [experimental output](openeox.md), after the CSD01 public review had closed on 13 August 2026. No answer had arrived at the time of posting.

SchemaStore merged the catalog entry on 3 December 2026. Its source still points to the versioned schema URL, which returned HTTP 404 after the Lifecycle Format moved to unversioned addresses. [SchemaStore catalog submission](https://github.com/SchemaStore/schemastore/pull/6798) · [Current declaration schema](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json) · [Address change](https://github.com/velella-sh/ebb/pull/1206)

The linked purl-spec, Dependency-Track, and Renovate issues were open with four, 32, and 15 reactions respectively at the check date. Those counts belong to the existing upstream topics. When a maintainer sends an Ebb proposal, record its public URL, sent date, current state, and reaction count in this table. Add a shipped integration under Published integrations once its artifact is available.

## Evidence for the purl-spec discussion

The [registry snapshot](https://github.com/velella-sh/ebb/tree/25507d104e311a702e2328de5c688100400fa62a/registry) has 50 rules covering 36 GitHub Action repository identities that could use a `githubactions` type if its final definition covers those artifacts. Four additional rules describe workflow commands such as `set-output` and use generic PURLs. Ebb stores the action identity separately from the affected VERS range. For example, the `actions/checkout` rule stores `pkg:github/actions/checkout` and `vers:semver/<5.0.0` separately.

The 2026-12-03 snapshot audit found 84 generic identities across 279 rules with no confirmed artifact type.

| Scope | Identities | Rules |
| --- | ---: | ---: |
| Project features, APIs and platform settings | 50 | 58 |
| Upstream products without a confirmed package or repository match | 20 | 184 |
| Base distributions or build-file features | 8 | 22 |
| Hosted runner image selectors | 3 | 5 |
| Repositories of Helm charts | 2 | 2 |
| Go distribution | 1 | 8 |

Reproduce the two counts from the pinned snapshot after running `npm run build`.

```sh
ref=25507d104e311a702e2328de5c688100400fa62a
git show "${ref}:registry/github-actions.json" |
  jq '[.rules[] | select(.purl | startswith("pkg:github/"))] |
      {rules: length, identities: (map(.purl) | unique | length)}'
node dist/tools/purl/purl-audit.js --ref "$ref" --json |
  jq '.rows | map(select(.class == "no-confirmed-type")) | group_by(.reason) |
      map({reason: .[0].reason, identities: length, rules: (map(.rules) | add)})'
```
