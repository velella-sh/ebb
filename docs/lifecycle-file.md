---
title: Declare your project's lifecycle
description: Publish your own release and support dates in JSON, npm, or Python.
layout: doc
permalink: /lifecycle-file/
---

Choose a form below. Replace the example component and range with your own, then add only dates your project has announced. Commit the declaration alongside the release or support policy that establishes those dates.

## Any project

Put `lifecycle.json` in the repository root.

```json
{
  "$schema": "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json",
  "component": "pkg:generic/example-tool",
  "lines": [
    { "versions": "vers:semver/>=2.0.0|<3.0.0", "endOfSupport": "2027-01-15" }
  ]
}
```

## npm

Add `lifecycle` to `package.json`. Tools take the component from the package name.

```json
{
  "name": "@example/tool",
  "lifecycle": {
    "lines": [
      { "versions": "vers:npm/>=2.0.0|<3.0.0", "endOfSupport": "2027-01-15" }
    ]
  }
}
```

For a standalone declaration, use `"lifecycle": "./lifecycle.json"` and include the JSON file when packaging. An embedded declaration and a root file must agree.

[Ebb’s declaration](https://github.com/velella-sh/ebb/blob/main/lifecycle.json) gives the first stable npm release date for each minor line and links the [security policy](https://github.com/velella-sh/ebb/security/policy). Under that policy, the latest stable minor receives security fixes until a newer stable minor is published.

## PyPI

Add the following to `pyproject.toml`, keeping your existing `[project]` table. Tools derive the component from its `name`.

```toml
[project]
name = "example-tool"
version = "2.0.0"

[tool.lifecycle]
policy = "https://example.org/support"

[[tool.lifecycle.lines]]
versions = "vers:pypi/>=2.0|<3.0"
endOfLife = { date = "2027-06-01", planned = true }
```

## Propose a declaration to another project

Read the project's contribution guide and confirm the range and each date in its published policy. If the project prefers to discuss changes first, start with the [issue text](https://github.com/velella-sh/ebb/blob/main/examples/declare-pr/ISSUE.md). Use the [pull request text](https://github.com/velella-sh/ebb/blob/main/examples/declare-pr/PULL_REQUEST.md) when the maintainers welcome a draft.

## Check a declaration in CI

A project can validate the root `lifecycle.json` on pull requests without adding an application dependency. Save this workflow under `.github/workflows/` if the maintainers want the check.

```yaml
name: Validate lifecycle declaration
on:
  pull_request:
    paths: [lifecycle.json]
permissions:
  contents: read
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          path: project
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: "22"
      - uses: velella-sh/ebb/validate@4ac7279ff938dd8f7e63526d1bc28da02f170fb2 # v0.2.1
        with:
          path: project/lifecycle.json
```

## Keep it current

At each release, update the affected line and verify its dates against your published policy. Leave an unknown date out. Use `planned: true` for a date the project has announced as changeable. If you already publish a CLE feed, use the `cle` link in place of `lines`.

Consumers implementing this profile can validate the structure, read dates from the same commit, and cite the file when reporting affected versions. Updating it keeps the interpretation close to the project that made the decision.

[Declaration specification](https://velella.sh/ebb/spec/declaration/) · [Draft 2020-12 schema](https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json)
