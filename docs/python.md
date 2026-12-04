---
title: Ebb for Python
description: Install velella-ebb from PyPI and check lifecycle data from Python.
layout: doc
permalink: /python/
---

`velella-ebb` reads Ebb lifecycle registries, signed data bundles and maintainer declarations in Python. It needs Python 3.11 or later and has no runtime dependencies. The source is in [velella-sh/ebb-python](https://github.com/velella-sh/ebb-python).

## Install

Install a pinned version into a virtual environment.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install velella-ebb==0.1.0
```

## Check a component

The reader evaluates a registry file you supply. Download one from the Ebb repository, for example the npm registry.

```sh
curl -sSfLO https://raw.githubusercontent.com/velella-sh/ebb/main/registry/npm.json
```

```python
from velella_ebb import load

reader = load("npm.json")
result = reader.check("pkg:npm/next", "12.3.4")
print(result.status, result.event, result.deadline)
for rule in result.matched_rules:
    print(rule["id"], rule["sources"][0]["url"])
```

This prints `affected end-of-support 2023-10-26` and the rule `npm.package.next.12.support-end` with its source. The status is `affected`, `no-match` for a known component outside every matching range, or `unknown` when no evidence exists for the component. A version the rule cannot parse gives `invalid-version`. The reader supports SemVer, npm and PEP 440 ranges and raises `UnsupportedScheme` for other components.

For signed data releases, verify the bundle with `cosign verify-blob` as described in [Verify a data release](https://velella.sh/ebb/verify/), then pass its SHA-256 to `load(path, expected_sha256=...)`. Use `read_declaration(project_directory)` to read a project's `lifecycle.json`. The [README](https://github.com/velella-sh/ebb-python#readme) covers aliases, predictions, historical results and declarations.

## Conformance

`velella-ebb` 0.1.0, installed from PyPI into a clean virtual environment, passes the shared [Lifecycle Format conformance](https://velella.sh/ebb/conformance/) suite.

| Suite | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Matching, events, predictions and aliases | 23 | 0 | 1 |
| Maintainer declarations | 17 | 0 | 0 |

The skipped vector needs Maven version ranges, which this reader does not declare. The suite comes from Ebb commit `96ee2af`, pinned in the repository's `conformance.lock` and recorded in the [v0.1.0 release notes](https://github.com/velella-sh/ebb-python/releases/tag/v0.1.0).

## Verify the package

Each release is published from the repository's release workflow with PyPI attestations. Check the wheel against its source repository.

```sh
python -m pip install pypi-attestations==0.0.32
python -m pip download --only-binary=:all: --no-deps --dest dist velella-ebb==0.1.0
python -m pypi_attestations verify pypi \
  --repository https://github.com/velella-sh/ebb-python \
  dist/velella_ebb-0.1.0-py3-none-any.whl
```
