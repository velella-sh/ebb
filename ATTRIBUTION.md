# Attribution notice

Ebb's lifecycle dataset is the reviewed lifecycle rules in `registry/` and the first-party JSON Schemas in `schemas/` of the `@velella/ebb` package. Ebb's code is licensed separately, under the MIT license in `LICENSE`.

Copyright 2026 Armin Azimi and Ebb contributors.

Licensed under the [Creative Commons Attribution 4.0 International License](LICENSE-DATA) (CC BY 4.0). You may share and adapt the dataset, including commercially, as long as you give appropriate credit, link to the license, and say if you changed the files.

## How to credit it

> Lifecycle data from Ebb (`@velella/ebb`), by Armin Azimi and Ebb contributors, licensed under CC BY 4.0. https://github.com/velella-sh/ebb

Add a note when you modified the data, for example when you filtered it, merged it into another dataset, or renamed rules.

## What Ebb contributes

Ebb selects which components to track, normalizes the lifecycle dates of each rule, and writes the rule identifiers, event types, replacement guidance, and other descriptive text. It also maintains the schemas the files are validated against.

## Upstream sources

Every rule cites its evidence in its own `sources` field (title and URL) together with the `reviewedAt` date. The repository's `registry/sources.lock.json` records every cited URL, its resolved destination, and the date it was checked; it is maintainer tooling and is not part of this package.

The rules are compiled from:

- Project and vendor support statements, for example the [Node.js release schedule](https://nodejs.org/en/about/eol), the [Python versions status](https://devguide.python.org/versions/), [Adoptium support](https://adoptium.net/support/), the [Oracle Java SE support roadmap](https://www.oracle.com/java/technologies/java-se-support-roadmap.html), and the [Kubernetes deprecation guide](https://kubernetes.io/docs/reference/using-api/deprecation-guide/).
- Package registry metadata from [npm](https://registry.npmjs.org/), [PyPI](https://pypi.org/), and [Maven Central](https://repo1.maven.org/maven2/), such as deprecation notices and release dates.
- Release notes, changelogs, and the [GitHub changelog](https://github.blog/changelog/) for the GitHub Actions rules, and commit SHAs recorded in `registry/github-actions-shas.json`.
- Weekly Go standard library advisory identifiers from the [Go Vulnerability Database](https://go.dev/security/vuln/database) via [OSV](https://osv.dev/). The replay fixture retains publication dates and affected ranges. Public results include counts, attribution and links.
- Advisory identifiers from [OSV](https://osv.dev/) in `registry/osv.json`. Ebb stores identifiers only, not advisory text.

The facts those sources state remain subject to their own terms. CC BY 4.0 covers Ebb's selection, arrangement, normalization, and original text, not the upstream material it describes. Product and project names are trademarks of their owners, and this dataset implies no affiliation with or endorsement by them.

## Lifecycle date benchmark

The comparison under `metrics/accuracy/` retains selected product and release fields from [endoflife.date](https://endoflife.date/), copyright 2020 endoflife.date contributors, under its [MIT license](https://github.com/endoflife-date/endoflife.date/blob/master/LICENSE). The upstream fields are normalized for comparison and kept separate from Ebb’s rule data.

## Registry crawl cohort

The ranked names in `metrics/coverage/top-packages.json.gz` come from [download-counts](https://github.com/nice-registry/download-counts) (MIT), [top-pypi-packages](https://zenodo.org/records/24709135) by Hugo van Kemenade and contributors ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), reduced to names), the public RubyGems.org and crates.io database dumps, and the Packagist and NuGet public APIs. Terms for each are in [docs/registry-crawl.md](docs/registry-crawl.md). The cohort is not part of the package.

## Site share cards

The cards use Manrope Regular from [The Manrope Project](https://github.com/googlefonts/manrope/tree/468c0dbe38efa331b80bfe9448256abe27be44c3) under the [SIL Open Font License 1.1](docs/_templates/social/OFL-Manrope.txt).
