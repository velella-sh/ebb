---
title: "Helm chart lifecycle rules"
description: "How Ebb identifies Helm charts, which publisher signals become rules, and how a chart that is only old stays out of the registry."
layout: doc
permalink: /helm-charts/
---

Ebb returns source-backed deprecation and end-of-life results for popular Helm charts. The chart rules live in their own registry, `registry/helm-charts.json`, and ship in the npm package like every other registry. This page is the contract the registry, the importer and the release checks share.

## Chart identity

A chart is identified by its publisher repository and chart name, and a version is the chart `version` from the publisher's `index.yaml`. It is not the application version (`appVersion`).

| Subject | Package URL | Example |
| --- | --- | --- |
| Chart | `pkg:generic/helm-chart/<repository>/<chart>` | `pkg:generic/helm-chart/grafana/loki-stack` |
| Chart repository | `pkg:generic/helm-repository/<name>` | `pkg:generic/helm-repository/stable` |

`<repository>` is the reviewed publisher name from the importer allowlist, not a URL. The identities stay distinct from host projects such as `pkg:generic/helm`, which is the Helm client.

```text
ebb check pkg:generic/helm-chart/grafana/loki-stack@2.10.3   # exits 1: deprecated
```

## Affected range

Chart versions are strict semantic versions, so a rule uses `vers:semver/…`.

- **Chart-wide.** When the newest published entry carries `deprecated: true`, Helm's [deprecation policy](https://helm.sh/docs/v3/topics/charts/#deprecating-charts) deprecates the whole chart. The rule uses `vers:semver/*`.
- **Older versions only.** When only older entries carry the flag, the rule lists exactly those versions, for example `vers:semver/1.6.54|2.0.46`. The newest version stays supported, and the rule must not match it.

## What becomes a rule

A rule needs an explicit upstream lifecycle claim. These signals qualify, in this order of authority:

1. **A dated publisher statement**, such as the Helm project's notice that the `stable` and `incubator` chart repositories reach end of life on 2020-11-13. It produces an `end-of-life` rule with a `deadline`. These repository records stay in `registry/kubernetes.json`, so their public URLs do not move.
2. **A `deprecated: true` flag in the publisher's own `index.yaml`.** It produces a `deprecated` rule. The index carries no date, so the rule records `noDeadline` with the reason `vendor-gives-no-date`. A deadline needs an explicit date from the publisher.
3. **A successor named by the publisher** in the chart description or in the `artifacthub.io/changes` annotation of its `index.yaml` entry, within the same repository. It becomes a `replacements` entry. Without one, the rule records `noSuccessor`.

Artifact Hub supplies chart names, repository locations and star rank for the selection. Its listing, its deprecation badge and its "last updated" time discover candidates. They are not evidence. Every rule cites the publisher's index and passes the same machine gates as other automatic rules. The importer fetches only from a reviewed publisher allowlist. Artifact Hub cannot add a location to it.

## What never becomes a rule

- **A chart that is only old.** The index records when each version was created. That timestamp is discovery evidence only. No rule is created because a chart has not been released for a long time.
- **A chart that is only unmaintained or has few releases.** Without an explicit claim there is nothing to cite.
- **A chart with conflicting flags** for the same version, or an index that does not parse. The importer records the reason in its report and writes no rule.
- **A blog post or a forum answer.** Neither is a source.

## Reading a result

A chart the registry has no rule for is different from a chart the publisher supports. Both return status `ok`, and the result tells them apart:

| Situation | `status` | `coverage` | `matches` |
| --- | --- | --- | --- |
| The version is flagged | `deprecated` | absent | the rule, with sources |
| The chart has a rule, but not for this version | `ok` | absent | none |
| The chart has no rule at all | `ok` | `none` | none |

Read `coverage: "none"` as "Ebb holds no lifecycle declaration for this chart", never as an endorsement.

## Selection

The selection file `tools/importers/selection/helm-top.json` ranks Artifact Hub charts by stars and keeps deprecated candidates in view. A monthly workflow proposes refreshes of that file. The weekly `helm-deprecated` importer drafts rules from the selection, and the 0.2.3 promotion pipeline gates them. See [Importers](https://github.com/velella-sh/ebb/blob/main/docs/IMPORTERS.md#recorded-kubernetes-gates-and-helm-charts) for the commands and the recorded coverage.

## Release verification

The release workflow installs the exact `npm pack` tarball in a clean consumer. It checks representative deprecated charts, the dated `stable` and `incubator` end-of-life records and an undeclared chart through the SDK and the installed CLI. It runs again after the same version is published to npm. Rule IDs of chart rules keep their original `kubernetes.helm-chart.` prefix, because a rule ID is never renamed.
