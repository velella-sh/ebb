---
title: "Open benchmark"
description: "Ebb and free tools on the same public SBOMs: method, numbers and where Ebb is weaker."
layout: doc
permalink: /open-benchmark/
---

What do free tools say about the end of life and the release lines of the same components? One command reruns the comparison:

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

```bash
gh run download <run-id> --repo velella-sh/ebb --dir crawl
node dist/bench/open-benchmark/run.js lines crawl
```

The whole crawl is downloaded and filtered locally.
