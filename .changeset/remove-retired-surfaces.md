---
"@velella/ebb": patch
---

Remove `optimizeSupport`, `upgradePaths` and their profiles (moving to Offing, velella-sh/offing#1655), the Action `fail-on` input, the `ebb-sbom` and `ebb-purls` pre-commit hooks, `--format xeol-json` with `--fail-on-eol-found` and `--lookahead`, and the `replace`, `sources-of`, `status` and `freshness` CLI aliases. These are breaking removals without a deprecation period.
