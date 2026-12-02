---
title: Reference readers
description: Use verifiable Ebb lifecycle data from Python and Go.
layout: doc
permalink: /readers/
---

## Python

Use a virtual environment and install the wheel from a source checkout.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install build
python -m build readers/python
python -m pip install readers/python/dist/*.whl
```

```python
from velella_ebb import load

reader = load("registry/npm.json")
result = reader.check("pkg:npm/next", "12.3.4")
print(result.status, result.event, result.deadline)
```

The Python reader passes 23 shared matching, event, prediction and alias vectors and 17 maintainer-declaration vectors. The suite skips the Maven version vector. Use SemVer, npm or PEP 440 ranges. The [Python reader README](https://github.com/velella-sh/ebb/tree/main/readers/python) shows the test commands and bundle verification.

## Go

The Go module reads registry and bundle documents and checks components using SemVer, npm, Go and PEP 440 ranges. The [Go reader README](https://github.com/velella-sh/ebb/tree/main/readers/go) includes the module path and a usage example.
