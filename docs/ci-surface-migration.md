---
title: "Migrating off the deprecated CI entry points"
description: "Replace the GitHub Action fail-on input, the pre-commit hooks and the xeol replacement workflow before their removal in Ebb 0.4.0."
layout: doc
permalink: /ci-surface-migration/
---

# Migrating off the deprecated CI entry points

Ebb 0.2.4 deprecates three CI entry points. They keep their current behavior, exit codes and output during the compatibility window and print a notice that links to this page. Removal is scheduled for Ebb 0.4.0. The [deprecation register](https://github.com/velella-sh/ebb/blob/main/schemas/deprecations.json) records the same versions under `surfaces`.

| Entry point | Announced | Removed | Notice |
| --- | --- | --- | --- |
| [GitHub Action `fail-on` input](#github-action-fail-on) | 0.2.4 | 0.4.0 | `::warning` annotation when the input is set |
| [`ebb-sbom` and `ebb-purls` pre-commit hooks](#pre-commit-hooks) | 0.2.4 | 0.4.0 | stderr line from `ebb check-all` |
| [xeol scanner replacement workflow](#xeol-replacement-workflow) | 0.2.4 | 0.4.0 | stderr line with `--format xeol-json` |

The lifecycle data queries stay: the [CLI](https://velella.sh/ebb/cli/), the [library](https://velella.sh/ebb/api/) and the [MCP server](https://velella.sh/ebb/mcp/) are not deprecated. Notices go to stderr or to workflow annotations. Stdout, the xeol-compatible payload, verdicts and exit codes do not change.

## GitHub Action `fail-on`

The Action input `fail-on` fails the job at a status threshold. Leaving it unset keeps the previous default of `deprecated`, without a notice, until the removal release.

Replace enforcement with a step that reads the verdicts and applies your own gate:

```yaml
- name: Check lifecycle
  run: npx --yes @velella/ebb check-all sbom.json --format json > ebb.json
- name: Gate on end-of-life
  run: jq -e '.summary.byStatus["end-of-life"] + .summary.byStatus.removed == 0' ebb.json
```

## Pre-commit hooks

The `ebb-sbom` and `ebb-purls` hooks run `ebb check-all` on committed SBOM and purl files. They print the notice when pre-commit runs them. Run the same check from a `local` hook that you own:

```yaml
repos:
  - repo: local
    hooks:
      - id: ebb-check
        name: ebb check
        entry: npx --yes @velella/ebb check-all --fail-on end-of-life
        language: system
        files: (?i)(^|/)(.*sbom.*\.json|\.ebb-purls)$
```

## xeol replacement workflow

The workflow in [Migrating from xeol to Ebb](https://velella.sh/ebb/from-xeol/) pipes a Syft SBOM into `ebb check-all --format xeol-json`. The payload remains xeol-compatible during the window and the notice goes to stderr. Move consumers of the payload to the `--format json` report described in [Batch checking](https://velella.sh/ebb/check-all/).
