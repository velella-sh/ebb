---
title: "Open benchmark"
description: "Ebb and free tools on the same public SBOMs: method, numbers and where Ebb is weaker."
layout: doc
permalink: /open-benchmark/
---

What do free tools say about the end of life and the release lines of the same components? One command reruns the comparison:

<!-- example: network downloads the pinned SBOMs, tools and databases -->
```bash
npm ci && npm run bench:open
```

It needs `git`, `curl`, `tar` and about 3 GB of free disk for the vulnerability databases and the pinned Ebb build.

## Method

This section was written before the first result.

### Inputs

Seven public CycloneDX SBOMs from [CycloneDX/bom-examples](https://github.com/CycloneDX/bom-examples) (CC0), covering npm, Maven, Composer and Go. They were picked before any tool ran: every application SBOM with a different project, one file per project.

Every commit, version and checksum is pinned in [`inputs.json`](https://github.com/velella-sh/ebb/blob/main/bench/open-benchmark/inputs.json). The reference day is fixed, so a later rerun answers as of the same day.

### Tools

| Tool | Pinned by | How it runs |
| --- | --- | --- |
| Ebb | source commit | `check` with the frozen release line states |
| [endoflife.date](https://endoflife.date) | data commit | its `purl` identifiers and `releases`, matched offline |
| [Trivy](https://github.com/aquasecurity/trivy) | binary SHA-256 | `trivy sbom`, JSON output |
| [Grype](https://github.com/anchore/grype) | binary SHA-256 | `grype sbom:`, JSON output |

The network is used only to download the inputs. Trivy and Grype then run with the network denied by the operating system, so no package name leaves the machine. The other two run in the benchmark process from local files.

Left out:

- [xeol](https://github.com/xeol-io/xeol): its database host `data.xeol.io` did not resolve on 2026-12-27, so it cannot be run.
- OSV-Scanner's deprecation check and Libraries.io: both send package names to a server.
- Syft: it writes SBOMs and judges nothing.

Trivy and Grype are vulnerability scanners. Their lifecycle answer covers operating system releases, and their databases change daily, so only lifecycle fields are counted. Vulnerabilities are not compared.

### Measures

A component is one Package URL with a version, counted once per SBOM. For each tool:

- **Has data**: the tool holds lifecycle data for this component.
- **Ended**: it says support or life ended on or before the reference day.
- **Deprecated**: it says the component is deprecated or removed.
- **Line state**: it says whether the release line is `active`, `quiet` or `superseded`. A state is an observation, never an end of life.

There is no ground truth here, so no tool gets an accuracy score. Disagreements are listed component by component. Every case where another tool says ended and Ebb does not, or has data and Ebb does not, is a weak spot of Ebb.

### endoflife.date matching

endoflife.date is data, not a scanner, so the benchmark matches it: the version's Package URL without version must equal a product identifier, and the version must equal a release cycle or start with it and a dot. The longest such cycle wins. A cycle is ended when `eol` is `true` or a date on or before the reference day.

### Release line states

States come from one [registry crawl](registry-crawl.md) of the most used packages. GitHub deletes the crawl files after 90 days, so the rows for the packages in these SBOMs are frozen in `bench/open-benchmark/line-states.jsonl.gz`. `inputs.json` records the run and the SHA-256 of each crawl file. To rebuild the rows while the run exists:

<!-- example: network downloads the pinned crawl artifacts -->
```bash
gh run download <run-id> --repo velella-sh/ebb --dir crawl
node dist/bench/open-benchmark/run.js lines crawl
```

The whole crawl is downloaded and filtered locally.

## Results

Reference day 2026-12-27, Ebb commit [`e73db9d0c`](https://github.com/velella-sh/ebb/tree/e73db9d0c2f842fa7aa16d84938edac5905b5eb9), 3,098 components. Every number on this page comes from [the results file](https://github.com/velella-sh/ebb/blob/main/metrics/benchmark/open-benchmark.json), which the command above reproduces and checks; [this CI run](https://github.com/velella-sh/ebb/actions/runs/52115347558) got the same numbers on Linux. Tool versions and data commits are in [`inputs.json`](https://github.com/velella-sh/ebb/blob/main/bench/open-benchmark/inputs.json).

| Tool | Has data | Ended | Deprecated | Active | Quiet | Superseded |
| --- | --- | --- | --- | --- | --- | --- |
| ebb | 1,828 | 25 | 70 | 218 | 614 | 970 |
| endoflife.date | 88 | 86 | 0 | 0 | 0 | 0 |
| trivy | 0 | 0 | 0 | 0 | 0 | 0 |
| grype | 0 | 0 | 0 | 0 | 0 | 0 |

Trivy and Grype read the SBOMs and report vulnerabilities, but have no lifecycle field for a library.

| SBOM | CycloneDX | Components | Ebb has data | Ebb ended | endoflife.date has data | endoflife.date ended | Ebb's reader opens it |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cern-lhc-vdm-editor | 1.2 | 43 | 43 | 0 | 0 | 0 | no |
| dropwizard | 1.2 | 167 | 2 | 0 | 2 | 2 | no |
| juice-shop | 1.2 | 840 | 836 | 6 | 2 | 1 | no |
| keycloak | 1.2 | 902 | 16 | 12 | 78 | 78 | no |
| laravel | 1.4 | 62 | 62 | 1 | 2 | 2 | yes |
| proton-bridge | 1.2 | 201 | 7 | 0 | 1 | 1 | no |
| protonmail-webclient | 1.2 | 883 | 862 | 6 | 3 | 2 | no |

## Where Ebb is weaker

- **Java end of life.** On 2026-12-27, 72 distinct components have ended according to endoflife.date and not according to Ebb. Ebb has no data at all for 68 of them, mostly Spring and Jetty modules. It has rules for the other 4 packages (`guzzle`, `hibernate-core`, `grunt`, `svelte`) but does not call these versions ended.
- **No Maven or Go line states.** On 2026-12-27, 1,054 Maven and 201 Go components get no release line state, because the [registry crawl](registry-crawl.md) covers neither.
- **Small npm packages.** On 2026-12-27, 25 npm components get no line state: their packages are outside the crawl or their release cannot be dated.
- **CycloneDX 1.2.** Ebb's SBOM reader starts at 1.3 and rejects 6 of the 7 files. The benchmark reads the component list itself, so the table above shows what Ebb knows, not what `ebb check-all` prints for these files.

The full component lists are under `disagreements` in [the results file](https://github.com/velella-sh/ebb/blob/main/metrics/benchmark/open-benchmark.json).

## Where Ebb says more

On 2026-12-27 Ebb marked 70 component entries deprecated, named 11 distinct ended components that no other tool named, and was the only tool here with a release line state. A quiet or superseded line is not an end of life; see [how accurate the signal is](signal-accuracy.md).

## Limits

- Seven SBOMs are a sample, mostly from 2020, not a measure of any ecosystem.
- Old SBOMs favor tools that record old releases.
- Without ground truth, "ended" counts agreement and coverage, not correctness.
- endoflife.date is matched only by its `purl` identifiers. A tool with its own name mapping could match more.
