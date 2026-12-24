---
title: "Removed CI entry points"
description: "Replace the GitHub Action fail-on input, the pre-commit hooks and the xeol replacement workflow removed in Ebb 0.3.1."
layout: doc
permalink: /ci-surface-migration/
---

# Removed CI entry points

Ebb 0.3.1 removes three CI entry points. The lifecycle data queries stay: the [CLI](https://velella.sh/ebb/cli/), the [library](https://velella.sh/ebb/api/) and the [MCP server](https://velella.sh/ebb/mcp/).

## GitHub Action `fail-on`

The Action reports verdicts and no longer fails a job on a finding. Add your own gate:

```yaml
- name: Check lifecycle
  run: npx --yes @velella/ebb check-all sbom.json --format json --fail-on none > ebb.json
- name: Gate on end-of-life
  run: jq -e '.summary.byStatus["end-of-life"] + .summary.byStatus.removed == 0' ebb.json
```

## Pre-commit hooks

The `ebb-sbom` and `ebb-purls` hooks are gone. Run the same check from a `local` hook that you own:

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

`--format xeol-json`, `--fail-on-eol-found` and `--lookahead` are gone. Use the `--format json` report described in [Batch checking](https://velella.sh/ebb/check-all/). Syft JSON documents are still accepted as input.
