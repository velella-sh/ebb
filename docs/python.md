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
python3 -m venv .venv
. .venv/bin/activate
python -m pip install velella-ebb==0.4.0
```

## Check a component

Download the newest signed data from its fixed address and verify it in an empty directory. This needs curl and [Cosign](https://docs.sigstore.dev/cosign/system_config/installation/).

```sh
base=https://github.com/velella-sh/ebb/releases/download/data-latest
for file in ebb-data-latest.json ebb-data-latest.json.sigstore.json ebb-data-latest.json.sha256; do
  curl -fsSLO "$base/$file"
done
sha256sum --check ebb-data-latest.json.sha256
cosign verify-blob --bundle ebb-data-latest.json.sigstore.json \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$' \
  ebb-data-latest.json
```

Save this as `check.py`.

```python
from velella_ebb import load

with open("ebb-data-latest.json.sha256") as file:
    digest = file.read().split()[0]
reader = load("ebb-data-latest.json", expected_sha256=digest)
result = reader.check("pkg:npm/next", "12.3.4")
print(result.verdict, result.event, result.deadline)
for rule in result.matched_rules:
    print(rule["id"], rule["sources"][0]["url"])
```

Run it.

```sh
python check.py
```

It prints the same answer as `ebb check`.

```text
unsupported end-of-support 2023-10-26
npm.package.next.12.support-end https://nextjs.org/support-policy
```

`result.verdict` is the status word that the Ebb TypeScript package and the other readers use: `deprecated`, `unsupported`, `end-of-life`, `removed` or `scheduled` when a rule matches, `ok` for a known component outside every range, and `no-data` when Ebb has no rules for the component or the version is older than every finished release line. `no-data` is not evidence of support. An applicable rule with an unparseable version gives `None`. The reader orders every VERS scheme that Ebb data uses. `apk`, `deb` and `rpm` ranges match only exact builds. Any other scheme raises `UnsupportedScheme`.

Use `read_declaration(project_directory)` to read a project's `lifecycle.json`. The [README](https://github.com/velella-sh/ebb-python#readme) covers aliases, predictions, historical results and declarations.

## Conformance

`velella-ebb` 0.1.1, installed from PyPI into a clean virtual environment, passes the shared [Lifecycle Format conformance](https://velella.sh/ebb/conformance/) suite.

| Suite | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| Matching, events, predictions and aliases | 23 | 0 | 1 |
| Maintainer declarations | 17 | 0 | 0 |

The skipped vector needs Maven version ranges, which this reader does not declare. The suite comes from Ebb commit `ccbca9b`, pinned in the repository's `conformance.lock` and recorded in the [v0.1.1 release notes](https://github.com/velella-sh/ebb-python/releases/tag/v0.1.1).

## Verify the package

Each release is published from the repository's release workflow with PyPI attestations. Check the wheel against its source repository.

```sh
python -m pip install pypi-attestations==0.0.32
python -m pip download --only-binary=:all: --no-deps --dest dist velella-ebb==0.4.0
python -m pypi_attestations verify pypi \
  --repository https://github.com/velella-sh/ebb-python \
  dist/velella_ebb-0.4.0-py3-none-any.whl
```
