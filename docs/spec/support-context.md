---
title: Support context
description: Additive offline contract for reporting deployment-specific support coverage.
layout: doc
permalink: /spec/support-context/
---

The support-context profile reports upstream, distribution, managed-service and commercial coverage independently for one component build. An `ebb.support-context.v1` document validates against the [JSON Schema](https://velella.sh/ebb/api/v1/schemas/support-context.v1.schema.json) and is attached to a `CheckResult` when a caller supplies a deployment context through `CheckOptions.context` or PURL qualifiers. Existing calls without a context keep their prior result payload.

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Versions and ranges use the component ecosystem's VERS scheme and comparator. Package identities are canonical, versionless Package URLs.

The contract reports upstream, distribution, managed-service and commercial coverage independently with source-linked evidence and conditions, without reading the network or treating a paid plan as customer entitlement or an installed fix.

A query carries `purl`, `version`, `asOf` (or `null`) and the normalized `context`. Supported context fields are `distribution`, `release`, `stream`, `provider`, `plan`, `build`, `repository`, `architecture` and `entitlement`. Values are trimmed and lowercased; `entitlement` is `active`, `inactive` or `unknown`, and defaults to `unknown`. Context fields may also be supplied as support-context PURL qualifiers. Explicit context fields and PURL qualifiers are merged, and contradictory values are rejected with an `invalid-purl` error. A blank qualifier, or an `entitlement` qualifier with any other value, is ignored; the same value in explicit context is rejected.

Every layer entry always contains `layer`, `status`, `conditions`, `sources` and `claims`. Status is one of `supported`, `unsupported`, `end-of-life`, `not-covered` or `unknown`. `claims` lists the matching claim and fix identifiers. A matching downstream fix adds a `fixes` entry with its exact `build`, `advisory` (`id` and URL), conditions and sources.

The result also records `snapshot` identity: `source`, `version` and `contentDigest`. Cache keys use the normalized query, normalized context and snapshot identity so consecutive queries with different contexts or data snapshots cannot reuse another answer.

## Layers and matching semantics

A claim names one layer, canonical PURL, VERS range, status, optional scope, optional inclusive `effectiveFrom`/`effectiveTo` bounds, an optional `withdrawnOn` day, conditions and sources. A claim with `withdrawnOn` applies only when the query carries an `asOf` before that day. Claim and fix sources record `title`, `url` and `accessedAt`, and may add `archiveUrl`, `archivedAt` and `pointer` to bind an immutable archived copy and row. Claims only apply when identity, version range, scope and effective date all match the query. Scope fields are constraints: a claim scoped to a repository, architecture, stream, provider, plan or exact build applies only when the normalized context supplies matching values. Upstream and distribution assertions remain visible together even when they disagree.

Managed-service and commercial claims require an active entitlement. When a scoped paid claim matches and `entitlement` is `active`, its status applies. When `entitlement` is `inactive`, the layer reports `not-covered`; when it is omitted or `unknown`, the layer reports `unknown` and never activates paid support. Availability of a paid plan alone does not establish entitlement. A paid plan does not establish that a fix is installed.

## Build-scoped downstream fixes

A downstream fix names a package build and an advisory in addition to its PURL, version range and scope. It applies only when the requested context's `build` matches the fix build exactly and all scope fields match. A fix is never inherited from an upstream version line or another downstream build. Upstream end of life does not remove the separate downstream fix record for the exact installed build.

## Unknowns and isolation

`unknown` means no matching claim exists for the layer, scope, version and query date, or paid coverage was not activated because entitlement is unknown. `unsupported`, `end-of-life` and `not-covered` carry conditions and evidence explaining the outcome. Context normalization, contradiction rejection and cache isolation are offline operations; query code never performs network access.

## Example output

<!-- example: output support-context.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.support-context.v1",
  "query": {
    "purl": "pkg:deb/ubuntu/openssl",
    "version": "3.0.2-0ubuntu1.18",
    "asOf": "2026-12-22",
    "context": {
      "distribution": "ubuntu",
      "release": "22.04",
      "stream": "server",
      "provider": "ubuntu-pro",
      "plan": "esm-infra",
      "build": "3.0.2-0ubuntu1.18",
      "repository": "ubuntu-security",
      "architecture": "amd64",
      "entitlement": "unknown"
    }
  },
  "snapshot": {
    "source": "bundled",
    "version": "0.2.10",
    "contentDigest": null
  },
  "layers": [
    {
      "layer": "upstream",
      "status": "end-of-life",
      "conditions": [
        "OpenSSL 3.0 LTS upstream support ended on 2026-09-07; later builds on this line are past upstream end of life."
      ],
      "sources": [
        {
          "title": "OpenSSL release strategy",
          "url": "https://openssl-library.org/policies/releasestrat.html",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "OpenSSL README",
          "url": "https://raw.githubusercontent.com/openssl/openssl/master/README.md",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": [
        "distro.ubuntu.openssl.upstream-3.0.end-of-life"
      ]
    },
    {
      "layer": "distribution",
      "status": "supported",
      "conditions": [
        "Ubuntu 22.04 standard security support for the openssl package lasts through 2027-06-01."
      ],
      "sources": [
        {
          "title": "Ubuntu release cycle",
          "url": "https://ubuntu.com/about/release-cycle",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu release dates and support windows (distro-info-data)",
          "url": "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu Security Notice USN-6986-1",
          "url": "https://ubuntu.com/security/notices/USN-6986-1",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": [
        "distro.ubuntu.openssl.jammy-standard-support",
        "distro.ubuntu.openssl.jammy-usn-6986-1"
      ],
      "fixes": [
        {
          "id": "distro.ubuntu.openssl.jammy-usn-6986-1",
          "layer": "distribution",
          "build": "3.0.2-0ubuntu1.18",
          "advisory": {
            "id": "USN-6986-1",
            "url": "https://ubuntu.com/security/notices/USN-6986-1"
          },
          "conditions": [
            "The installed package build matches 3.0.2-0ubuntu1.18, the USN-6986-1 fixed build."
          ],
          "sources": [
            {
              "title": "Ubuntu Security Notice USN-6986-1",
              "url": "https://ubuntu.com/security/notices/USN-6986-1",
              "accessedAt": "2026-12-22"
            }
          ]
        }
      ]
    },
    {
      "layer": "managed-service",
      "status": "unknown",
      "conditions": [
        "Ubuntu Pro ESM covers this installed openssl build through 2032-04-21 when the subscription is active.",
        "Entitlement is unknown; paid support coverage was not activated."
      ],
      "sources": [
        {
          "title": "Ubuntu Pro Extended Security Maintenance",
          "url": "https://ubuntu.com/security/esm",
          "accessedAt": "2026-12-22"
        },
        {
          "title": "Ubuntu release dates and support windows (distro-info-data)",
          "url": "https://salsa.debian.org/debian/distro-info-data/-/raw/main/ubuntu.csv",
          "accessedAt": "2026-12-22"
        }
      ],
      "claims": [
        "distro.ubuntu.openssl.jammy-esm-infra"
      ]
    },
    {
      "layer": "commercial",
      "status": "unknown",
      "conditions": [],
      "sources": [],
      "claims": []
    }
  ]
}
```

## Release verification

The `support-context-7` acceptance key checks the clean packed candidate with `check(purl, version, {context})` against matching bundled data, including an expired upstream line, a downstream build fix, omitted entitlement and an installed build without the fix. The `debian-support-depth-6` acceptance key checks suite-scoped Debian package support exceptions against the clean packed candidate and the published release with matching signed bundled data. Both keys run during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
