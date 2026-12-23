---
title: GPU compatibility
description: Additive offline contract for evaluating framework CUDA builds against NVIDIA driver minima.
layout: doc
permalink: /spec/gpu-compatibility/
---

`supports()` evaluates a PyTorch or TensorFlow release against an operating system, an NVIDIA driver and a CUDA toolkit. `requirementsOf()` lists the framework rows for a release. Both are offline and read `registry/tables/gpu-compatibility.compat.json`, an `ebb.compat.v1` table. The result format is `ebb.gpu-compatibility.v1` ([schema](https://velella.sh/ebb/schemas/gpu-compatibility.v1.schema.json)).

## Query

| Field | Meaning |
| --- | --- |
| `subject` | `pkg:pypi/torch`, `pkg:pypi/tensorflow` or `pkg:pypi/tensorflow-gpu` |
| `version` | Exact framework release |
| `os` | `linux` or `windows` |
| `build` | PyTorch wheel variant such as `cu121`, or `cpu` |
| `driver` | NVIDIA driver version |
| `cuda`, `cudnn` | Runtime or local toolkit versions, to narrow the match |

## Rows

| Subject | Scope | Requires | Source |
| --- | --- | --- | --- |
| `pkg:pypi/torch` | wheel variant | bundled CUDA runtime | PyTorch previous versions |
| `pkg:pypi/tensorflow`, `-gpu` | OS | tested CUDA and cuDNN pair | TensorFlow tested build configurations |
| `pkg:generic/nvidia/cuda` | `<os>-toolkit` | driver the toolkit line first shipped with | CUDA Toolkit release notes |
| `pkg:generic/nvidia/cuda` | `<os>-minor` | release family minimum driver | CUDA minor version compatibility |

## Results

- `supported`: the driver meets the toolkit minimum (`mode: toolkit`), or only the release family minimum (`mode: minor-version`). The second case carries caveats about the limited feature set and PTX.
- `not-supported`: the driver is older than the documented minimum.
- `not-required`: the query names a CPU build. It has no CUDA or driver requirement. The release itself is not checked.
- `unknown`: no row covers the release, build or tested tuple, several builds apply, or no driver was supplied. An absent tested combination is inconclusive, never `not-supported`.

GPU architecture and feature support are not evaluated. ROCm builds, Conda packages and default PyPI wheels without a stated CUDA runtime are not recorded. Every answer lists the rows and source links it used in `evidence`.

```js
import { supports } from "@velella/ebb/compat";

supports({ subject: "pkg:pypi/torch", version: "2.5.1", os: "linux", build: "cu121", driver: "524.99" }).status;
// "not-supported"
```
