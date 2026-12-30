# Ebb in Rust: work packages

Decision (2026-12-30): all Ebb logic moves to Rust and ships as npm `@velella/ebb` and crate `velella-ebb` (binary `ebb`). The crate names `ebb` and `ebb-cli` are taken. TypeScript stays on the npm `latest` tag until package E13.

One agent takes one package. Paths under **Owns** are relative to `src/` unless they start with another top-level folder. Line counts were taken at `fc0c17b0c`.

## Order

The order follows the runtime imports. A package may start early against the stub signatures from E0, but it merges only after the packages before it.

| Step | Packages | Needs merged first |
| --- | --- | --- |
| 1 | E0 | nothing; runs alone |
| 2 | E1, E8 | E0 |
| 3 | E2 | E1 |
| 4 | E3 | E2 |
| 5 | E4, E5 | E3 |
| 6 | E6, E7, E9 | E4 and E5; `ebb mcp` in E6 also needs E7 |
| 7 | E10, E11, E12 | E6 |
| 8 | E13 | everything else, and Offing no longer imports the TypeScript package |

Offing's O1 can start now, and O0 once Offing's baseline release is published. Its O2 needs E3. See `offing.md`.

A file named in one package overrides a folder named in another. For example, E0 owns `cli/errors.ts` and E6 owns the rest of `cli/`. `index.ts` and `api.ts` only re-export, so Rust code imports from the module that defines the item.

## Rules for every agent

1. Work in your own git worktree and branch, `rust-<package>-<topic>`, cut from the latest `main`. One package per pull request. Do not merge it yourself.
2. Write only the Rust modules for the files you own, plus their tests. The TypeScript you port from is read-only.
3. `Cargo.toml`, `Cargo.lock`, `lib.rs` and `types/` belong to E0. If you need a dependency or a shared type changed, make that a separate, small pull request first.
4. Port behavior, not style. Same output bytes, exit codes, error codes and ordering. If the TypeScript has a bug, copy it and list it in the pull request.
5. Port the tests for your modules too. Keep their inputs and expected values unchanged, so a wrong port cannot hide behind a rewritten test.
6. State `Ported from: <commit>` in the pull request. Before asking for review, run `git diff <commit>..origin/main -- <your files>` and port what changed.
7. Library code stays offline. Only `ebb update` and the tools may use the network.
8. Keep JavaScript semantics in mind: UTF-16 string offsets, insertion-ordered maps (`indexmap`), `Date` parsing, regex lookaround (`fancy-regex`), locale sorting.
9. `registry/`, `cases/` and `schemas/` keep their formats. Data updates continue on `main` throughout.
10. Do not publish, tag or change npm or crates.io settings.

Every package passes this gate, plus its own:

```bash
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
npm run check
```

## Packages

### E0 Foundation

- **Owns:** `domain.ts` `errors.ts` `required.ts` `version.ts` `json-modules.d.ts` `package-files.ts` `cli/errors.ts` `cli/context.ts` `cli/format/color.ts`
- **Builds:** Cargo workspace; `crates/ebb` (library and `ebb` binary); shared types for rules, registries and results; one stub module per file in E1 to E7 with its public signatures; a Rust CI job; the approved crate list. Updates the zero-dependency rule in `AGENTS.md` for Rust.
- **Records:** the current CLI with rust-anything 6.5.0 `app record`. Cover every command, every output format, stdin input and error cases, with `--as-of` wherever the command accepts it and a fixed data set.
- **Gate:** the TypeScript CLI passes `app replay` against its own recording twice, on different days or with a changed clock. The workspace builds on Linux, macOS and Windows.

### E1 Identifiers and versions

- **Owns:** `purl.ts` `purl-alias.ts` `purl-alias-data.ts` `cpe.ts` `cpe-alias-data.ts` `product-name.ts` `vers.ts` `vers/` `line-states.ts` `line-index.ts` `image-variants.ts`
- **Gate:** the upstream PURL and VERS fixtures pass unmodified, as do the conformance vectors `aliases`, `vers-edges`, `range`, `pep440-specifiers`, `image-variants` and `conformance/cpe`. A differential fuzz run against the TypeScript finds no difference.

### E2 Data

- **Owns:** `registry.ts` `data-source.ts` `data-bundle.ts` `data-signature.ts` `data-status.ts` `data-release-log.ts` `data-update/` `data/` `packed/` `bundled-rules.ts` `lookup.ts` `cache-lock.ts` `cache-paths.ts` `release-metadata.ts` `release-history.ts` `index-build.ts` `site-routes.ts` `verify.ts` `rule-guards.ts`
- **Note:** the registry must be embedded compressed. It is under 1 MB gzipped, and crates.io caps a crate at 10 MB. Choose the signature crate first and check it against `conformance/fixtures/distribution/`, including the tampered log.
- **Gate:** every `registry/*.json` loads to the same rules as in TypeScript. The same invalid registries are refused with the same messages. The vectors `distribution` and `incremental-data-updates` pass.

### E3 Check engine

- **Owns:** `check.ts` `check-core.ts` `check-all.ts` `check-all-core.ts` `rule-match.ts` `rules-for.ts` `rules-for-core.ts` `rule-versions.ts` `as-of.ts` `create.ts` `result.ts` `result-compat.ts` `replacement.ts` `replacement-core.ts` `successor-text.ts` `relocation.ts` `consequences.ts` `confidence.ts` `evidence-gates.ts` `min-support.ts` `support-context.ts` `support-statement.ts` `package-maintenance.ts` `pick-version.ts` `upcoming.ts` `sources-of.ts` `predict.ts`
- **Gate:** the vectors `matching`, `events`, `dates`, `replacements`, `evidence`, `predict`, `predictions`, `lifecycle-consequences` and `unmaintained` pass through a Rust consumer adapter, and so does the 100,000-rule scale profile. Every case in `cases/` gives the same JSON as TypeScript.

### E4 Time, change and compatibility reports

- **Owns:** `recent.ts` `stale.ts` `countdown.ts` `forecast.ts` `timeline.ts` `diff.ts` `decision-diff.ts` `chokepoints.ts` `dependency-tree.ts` `dependency-tree/` `dependency-graph.ts` `compat.ts` `data-update.ts` `first-clean-version.ts`
- **Gate:** the vectors `compat` and `requirements` pass. Output matches TypeScript for a fixed `--as-of` across all bundled data.

### E5 Formats

- **Owns:** `sbom/` `cle/` `openeox/` `export/` `validate/` `conformance/` `bridge/` `rule-lint.ts` `lifecycle-docs.ts`
- **Gate:** the vectors `sbom`, `cle`, `declaration`, `producer`, `publication` and `extension-fields` pass. Enriched SBOMs match byte for byte.

### E6 CLI

- **Owns:** `cli.ts` `bin.ts` `cli/`
- **Gate:** `rust-anything app replay . --build target/release/ebb` has zero mismatches. The binary never starts Node. `api/cli.contract.json` is unchanged.

### E7 MCP server

- **Owns:** `mcp/`
- **Gate:** `api/mcp.contract.json` is unchanged. A recorded stdio session gives the same replies for every tool and resource.

### E8 Release pipeline

- **Owns:** `action/` and `.github/workflows/rust-release.yml`
- **Builds:** one tag starts tests, seven platform builds, the GitHub Release with checksums, npm, crates.io and the MCP Registry, as in rust-anything's `release.yml`. Each platform gets its own npm package listed in `optionalDependencies`. rust-anything ships all binaries in one package and reaches 397 MB unpacked. The GitHub Action runs the binary.
- **Gate:** a dry run installs the packed npm package and the packed crate on Linux, macOS and Windows. Alphas can only go to the npm `next` tag. Publishing waits for the maintainer.
- **Maintainer steps:** a crates.io account, the first publish of each new npm name, trusted publishing on both registries.

### E9 Browser and Workers

- **Owns:** `index.ts` `api.ts` `browser.ts` `entry/`
- **Builds:** `crates/ebb-wasm` with `check`, `checkAll` and `rulesFor`, thin JavaScript glue and types. Lists every other npm export with its replacement or `removed` in a migration guide.
- **Gate:** the browser and Workers examples run on the WASM build. The compressed size is recorded.

### E10 Importers

- **Owns:** `tools/importers/`
- **Note:** 38,743 lines. Port `kit/` and the runner first, then split the rest by registry among further agents.
- **Gate:** every recording in `tests/importers/recordings/` replays to the same draft registry.

### E11 Rule and data checks

- **Owns:** `tools/accuracy/` `tools/autopilot/` `tools/chokepoints/` `tools/conformance/` `tools/contracts/` `tools/contrib/` `tools/coverage/` `tools/declared/` `tools/gap-discovery/` `tools/issue-to-rule/` `tools/pipeline/` `tools/precision/` `tools/predict/` `tools/purl/` `tools/repo-scan/` `tools/rule-checks/` `tools/rules/` `tools/safety/` `tools/schema-evolution/` `tools/source-heal/` `tools/sources/` `tools/spec/` `tools/top-packages/` `tools/tree-accuracy/` `tools/vendor-drift/`
- **Gate:** the Rust and TypeScript checks give the same verdict on every rule, and on the known-bad fixtures.

### E12 Site, docs, release and benchmark tools

- **Owns:** `tools/bench/` `tools/build/` `tools/cards/` `tools/ci-pins/` `tools/docs/` `tools/docs-examples/` `tools/ecosystem-report/` `tools/metrics/` `tools/process/` `tools/release/` `tools/scorecard/` `tools/site-data/` `tools/static-api/` `tools/testing/` `tools/workflows/` `bench/` `evals/` `fuzz/`
- **Gate:** site data, static API and release bundles are identical to the TypeScript output for the same commit.

### E13 Cutover

- Remove the TypeScript, move `latest` to the Rust build in a major version, update the docs and `AGENTS.md`.
- **Gate:** every gate above is green on the release commit, and an alpha has been used by Offing.
- **Needs:** the maintainer's explicit go-ahead.

`examples/` stays in the language each example demonstrates.
