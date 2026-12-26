# Ebb Lifecycle Data Changelog

Track additions, field updates, deprecation advances, and rule removals across all 25 supported ecosystems in the Ebb lifecycle dataset.

An Atom feed of these data updates is published at [`data-changelog.atom`](data-changelog.atom) and served on the web at [`https://velella.sh/ebb/data-changelog.atom`](https://velella.sh/ebb/data-changelog.atom).

---

## Automated lifecycle refreshes

- **Removed** [`php.package.php-cs-fixer.diff.abandoned`](https://velella.sh/ebb/api/v1/rules/php.package.php-cs-fixer.diff.abandoned.json) after the [registry response](https://repo.packagist.org/p2/php-cs-fixer/diff.json) withdrew the claim on 2026-12-24 and 2026-12-26 (SHA-256 `0d1cd913e579e09b3d1d154353c985640f370dcae006f3d27416cf5dc2806657`).

## CLI notices in 0.2.7

Before 0.4.0, change `ebb replace` to `ebb replacement`, `ebb sources-of` to `ebb sources`, and both `ebb status` and `ebb freshness` to `ebb data-status`. The aliases continue to work in 0.2.7. [Migration examples](https://velella.sh/ebb/api-stability/#cli-aliases-in-027)

## Removals in 0.2.7

Ebb now builds and reads `ebb.data-bundle.v2` with a positive `manifest.sequence`. The v1 default, `format: "v1"`, `--format v1`, v1 verification and cache loading, `DATA_BUNDLE_V1_SCHEMA_VERSION`, and the shared manifest’s v1 option have been removed. The package drops `schemas/data-bundle.v1.schema.json` and `schemas/rule.v1.schema.json`. New releases omit `ebb-data-<version>-v1.json` and `ebb-data-<version>-v1.json.sigstore.json`. Use the signed `ebb-data-<version>.json` and v2 rules in `ebb.registry.v2`.

Derive `x-npm.package`, `x-dart.package` and `x-github-actions.action` from the decoded PURL namespace and name. The registry drops `x-release-line-deadlines`, `x-*.endOfLifeMonth`, `x-ruby.estimated`, `x-usage.scope` and `x-ical.sequence`. Read `releaseLineDeadlines`, `endOfLifeMonth`, `estimated`, `usageScope` and `calendarSequence` respectively. Existing signed v2 downloads remain readable. Rule IDs and lifecycle claims are unchanged.

## Optional rule fields in 0.2.6

The registry keeps both representations through 0.2.6. In 0.2.7, use `releaseLineDeadlines`, `endOfLifeMonth`, `estimated`, `usageScope` and `calendarSequence` in place of `x-release-line-deadlines`, `x-*.endOfLifeMonth`, `x-ruby.estimated`, `x-usage.scope` and `x-ical.sequence`. Read `x-npm.package`, `x-dart.package` and `x-github-actions.action` from the decoded PURL instead. Update closed-schema validators before ingesting the new data.

## V1 bundle and rule deprecations in 0.2.6

Ebb 0.2.6 deprecates `ebb.data-bundle.v1` and `ebb.rule.v1` for removal in 0.2.7. Use `format: "v2"` for `ebb.data-bundle.v2` and validate rules with `rule.v2.schema.json` inside `ebb.registry.v2`. The library still defaults to v1 and warns on v1 output. Both signed bundle formats remain available during 0.2.6. [Migration notice](https://velella.sh/ebb/api-stability/#v1-retirement)

## Canonical PURLs stored in 0.2.5

240 rules across 14 identities (including Node.js, CPython, Deno, Helm and Redis) are now stored under their canonical repository PURL, for example `pkg:github/nodejs/node` in place of `pkg:generic/nodejs`. The legacy keys keep matching through the alias table until at least `1.0`; a legacy query differs from a canonical one only in `matchedVia: "alias"`. Rule IDs did not change. The static API keeps the legacy per-PURL paths with a `canonical` pointer. [Migration note](https://velella.sh/ebb/migration-canonical-purls/)

## [0.4.0] - 2026-11-14

### Summary
- **Added:** 30 rules
- **Changed:** 12 rules
- **Removed:** 0 rules
- **Total Active:** 782 rules

### npm
- **Added** [`npm.package.left-pad.deprecated`](https://velella.sh/ebb/api/v1/rules/npm.package.left-pad.deprecated.json) (`pkg:npm/left-pad`): Left-pad package unpublish & deprecation notice (deprecated, vers: `*`) by @arminazimi in [#360](https://github.com/velella-sh/ebb/pull/360)
- **Added** [`npm.package.node-sass.deprecated`](https://velella.sh/ebb/api/v1/rules/npm.package.node-sass.deprecated.json) (`pkg:npm/node-sass`): LibSass and Node Sass officially deprecated (deprecated, vers: `*`) by @arminazimi in [#360](https://github.com/velella-sh/ebb/pull/360)
- **Changed** [`npm.package.request.deprecated`](https://velella.sh/ebb/api/v1/rules/npm.package.request.deprecated.json) (`pkg:npm/request`): Updated replacement recommendation and source citation by @arminazimi in [#360](https://github.com/velella-sh/ebb/pull/360)

### nodejs
- **Added** [`nodejs.runtime.eol-24`](https://velella.sh/ebb/api/v1/rules/nodejs.runtime.eol-24.json) (`pkg:generic/nodejs`): Node.js 24 LTS lifecycle schedule (scheduled, vers: `>=24.0.0|<25.0.0`, deadline: 2028-04-30) by @arminazimi in [#355](https://github.com/velella-sh/ebb/pull/355)
- **Changed** [`nodejs.runtime.eol-22`](https://velella.sh/ebb/api/v1/rules/nodejs.runtime.eol-22.json) (`pkg:generic/nodejs`): Re-verified against official Node.js Release WG schedule by @arminazimi in [#356](https://github.com/velella-sh/ebb/pull/356)

### python
- **Added** [`python.runtime.eol-3.13`](https://velella.sh/ebb/api/v1/rules/python.runtime.eol-3.13.json) (`pkg:generic/python`): Python 3.13 maintenance release schedule (scheduled, vers: `>=3.13.0|<3.14.0`, deadline: 2029-10-31) by @arminazimi in [#355](https://github.com/velella-sh/ebb/pull/355)

---

## [0.3.0] - 2026-11-13

### Summary
- **Added:** 45 rules
- **Changed:** 18 rules
- **Removed:** 0 rules
- **Total Active:** 752 rules

### cargo
- **Added** [`cargo.crate.lazy_static.deprecated`](https://velella.sh/ebb/api/v1/rules/cargo.crate.lazy_static.deprecated.json) (`pkg:cargo/lazy_static`): Superseded by standard library OnceLock (deprecated, vers: `*`) by @arminazimi in [#340](https://github.com/velella-sh/ebb/pull/340)

### golang
- **Added** [`golang.package.io-ioutil.deprecated`](https://velella.sh/ebb/api/v1/rules/golang.package.io-ioutil.deprecated.json) (`pkg:golang/io/ioutil`): Deprecated in Go 1.16 in favor of io and os packages (deprecated, vers: `*`) by @arminazimi in [#342](https://github.com/velella-sh/ebb/pull/342)

### maven
- **Added** [`maven.artifact.log4j-1.2.eol`](https://velella.sh/ebb/api/v1/rules/maven.artifact.log4j-1.2.eol.json) (`pkg:maven/log4j/log4j`): Apache Log4j 1.x reached end of life (end-of-life, vers: `<=1.2.17`, deadline: 2015-08-05) by @arminazimi in [#345](https://github.com/velella-sh/ebb/pull/345)

---

## [0.2.0] - 2026-11-11

### Summary
- **Added:** 652 rules
- **Changed:** 0 rules
- **Removed:** 0 rules
- **Total Active:** 707 rules

### Multi-Ecosystem Launch
- Expanded coverage to 25 ecosystems: Android SDKs, C++, Container images, Dart, Databases, Deno, .NET, Elixir, GitHub Actions, Go, Java/Maven, Kubernetes, Node.js, npm, OSV vulnerabilities, PHP/Packagist, Python/PyPI, Ruby/Gems, Rust/Cargo, Scala, Serverless, Shell, Swift, and Terraform providers.
- 100% authoritative evidence backing with verified HTTPS source citations.
- Introduced Static JSON API (`api/v1/`) with prefix search index.

---

## [0.1.0] - 2026-10-15

### Summary
- **Added:** 100 rules
- **Total Active:** 100 rules

### Initial Release
- Initial release of Ebb, the open almanac of software end-of-life and deprecation.
- Core lifecycle rules for Node.js, Python runtime lines, and widely used npm/PyPI dependencies.
- Strict PURL and VERS range specification adherence.
