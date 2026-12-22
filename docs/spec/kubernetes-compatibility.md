---
title: Kubernetes compatibility
description: Additive offline contract for evaluating directional Kubernetes version skew across explicit components.
layout: doc
permalink: /spec/kubernetes-compatibility/
---

The Kubernetes compatibility profile evaluates version skew between `kube-apiserver`, `kubelet`, `kube-proxy` and `kubectl` (plus the other documented control-plane components) as directional constraints. It extends the [compatibility table format](https://velella.sh/ebb/formats/compat.v1/) without changing `ebb.compat.v1` tables or existing `supports()` and `requirementsOf()` positional calls. An `ebb.kubernetes-compatibility.v1` result validates against the [JSON Schema](https://velella.sh/ebb/schemas/kubernetes-compatibility.v1.schema.json).

## Units and fields

Dates are UTC calendar days in `YYYY-MM-DD` form. Versions and ranges use `vers:semver/...` with explicit `x.y.z` Kubernetes versions. Component identities are canonical, versionless Package URLs: `pkg:generic/kube-apiserver`, `pkg:generic/kubelet`, `pkg:generic/kube-proxy`, `pkg:generic/kubectl`, `pkg:generic/kube-controller-manager`, `pkg:generic/kube-scheduler` and `pkg:generic/cloud-controller-manager`.

A query carries one or more explicit `apiServers` versions and one or more `components` (`purl` and `version`), plus the optional compatibility filters `evidence` (`all`, `documented` or `declared`), `scope`, `asOf` and `observedAt`. The result records the normalized query, a `status`, a human-readable `reason`, accepted and rejected row identities, the API server skew summary, per-component allowed-version intersections across all supplied API servers, and one candidate entry per applicable policy row with its source and per-constraint `matched`, `mismatched` or `missing` decision.

## Directional skew and matching semantics

Each compatibility row is scoped to one Kubernetes minor release. Its `subject` is the base component at that minor, its `subjectVers` selects the base minor, and each `requires` entry names a dependent component with a permitted minimum and maximum minor range. The offset direction is explicit: for example, `kubelet` may be three minor versions older than `kube-apiserver` but never newer, while `kubectl` may be one minor older or newer. Base and dependent components are never reversed; a newer `kubelet` with an older API server is rejected even though the opposite direction is permitted.

The importer reads the official [Kubernetes version skew policy](https://kubernetes.io/releases/version-skew-policy/) and emits rows only for the release lines the page lists as supported. Unlisted releases are `unknown` rather than inheriting the latest policy. The legacy `< 1.25` two-minor branch is kept in the parser but skipped for the fixed cohort; it is never extrapolated to unlisted releases. Each row records its directional offsets in `note` and its official URL, access date and stable ID.

Every supplied API server must match an applicable policy row. Allowed versions for each dependent component are intersected across every explicitly supplied API server: two API servers at `1.38` and `1.37` together permit `kubelet` at `1.37`, `1.36` or `1.35` (not `1.38`, because that would be newer than the `1.37` server) and `kubectl` at `1.38` or `1.37` only. API servers themselves must stay within one minor version of each other (`apiServerSkew`). `kubelet` and `kube-proxy` also check the documented three-minor window against each other when both are supplied.

## Unknowns and historical observations

`supported` means every supplied component matches the directional constraints for every supplied API server and the API server span is within the documented limit. `not-supported` means at least one applicable constraint or the API server span is violated. `unknown` means no policy row covers a supplied API server or component (including unlisted releases), the requested evidence kind was filtered out, or a supplied version is a prerelease with no stable documented policy. `unresolved` means equally authoritative policy rows disagree. Lifecycle rules, compatibility rows and historical observations remain separate inputs; secondary discovery sources never become promoted evidence and queries stay offline.

## Example output

<!-- example: output kubernetes-compatibility.v1.schema.json -->
```json
{
  "schemaVersion": "ebb.kubernetes-compatibility.v1",
  "query": {
    "apiServers": [
      "1.38.0"
    ],
    "components": [
      {
        "purl": "pkg:generic/kubelet",
        "version": "1.35.0"
      },
      {
        "purl": "pkg:generic/kube-proxy",
        "version": "1.35.0"
      },
      {
        "purl": "pkg:generic/kubectl",
        "version": "1.39.0"
      }
    ],
    "evidence": "all",
    "scope": "runtime",
    "asOf": null,
    "observedAt": null
  },
  "status": "supported",
  "reason": "every supplied component satisfies the directional version skew policy for all supplied API servers",
  "acceptedRowIds": [
    "api-1.38"
  ],
  "rejectedRowIds": [],
  "apiServerSkew": {
    "newest": "1.38.0",
    "oldest": "1.38.0",
    "span": 0,
    "status": "matched"
  },
  "intersections": [
    {
      "purl": "pkg:generic/kubelet",
      "version": "1.35.0",
      "vers": "vers:semver/>=1.35.0|<1.39.0",
      "status": "matched",
      "apiServers": [
        {
          "apiServer": "1.38.0",
          "vers": "vers:semver/>=1.35.0|<1.39.0",
          "status": "matched"
        }
      ]
    },
    {
      "purl": "pkg:generic/kube-proxy",
      "version": "1.35.0",
      "vers": "vers:semver/>=1.35.0|<1.39.0",
      "status": "matched",
      "apiServers": [
        {
          "apiServer": "1.38.0",
          "vers": "vers:semver/>=1.35.0|<1.39.0",
          "status": "matched"
        }
      ]
    },
    {
      "purl": "pkg:generic/kubectl",
      "version": "1.39.0",
      "vers": "vers:semver/>=1.37.0|<1.40.0",
      "status": "matched",
      "apiServers": [
        {
          "apiServer": "1.38.0",
          "vers": "vers:semver/>=1.37.0|<1.40.0",
          "status": "matched"
        }
      ]
    }
  ],
  "candidates": [
    {
      "rowId": "api-1.38",
      "subject": "pkg:generic/kube-apiserver",
      "subjectVers": "vers:semver/>=1.38.0|<1.39.0",
      "kind": "documented",
      "source": {
        "url": "https://kubernetes.io/releases/version-skew-policy/",
        "title": "Kubernetes version skew policy",
        "accessedAt": "2026-12-22"
      },
      "status": "supported",
      "constraints": [
        {
          "purl": "pkg:generic/kubelet",
          "version": "1.35.0",
          "vers": "vers:semver/>=1.35.0|<1.39.0",
          "status": "matched"
        },
        {
          "purl": "pkg:generic/kube-proxy",
          "version": "1.35.0",
          "vers": "vers:semver/>=1.35.0|<1.39.0",
          "status": "matched"
        },
        {
          "purl": "pkg:generic/kubectl",
          "version": "1.39.0",
          "vers": "vers:semver/>=1.37.0|<1.40.0",
          "status": "matched"
        }
      ]
    }
  ]
}
```

## Release verification

The `kubernetes-compatibility-6` acceptance key checks a clean packed candidate with `supports()` and `requirementsOf()` against the matching bundled data: the last permitted kubelet skew, one minor beyond it, kubectl on both sides of its window, two API servers during a rolling upgrade, an unlisted release and a missing component. The same key runs during release verification against the published package and its matching signed data snapshot. A release record stores the CI run URL, commit, version, artifact digests and result; the published run is the final verification of the release output.
