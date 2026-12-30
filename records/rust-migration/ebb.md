# Ebb in Rust: work packages

Decision (2026-12-30): all Ebb logic moves to Rust and ships as npm `@velella/ebb` and crate `velella-ebb` (binary `ebb`). The crate names `ebb` and `ebb-cli` are taken. TypeScript stays on the npm `latest` tag until package E13.

One agent takes one package. Paths under **Owns** are relative to `src/` unless they start with another top-level folder. Line counts were taken at `fc0c17b0c`.

## Order

The order follows the runtime imports. A package may start early against the stub signatures from E0, but it merges only after the packages before it.

| Step | Packages | Needs merged first |
| --- | --- | --- |
| 1 | E0 | merged as `51b9aba95` ([velella-sh/ebb#3603](https://github.com/velella-sh/ebb/pull/3603)) |
| 2 | E1, E8 | E0. E1's CI pull request goes first, before any other Rust pull request |
| 3 | E2 | E1 |
| 4 | E3 | E2 |
| 5 | E4, E5 | E3 |
| 6 | E6, E7, E9 | E4 and E5; `ebb mcp` in E6 also needs E7 |
| 7 | E10 to E12 | E6; their own order is under [E10 to E12](#e10-to-e12-tools) |
| 8 | E13 | everything else |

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

#### First pull request: CI

Open this on its own before porting anything. It is the one exception to one package per pull request. It touches `.github/workflows/`, `tests/workflows.test.ts` and nothing else.

Measured on 2026-12-30, over 14 successful CI runs, #3603 included:

| What | Measured |
| --- | --- |
| `rust (macos-latest)` on #3603 | cancelled after 951 s without a runner; the re-run took 40 s of work |
| `rust (ubuntu-latest)`, `rust (windows-latest)` | 29 s, 56 s |
| Install Playwright browsers | 32 to 58 s in 13 of 14 runs, 688 s on #3603; the browser test itself takes 6 to 9 s |
| Slowest test shard on pull requests | 212 s median; the other three 146 to 165 s |
| Queue for a Linux runner on pull requests | about 50 to 90 s median, 475 s at worst |

A pull request starts more than 20 jobs. The organization is on GitHub's Free plan, whose limit was 20 concurrent jobs when last known; confirm it in GitHub's documentation. Fewer jobs therefore shortens the queue for everyone. The TypeScript suites are going away, so skip them where they cannot fail instead of tuning them.

1. **Take macOS out of the required check. Do this first.** Since #3603, `check (node 24)` needs a macOS runner, so no pull request can merge while none is available. Move that job to its own `rust-macos.yml`, started daily, by hand and by the release workflow. It is never required for a merge, and always required for a release.
2. **Split the Rust job by purpose.** Linux runs `fmt`, `clippy`, `test` and `cargo check --target aarch64-apple-darwin`, which catches most macOS compile errors without a macOS runner. Drop that last command if a crate with C code breaks it. Windows runs `test` only.
3. **Classify the change once.** Add a `changes` job like Offing's:
   - only `crates/**`, `rust/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`: run the Rust jobs, `lint` and `contracts`; skip the five TypeScript test jobs;
   - none of those paths: skip the Rust jobs;
   - anything else, an empty diff or an error: run everything. Pushes to `main` always run everything.
4. **Teach `check` about skips.** It fails today when any job is skipped. Accept `skipped` only for jobs the classifier turned off, and still fail if `changes` itself fails.
5. **Skip the other TypeScript workflows for Rust-only changes:** `bench.yml`, `e2e.yml`, `ebb-action.yml` and `fuzz.yml`, through `paths-ignore`. Do not add path filters to the workflows behind `Registry gates`, `Registry accuracy`, `Registry canary` or `Schema compatibility`. Those are required, and a workflow that never starts leaves the pull request waiting forever.
6. **Bound Playwright.** Run the browser shard only when `src/**`, `tests/browser/**`, `package-lock.json` or the workflow changes. Cache `~/.cache/ms-playwright` by Playwright version, as `deploy-site.yml` does. Stop the install after 3 minutes and retry once. The log of the 688 s run could not be downloaded, so check first whether the time went to `apt` or to the browser download. If it was `apt`, the cache alone will not help: use the pinned Playwright container image that Offing's `package-smoke.yml` uses.
7. **Balance the four test shards** by recorded file time, if the flaky-test history already holds it. Otherwise leave them.
8. **No Cargo cache yet.** Clippy and tests take 10 s together on Linux. Add one, saved only from `main`, when a cold build passes 60 s.

- **CI gate:** a Rust-only pull request starts no macOS, browser or TypeScript test job, and its longest job runs under 3 minutes. A TypeScript-only pull request starts no Rust job. A pull request touching both runs everything. A failing test in each group still turns `check (node 24)` red. Put links to these four runs in the pull request.

For E8: build both macOS targets in one job on one Apple silicon runner, and give the release a way to re-run only the macOS job.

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

## E10 to E12: tools

The tools move into `crates/ebb-tools`, one binary with subcommands that is never published. It depends on
`velella-ebb` without default features. **Every workflow keeps running the TypeScript tools.** Switching them over is
part of E13.

E10.0 is done with the split. It builds the crate: the shared HTTP client, record and replay, file output, the kit, the
importer runner and one importer (`nodejs-schedule`) as proof. Each later importer package adds its importers to its own
file, `crates/ebb-tools/src/importers/e10<letter>.rs`, and its selection flags to `cli.rs`.

The split follows the imports between the files under `tools/`, not the folders, which depend on each other both ways.
Packages in one step do not wait for each other. A step starts when the one before it has merged.

| Step | Packages |
| --- | --- |
| 1 | E10.0 |
| 2 | E11a |
| 3 | E10a, E10b, E10c, E10d |
| 4 | E11b |
| 5 | E10e |
| 6 | E11c |
| 7 | E11d |
| 8 | E11e, E12a |
| 9 | E12b |

`run.ts`, `manifest.ts`, `index.ts` and `recording.ts` call into later packages: they are the registry and the hooks
those packages fill. `recording.rs` takes the claim-pointer reader as a function, which E11b supplies.

Under **Owns**, a named file overrides a folder, and the longest folder wins. Every file under `tools/`, `bench/`,
`evals/` and `fuzz/` has exactly one owner: a package, the delete list below, or [the website](#website-set-aside). Lines count `.ts`, `.mjs`, `.js`, `.sh`
and `.py` files, not data, at `b86c314bc`.

### E10.0 Runner and kit

- **Owns** (2,354 lines): `tools/importers/kit/` `tools/importers/{canonical,example,index,manifest,nodejs,recording,run,types}.ts`
- **Needs merged first:** E6
- **Gate:** the `nodejs-schedule` recording replays to the same bytes as TypeScript, summary included.

### E11a Shared readers: sources, vendor text, rule helpers

- **Owns** (4,665 lines): `tools/metrics/` `tools/sources/{archive-reference,check-sources,source-date,source-independence}.ts` `tools/vendor-drift/{content,extract,locator}.ts` `tools/build/registry-shards.ts` `tools/rules/{lifecycle-declaration,rule-cases}.ts` `tools/docs/markdown.ts` `tools/release/{data-changelog,prepare}.ts` `tools/safety/{anomaly,budget,git}.ts` `tools/rule-checks/gates.ts` `tools/coverage/runtimes.ts` `tools/importers/{diff,html,readable,registry-text,vendor-lines}.ts`
- **Needs merged first:** E10.0
- **Gate:** the ported tests of these modules pass with unchanged inputs and expected values.
- **Split from the website:** the signed release and release log reader, from `tools/site-data/{release,releases}.ts`.

### E10a Importers: npm, PyPI, declarations

- **Owns** (6,125 lines): `tools/importers/{browser-extensions,compat-ranges,declared,declared-candidates,declared-index,declared-validate,javascript-compatibility,latest-runtime,npm,npm-cache,npm-candidates,pypi,pypi-candidates,pypi-http,pypi-inactive,pypi-requirements,pypi-yanked,python,python-compatibility,python-release-lines,runtime-support,security-md,support-policies}.ts` `tools/importers/selection/{helm-top,javascript-compatibility,npm-version-depth,pypi-top,pypi-yanked,python-compatibility}.ts` `tools/importers/selection/helm-top.json` `tools/importers/selection/javascript-compatibility.json` `tools/importers/selection/npm-version-depth.json` `tools/importers/selection/pypi-top.json` `tools/importers/selection/pypi-yanked.json` `tools/importers/selection/python-compatibility.json` `tools/coverage/{top-flags,top-lists}.ts`
- **Needs merged first:** E10.0, E11a
- **Gate:** every recording of its importers replays to the same draft registry, byte for byte.

### E10b Importers: language registries

- **Owns** (6,611 lines): `tools/importers/{android-1,cargo-yanked,cpp-1,dart-1,dotnet-1,dotnet-2,dotnet-candidates,go-1,go-2,go-mod,go-ranked,go-replacement,go-retract,hex-retirements,java-1,java-2,maven-candidates,nuget-audit,nuget-catalog,nuget-deprecation,nuget-version-history,osv,osv-candidates,osv-lines,packagist-list,php-1,php-2,php-candidates,ruby-1,rust-1,rust-2,rust-candidates,rustsec,swift-1}.ts` `tools/importers/selection/{cargo-yanked,go-top,nuget-top,nuget-version-history,packagist-top}.ts` `tools/importers/selection/maven-top.json` `tools/importers/selection/cargo-yanked.json` `tools/importers/selection/go-top.json` `tools/importers/selection/hex-retirements.json` `tools/importers/selection/nuget-top.json` `tools/importers/selection/nuget-version-history.json` `tools/importers/selection/packagist-top.json`
- **Needs merged first:** E10.0, E11a
- **Gate:** as E10a.

### E10c Importers: vendors, distributions, frameworks, compatibility

- **Owns** (8,231 lines): `tools/importers/{adopt,ai-models,alpine-branches,bioconductor-lifecycle,candidate-issues,database-driver-compatibility,debian-support-depth,dev-tools,disagreements,distro-packages,distros,endoflife,endoflife-candidates,frameworks,gpu-compatibility,kubernetes-compatibility,os-releases,overlap-policy,platform-sunsets,rhel-appstreams,ubuntu-esm-depth,vendor-page}.ts` `tools/importers/vendor-pages.json` `tools/importers/selection/{database-driver-compatibility,debian-support-depth,gpu-compatibility,kubernetes-compatibility,rhel-appstreams}.ts` `tools/importers/selection/distro-top.json` `tools/importers/selection/alpine-branches.json` `tools/importers/selection/bioconductor-lifecycle.json` `tools/importers/selection/database-driver-compatibility.json` `tools/importers/selection/debian-support-depth.json` `tools/importers/selection/gpu-compatibility.json` `tools/importers/selection/kubernetes-compatibility.json` `tools/importers/selection/rhel-appstreams.json` `tools/importers/selection/ubuntu-esm-depth.json`
- **Needs merged first:** E10.0, E11a
- **Gate:** as E10a.

### E10d Importers: containers, Kubernetes, clouds, databases

- **Owns** (7,035 lines): `tools/importers/{actions-archived,ci-images-1,cle,cle-parse,container,container-tag-history,container-tags,container-tags-capture,database-1,database-2,github-actions,github-actions-candidates,helm-deprecated,image-variants,jvm-images,jvm-vendors,kubernetes-1,kubernetes-2,kubernetes-gates,managed-calendars,managed-draft,repository-archived,runner-images,server-software,serverless-1,serverless-2,shell-1,terraform-1,terraform-2,terraform-3,terraform-schema,terraform-schema-diff}.ts` `tools/importers/cle-feeds.json` `tools/importers/container-lines.json` `tools/importers/terraform-providers.json` `tools/importers/selection/{actions-top,helm-publishers}.ts` `tools/importers/selection/official-image-tag-history.json` `tools/importers/selection/official-image-tags.json` `tools/importers/selection/official-images-policy.json` `tools/importers/selection/rubygems-archived.json` `tools/importers/selection/swiftpm-archived.json` `tools/importers/selection/runner-announcements.json` `tools/importers/selection/actions-top.json` `tools/importers/managed/calendars.json`
- **Needs merged first:** E10.0, E11a
- **Gate:** as E10a.
- **Split from the website:** the CLE schema check that `importers/cle-parse.ts` uses, from `tools/static-api/cle.ts`.

### E11b Evidence gates, and the five importers they form a cycle with

- **Owns** (6,695 lines): `tools/rule-checks/` `tools/purl/{generic-policy,purl-audit}.ts` `tools/sources/{archive-sources,archive-verify,refresh-evidence,refresh-retirement,transitions}.ts` `tools/rules/sha-tags.ts` `tools/safety/release-replay.ts` `tools/importers/{apple-submission-rules,hackage-deprecations,library-api-removals,promote,runtime-api-removals,web-api-removals}.ts` `tools/importers/selection/apple-submission-rules.json` `tools/importers/selection/hackage-deprecations.json` `tools/importers/selection/library-api-removals.json` `tools/importers/selection/runtime-api-removals.json` `tools/importers/selection/web-api-removals.json`
- **Needs merged first:** E10.0, E10a, E10b, E10c, E10d, E11a
- **Gate:** the same verdict as TypeScript on every rule and every known-bad fixture; its importers' recordings replay; a written recording has the same `claimPointers`.

### E10e Importers that run the gates, crawls, declarations

- **Owns** (7,611 lines): `tools/declared/` `tools/top-packages/` `tools/importers/{declared-discover,declared-drafts,declared-promote,declared-review,declared-run,freshness,lambda-consequences,line-states,managed-database-depth,managed-kubernetes-depth,manual-audit,maven-ranked,maven-relocations,npm-replacement,npm-version-depth,npm-versions,pr-body,registry-crawl,release-history,release-metadata,serverless-lifecycle,unmaintained}.ts` `tools/importers/acknowledged.json` `tools/importers/release-history-sources.json` `tools/importers/freshness.json` `tools/importers/selection/npm-top.ts` `tools/importers/selection/lambda-consequences.json` `tools/importers/selection/managed-database-depth.json` `tools/importers/selection/managed-kubernetes-depth.json` `tools/importers/selection/maven-relocations.json` `tools/importers/selection/npm-top.json` `tools/importers/selection/serverless-lifecycle.json` `tools/purl/purl-aliases-endoflife.ts` `tools/gap-discovery/apply.ts` `tools/release/build-dependency-graph.ts`
- **Needs merged first:** E10.0, E10a, E10b, E10c, E10d, E11a, E11b
- **Gate:** as E10a, and each gated run quarantines the same drafts.

### E11c Coverage, gaps, repository scan

- **Owns** (7,012 lines): `tools/coverage/` `tools/gap-discovery/` `tools/repo-scan/` `tools/ci-pins/` `tools/importers/pypi-audit.ts` `tools/rules/successors-audit.ts` `tools/contrib/{new-product-triage,new-rule-source}.ts` `tools/precision/verify-vendor.ts` `tools/coverage/pypi-inactive.ts`
- **Needs merged first:** E10.0, E10a, E10b, E10c, E10d, E10e, E11a, E11b
- **Gate:** the same reports as TypeScript from the same recorded inputs.

### E11d Precision, accuracy, contracts, pipeline, conformance

- **Owns** (7,108 lines): `tools/accuracy/` `tools/autopilot/` `tools/contracts/` `tools/pipeline/` `tools/precision/` `tools/predict/` `tools/schema-evolution/` `tools/spec/` `tools/conformance/` `tools/safety/{precision-gate,switches}.ts` `bench/fixtures/synthetic.ts` `tools/importers/switches.json`
- **Needs merged first:** E10.0, E10c, E10e, E11a, E11c
- **Gate:** the same pages, contract verdicts and conformance vectors, byte for byte.

### E11e Contributions, safety net, rule and source upkeep

- **Owns** (6,282 lines): `tools/contrib/` `tools/issue-to-rule/` `tools/rules/` `tools/safety/` `tools/source-heal/` `tools/sources/` `tools/vendor-drift/` `tools/purl/`
- **Needs merged first:** E10.0, E10a, E10b, E10c, E10d, E10e, E11a, E11b, E11c, E11d
- **Also:** fuzzing for the Rust parsers, and a size limit for the Rust binary. `fuzz/` and the TypeScript size tools
  wait for them, under [Delete instead of porting](#delete-instead-of-porting).
- **Gate:** the same verdict on every rule, on the known-bad fixtures and on the recorded pull requests.

### E12a Docs and reports

- **Owns** (1,633 lines): `tools/docs/` `tools/chokepoints/` `tools/ecosystem-report/`
- **Needs merged first:** E10e, E11a, E11d
- **Gate:** the docs pages, numbers and reports are identical to the TypeScript output for the same commit.
- **Split from the website:** the rule lookup and slugs `docs/tide-report.ts` uses, from `tools/site-data/{rules,slug}.ts`. The report's card is still drawn by the site builder's renderer (`--site-tools`), so that step changes with the builder.

### E12b Release, benchmarks, evals

- **Owns** (8,574 lines): `tools/tree-accuracy/` `tools/release/` `tools/scorecard/` `tools/workflows/` `tools/bench/` `tools/docs-examples/` `tools/build/` `bench/` `evals/`
- **Needs merged first:** E10a, E10e, E11a, E11d, E11e, E12a
- **Also:** a simple runner for the tests of the website tools that stay in TypeScript. `tools/testing/` waits for it,
  under [Delete instead of porting](#delete-instead-of-porting).
- **Gate:** release bundles, delta and changelog are identical to the TypeScript output for the same commit.
- **Split from the website:** the two files `data-release.yml` commits for the library, `--rule-routes-out` (from `tools/site-data/{slug,routes,public-rule-routes}.ts` and `slugs.lock.json`) and `--cutoff-module` (from `tools/site-data/cutoff.ts`). The Rust build embeds the first. The slugs must stay equal to the site's page addresses, so the gate compares both.

### Delete instead of porting

Approved by the maintainer on 2026-12-31. Nothing is deleted before E13, because `main` still runs the TypeScript.
4,572 lines in all. Three rows also wait for their replacement:

- `fuzz/` goes only after the Rust parsers have their own fuzzing (E11e).
- `tools/bench/{size,size-budget,bundle-size}.ts` go only after a size limit for the Rust binary exists (E11e).
- `tools/testing/` goes only after the remaining website tests have a simple runner (E12b).

| Files | Why | What else changes when they go |
| --- | --- | --- |
| `tools/build/{annotate-jsr-types,build-ecosystem-modules,pack-compact,pack-minify,pack-registry,verify-packed-archives}.ts` | only build the npm and JSR TypeScript package | `contrib/proof.ts` and `safety/importer.ts` drop their packing step |
| `tools/bench/{size,size-budget,bundle-size}.ts` | measure the npm tarball and the Worker bundle | `safety/importer.ts` loses its size gate; E11e needs a limit on the Rust binary or data instead |
| `tools/bench/{bench-compare,mcp-start-baseline,mcp-start-ci-check}.ts`, `bench/*.bench.ts`, `bench/{harness,run}.ts`, `bench/fixtures/scale.ts` | benchmark the TypeScript library and CLI | Rust benchmarks start from nothing |
| `bench/{dependency-graph,line-index}.ts` | one-off measurements behind two format decisions | none |
| `tools/testing/` | Node test runner, mutation and TypeScript CLI golden files | `cargo test` has no flaky-test history |
| `fuzz/` | fuzzes the TypeScript parsers | the Rust parsers need their own fuzzing |
| `tools/contracts/{api-audit,subpaths}.ts`, `tools/docs-examples/run-library.ts` | TypeScript API surface, npm exports and library examples | `contracts/snapshots.ts` and `docs-examples/check.ts` drop those parts |
| `tools/importers/kit/after-kit.ts` | accepted one migration, the importer kit | a paragraph in `docs/IMPORTERS.md` |
| `tools/importers/managed.ts` | previews one managed calendar; the runner does this | a command in `docs/IMPORTERS.md` |
| `tools/importers/scan-checkpoint.ts` | a one-line re-export for tests | none |
| `tools/purl/purl-migrate.ts` | the generic PURL migration is done | none |
| `tools/release/depth-review.ts` | rendered the 0.2.8 roadmap review | its acceptance key and `docs/depth-review.md` stay as written |
| `tools/release/measure-incremental-updates.ts` | one measurement, already recorded | its test goes with it |
| `tools/conformance/edge-inventory.ts`, `tools/workflows/inventory.ts`, `tools/contracts/extension-audit.ts` | manual one-off inventories | a line each in `conformance/README.md` and `CONTRIBUTING.md`, the `audit:extensions` script |

## Website: set aside

The website is not part of the rewrite, because the site builder will probably change. These files are neither ported
nor deleted. They stay in TypeScript, `deploy-site.yml` keeps deploying the site, and the static API addresses keep
answering.

- **Owns** (6,757 lines): `tools/site-data/` `tools/static-api/` `tools/cards/` `tools/docs/{declared-badge,docs-inventory}.ts` `tools/process/exec.ts`

A tool counts as part of the website when only the site uses what it makes. Tools that write Markdown pages committed
to the repository (accuracy, coverage, gaps, pipeline, tide report, `llms.txt`) are not: any site builder reads those.
`chokepoints/rank.ts` also feeds the ecosystem report, so it stays in E12a.

### Tools split between the site and the pipeline

The named mode stays in TypeScript for the site. The rest is ported by the package that owns the file.

| Tool | Stays for the site |
| --- | --- |
| `coverage/runtimes.ts`, `coverage/actions.ts` | `--write-docs`, which `deploy-site.yml` runs before the build |
| `docs/docs-numbers.ts` | `site` (`deploy-site.yml`, the site doctor in `ci.yml`) |
| `docs/docs-public.ts` | `--built`; the check of GitHub, npm and the homepage is ported |
| `safety/summary.ts` | `public` |
| `precision/page.ts` | `public` |
| `gap-discovery/page.ts` | the check of the published page it runs when called directly |
| `site-data/`, `static-api/cle.ts` | the reverse case: the parts named under E10d, E11a, E12a and E12b are ported |

`release/accept.ts` runs `static-api/smoke.ts`. The Rust version keeps running it with Node.

### TypeScript the site still needs after E13

The website tools and the site modes above import these files from outside the website. E13 keeps them, their tests and
a TypeScript build for them. It may first cut a split tool down to its site mode, which shortens this list:

`accuracy/{compare,ebb-side,fetch}.ts`; `chokepoints/rank.ts`; `coverage/{actions,runtimes}.ts`; `docs/{docs-numbers,docs-public,markdown}.ts`; `gap-discovery/page.ts`; `importers/{canonical,declared-index,endoflife-candidates,endoflife,line-states,npm-candidates,npm,nuget-deprecation,pypi-candidates,pypi-inactive,pypi-requirements,pypi,registry-crawl,registry-text,types}.ts`; `importers/kit/{cache,http}.ts`; `metrics/header.ts`; `precision/{page,report,route,sample,verify-frameworks,verify-lines,verify-manual,verify-models,verify-registry,verify-scattered,verify-vendor}.ts`; `process/exec.ts`; `release/build-dependency-graph.ts`; `rules/rule-cases.ts`; `safety/{accuracy,git,precision-gate,summary}.ts`; `top-packages/{build,dumps,sources}.ts`.

### Imports from `src/`

Everything those files import from `src/`, checked against the published `@velella/ebb` 0.3.4.

Exported, so only the import path changes:

| Import from | Names |
| --- | --- |
| `@velella/ebb` | `DependencyGraph`, `DependencyPathStep`, `DependencyRelease`, `EvidenceSource`, `LifecycleEvent`, `LineIndex`, `Provenance`, `RegistryV2Rule`, `ReleaseLine`, `ReleaseLineState`, `ReplacementItem`, `RuntimeSupport`, `TreeAtDateNode`, `UnmaintainedEvidence`, `createEbb`, `oldLineIntroducers`, `openDependencyGraph`, `openLineIndex`, `recent`, `resolveTreeAtDate`, `rulesFor`, `sourcesOf`, `supportedVersions`, `toICal`, `upcoming` |
| `@velella/ebb/browser` | `BUNDLED_ECOSYSTEMS`, `DEFAULT_STATIC_API_BASE_URL`, `purlToApiPath` |
| `@velella/ebb/compat` | `CompatibilityTable`, `ImageVariantTable`, `baseImageOf`, `createCompatibilityReader`, `resolveEvidence`, `supports` |
| `@velella/ebb/data` | `BUNDLED_ECOSYSTEMS`, `VerifiedDataBundle`, `compareBundleVersions`, `configureActiveData`, `defaultCacheDirectory`, `getActiveDataSync`, `reviewedThrough`, `routeIdsDigest`, `verify`, `verifyArtifactSignature` |
| `@velella/ebb/data/load` | `purlToEcosystems` |
| `@velella/ebb/domain` | `MigrationGuidance` |
| `@velella/ebb/forecast` | `EolPrediction`, `PredictionTable`, `addDays`, `addMonths`, `isDatedEnd` |
| `@velella/ebb/purl` | `PurlError`, `VersConstraint`, `VersError`, `createCanonicalAliases`, `formatPurl`, `formatVers`, `normalizePurl`, `parsePurl`, `parseVers`, `pep440Scheme`, `purlIdentity`, `validateVersVersions`, `versContains`, `versionScheme` |
| `@velella/ebb/registry` | `DEFAULT_MAX_REVIEW_AGE_DAYS`, `RegistryV2`, `deadlineForVersion`, `isBrowserSymbolRule`, `isComponentRule`, `isIsoDate`, `isRegistryFile`, `isSourceUsageRule`, `registryV2Issues`, `validateRegistryV2` |
| `@velella/ebb/sbom` | `exportCle`, `readSbom` |

**Not exported** (28 names):

| Module | Names | Used by |
| --- | --- | --- |
| `src/check-core.ts` | `normalizeVersionInput` | `site-data/explorer.ts` |
| `src/confidence.ts` | `confidenceOf` | `static-api/generate.ts` |
| `src/data-release-log.ts` | `ReleaseLogEntry`, `verifyReleaseLog` | `site-data/pages.ts`, `site-data/releases.ts`, `static-api/generate.ts` |
| `src/data-update/runtime-support.ts` | `checkRuntimeSupport` | `site-data/pages.ts` |
| `src/data-update/unmaintained.ts` | `visibleUnmaintained` | `site-data/pages.ts` |
| `src/data-update/unpatched.ts` | `unpatchedAfterEol` | `site-data/pages.ts` |
| `src/dependency-graph.ts` | `dependencyGraphLimits`, `isDependencyHistory`, `isDependencyRecord` | `release/build-dependency-graph.ts` |
| `src/dependency-tree.ts` | `dependencyPurl` | `site-data/xray/badges.ts` |
| `src/export/ical.ts` | `latestReview` | `static-api/calendar.ts` |
| `src/line-states.ts` | `releaseLineOf` | `importers/line-states.ts`, `importers/registry-crawl.ts`, `release/build-dependency-graph.ts`, `site-data/time-slider/model.ts`, `site-data/xray/build.ts` |
| `src/purl-alias.ts` | `genericRuleAlias`, `registeredRuleAlias` | `rules/rule-cases.ts`, `site-data/pages.ts`, `site-data/slug.ts` |
| `src/release-history.ts` | `releaseHistoryFor` | `site-data/version-picker.ts` |
| `src/rule-versions.ts` | `releaseLineFromVers`, `ruleCoversLineRange` | `accuracy/ebb-side.ts`, `coverage/runtimes.ts`, `site-data/pages.ts`, `static-api/cards.ts`, `static-api/eoldate.ts` |
| `src/site-routes.ts` | `PackedRoutes`, `deriveRuleSlug` | `site-data/pack-routes.ts`, `site-data/routes.ts`, `site-data/slug.ts` |
| `src/support-context.ts` | `SupportContextData` | `importers/types.ts` |
| `src/validate/declaration.ts` | `Declaration`, `manifestComponent`, `milestoneNames` | `importers/declared-index.ts`, `static-api/declared-badge.ts` |
| `src/vers/index.ts` | `getCompiledVers` | `accuracy/ebb-side.ts` |
| `src/vers/semver.ts` | `compareStrictSemver`, `isValidStrictSemver` | `chokepoints/rank.ts`, `importers/npm.ts` |
| `src/version.ts` | `VERSION` | `static-api/openapi.ts` |

Other ties to `src/` that are not imports:

- `deploy-site.yml` regenerates `src/mcp/resources/cutoff-data.ts`, rebuilds, and runs tests that compare the site
  with the MCP server built from `src/`.
- `site-data/pack-routes.ts` writes `src/public-rule-routes.json` for the TypeScript package build. It has no use after
  E13.
- `crates/ebb/build.rs` reads `tools/site-data/public-rule-routes.ts`. That file stays where it is.
- `static-api/openapi.ts` publishes `VERSION`, which becomes the version of the 0.3.x package.

## Cutover

### E13 Cutover

- Before anything is deleted, create a `0.3.x` branch that can still build, test and publish `@velella/ebb` 0.3.x
  patches.
- Then the website tools switch to the published `@velella/ebb` 0.3.x package, under [Website: set aside](#website-set-aside).
  The names listed there as not exported need a 0.3.x release that exports them, or a copy under `tools/`. Do this while
  `src/` still exists, and deploy the site once from the switched tools.
- Remove the TypeScript except what the website needs and what still waits under [Delete instead of porting](#delete-instead-of-porting), move `latest` to the Rust build in a major version, update the docs and `AGENTS.md`.
- **Gate:** every gate above is green on the release commit. Offing stays on `@velella/ebb` 0.3.x, so the cutover does not wait for it.
- **Needs:** the maintainer's explicit go-ahead.

`examples/` stays in the language each example demonstrates.
