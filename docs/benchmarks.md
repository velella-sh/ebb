---
title: Benchmarks and evidence
description: Reproduce Ebb's measured Node.js timings, package size and agent-scoring fixtures.
layout: doc
permalink: /benchmarks/
---

The [Benchmark workflow](https://github.com/velella-sh/ebb/actions/workflows/bench.yml) uploads `bench-results.json` for each successful run. It records the Node version, platform, runner label, commit, command, and raw timing summaries. Pull requests compare against the last successful main run. MCP process startup has its own median limit in the same job.

## Cold CLI quickstart

<!-- quickstart-time -->

Cold-start measurements for Ebb `0.2.2` on 2026-12-07. Each runner used five fresh npm caches. [CI run](https://github.com/velella-sh/ebb/actions/runs/47794579855)

| Runner | Node | Median (ms) | Range (ms) |
| --- | --- | ---: | ---: |
| darwin arm64 | v22.23.5 | 325 | 322–350 |
| linux x64 | v22.23.5 | 314 | 312–338 |
| win32 x64 | v22.23.5 | 765 | 754–833 |

![Recorded Ebb quickstart](/ebb/demo/terminal.svg)

<!-- /quickstart-time -->

The cold-check budget is a median of five runs per OS. The [budget file](https://github.com/velella-sh/ebb/blob/main/metrics/quickstart/budget.json) sets 5 seconds for Linux, 7.5 seconds for macOS and 30 seconds for Windows. The [three-runner candidate baseline](https://github.com/arminazimi/ebb-action-canary/actions/runs/47490654731) measured 0.872, 1.978 and 10.414 seconds respectively. The margin accounts for npm fetch and extraction variance on hosted runners while keeping every budget below one minute. The workflow logs each timing component before checking the cold median.

## Recorded CI measurement

[28 November 2026, main commit `e199df7`](https://github.com/velella-sh/ebb/actions/runs/46109190211) ran on GitHub Actions `ubuntu-latest` (Linux x64) using Node v22.23.5. The numbers are specific to that checkout, runner and workload.

| Measurement | Iterations | Median (ms) | P99 (ms) |
| --- | ---: | ---: | ---: |
| Package import in a fresh process | 10 | 49.9074 | 52.0810 |
| Load all bundled registries | 20 | 23.4279 | 37.6442 |
| Warm `check` lookup for one npm package | 1,000 | 0.0091 | 0.0210 |
| Warm `checkAll` batch of 1,000 entries | 100 | 0.1374 | 0.3397 |
| Single-component latency across 1,000 entries | 1,000 | 0.0079 | 0.1492 |

The same job recorded a **78.74 ms** median for starting the MCP process and completing `initialize`. The raw core timings are in the [JSON artifact](https://github.com/velella-sh/ebb/actions/runs/46109190211/artifacts/15248394420) and the MCP median is in the run log. The older [local baselines](https://github.com/velella-sh/ebb/blob/main/bench/BASELINE.md) describe their own environments.

From a checkout of the recorded commit, use Node v22.23.5 and run:

```bash
npm ci
npm run bench
npm run size
```

`npm run bench` writes `bench-results.json` and prints the MCP check. `npm run size` measures the packaged artifacts and checks the byte budgets. The separate [agent scoring fixtures](https://velella.sh/ebb/agent-evals/) are reproduced with `npm run eval:agents`.

## Evidence for published claims

| Claim | Evidence or disposition |
| --- | --- |
| Node startup and warm query timings | Use the measured CI cases above. The prior universal sub-20 ms startup claim has been removed. |
| Bun and browser/edge behavior | Runtime compatibility tests establish behavior. Fixed timing and browser/edge bundle-size claims without a retained, revisioned measurement have been removed. Measure deployment bundles with the application's own build. |
| Packed npm footprint, static index size | Use `npm run size` and the [package size page](https://velella.sh/ebb/size/). The README no longer asserts a fixed package size. |
| Agent accuracy or deprecation-rate reduction | The [matrix](https://velella.sh/ebb/agent-evals/) labels each simulated result. The numerical quickstart claim has been removed pending published live comparisons. |
| xeol migration duration | The [migration guide](https://velella.sh/ebb/from-xeol/) describes the workflow. The prior timing claim has been removed pending a versioned replay. |
| VERS parser conformance | The [documented conformance cases](https://velella.sh/ebb/vers/) and CI tests measure compatibility with the pinned corpus. |


## Installed-package scale benchmark

`npm run bench:scale` installs the release tarball in a clean consumer directory and runs the public entry points against deterministic 10,000- and 30,000-rule registries. It measures the first `check()`, 1,000 warm checks, a `checkAll()` batch from a 2,000-dependency lockfile, the first `rulesFor()`, and MCP initialization. The report includes P99 (the slowest of seven samples), median, and peak RSS for each scenario. The first-check comparison also records a run with the verdict index disabled.

The [Benchmark workflow](https://github.com/velella-sh/ebb/actions/workflows/bench.yml) enforces the budgets and uploads `bench-scale-results.json` with the dated measurements, runner and run link. The release workflow runs the same benchmark from the exact release tarball and includes its report with the release assets.

The [December 8, 2026 run record](https://github.com/velella-sh/ebb/blob/main/metrics/size/packed-2026-12-08.json) measured the following first-check results on macOS arm64 with Node 22.23.1.

| Rules | Indexed median | Full-registry median | Indexed peak RSS | Full-registry peak RSS |
| --- | ---: | ---: | ---: | ---: |
| 10,000 | 56.7 ms | 472.4 ms | 78.0 MiB | 168.1 MiB |
| 30,000 | 90.6 ms | 1546.5 ms | 113.0 MiB | 342.1 MiB |

### Scale budgets after 0.2.6

The [paired measurements](https://github.com/velella-sh/ebb/blob/main/metrics/size/scale-0.2.6.json) retain the original and revised limits, timings, peak RSS and package sizes. To replay, check out each recorded local revision in a fresh worktree with Node 22.23.1 and npm 10.9.8 on macOS arm64. Run these commands sequentially on the same host.

```sh
npm ci
npm run bench:scale -- "$(mktemp -d)/scale-$(git rev-parse HEAD).json"
npm run size
node dist/tools/safety/canary.js 1eae7998b3251d410cd0dda22e7f712fda10691e 2026-12-19
```

Both installs use the same 0.2.6 registry and seed 0xebb. The lockfile combines 1,000 sampled npm identities and 1,000 missing packages. The candidate also checks that the batch has no errors and every missing package returns ok with zero matches.

The [Linux baseline](https://github.com/velella-sh/ebb/actions/runs/50529122585) was slower than the local runs. Its 30,000-rule medians ranked by share of the old time limit were batch (40%), warm checks (28%), first rulesFor (20%), cold check (20%) and MCP (12%). The batch also had the highest RSS at 132,684 KiB. Locally the warm loop came closest to its RSS limit (58%). Packed and extracted bytes consumed 63% and 59% of their allowances respectively.

The new median limits leave at least twice the slower baseline median for each scenario. RSS limits allow at least 40% above the higher observed peak. Package allowances stay unchanged. These measurements support tightening the gates without changing the reader. Both local packages measured 1,147,144 bytes packed and 10,411,375 extracted. Local batch medians on the larger synthetic fixture rose from 103 to 124 ms and first rulesFor from 38 to 61 ms. Seven samples on a shared machine do not establish a speed change.
