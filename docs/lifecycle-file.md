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
  "$schema": "https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json",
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

## Keep it current

At each release, update the affected line and verify its dates against your published policy. Leave an unknown date out. Use `planned: true` for a date the project has announced as changeable. If you already publish a CLE feed, use the `cle` link in place of `lines`.

Consumers implementing this profile can validate the structure, read dates from the same commit, and cite the file when reporting affected versions. Updating it keeps the interpretation close to the project that made the decision.

[Declaration specification](https://velella.sh/ebb/spec/1.0/declaration/) · [Draft 2020-12 schema](https://velella.sh/ebb/schemas/lifecycle/1.0/declaration.schema.json)
