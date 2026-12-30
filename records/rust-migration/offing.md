# Offing in Rust: work packages

Decision (2026-12-30): all Offing logic moves to Rust and ships as npm `@velella/offing` and crate `offing`. TypeScript stays on the npm `latest` tag until package O15.

One agent takes one package. Paths under **Owns** are relative to `src/` in `velella-sh/offing` unless they start with another top-level folder. Ownership covers every TypeScript file under `src/` and `tools/` at `21f5546d` on `origin/main`. A file added later belongs to the package that owns its folder or its main caller.

## Baseline

The port starts from Offing 0.1.9, released on 2026-12-30, not from a moving `main`. TypeScript is frozen until the rewrite is done. O0 records the behavior of that release, and every package ports from its tag.

Baseline: tag `v0.1.9`, commit `52da4272b3bb7ca75d0ce2c981af70c2c40c07d2`. Every file under `src/` and `tools/` at the tag has one owner below. Since `21f5546d`, only the version and a package size limit changed there.

An urgent TypeScript fix during the freeze needs its own patch release, a new recording for the cases it changes, and the same fix in the Rust package that owns the file.

## Order

The order follows the runtime imports at `21f5546d`. A package may start early against the stub signatures from O2, but it merges only after the packages before it.

| Step | Packages | Needs merged first |
| --- | --- | --- |
| 1 | O0, O1 | nothing; neither needs Ebb in Rust |
| 2 | O2 | O0 and Ebb E3 |
| 3 | O5 | O2 |
| 4 | O3, O4 | O5 |
| 5 | O6 | O3, O4 and Ebb E4, E5 |
| 6 | O7 | O6 |
| 7 | O8 | O7, and O1 for YAML editing |
| 8 | O9 | O8 |
| 9 | O10, O13 | O9; `action-autopilot.ts` and `action-rescue.ts` in O13 also need O10 |
| 10 | O12, then O11 | O10 and O13 |
| 11 | O14 | O11; its release pipeline can start after O2 |
| 12 | O15 | everything else |

Until `velella-ebb` is on crates.io, depend on it by git revision.

A file named in one package overrides a folder named in another. For example, O9 owns `campaign/select.ts` and O10 owns the rest of `campaign/`.

## Rules for every agent

1. Work in your own git worktree and branch, `rust-<package>-<topic>`, cut from the latest `origin/main`. The main checkout holds someone's uncommitted work on `feat/1728-cli-i18n-rest`: do not touch it.
2. Follow Offing's `AGENTS.md`: a fragment in `changes/`, no edits to `CHANGELOG.md` or generated files, and a `## Workflow changes` section when a workflow changes. One package per pull request. Do not merge it yourself.
3. Write only the Rust modules for the files you own, plus their tests. The TypeScript you port from is read-only.
4. `Cargo.toml`, `Cargo.lock`, `lib.rs` and `types/` belong to O2. If you need a dependency or a shared type changed, make that a separate, small pull request first.
5. Same output bytes, exit codes, error codes and ordering as TypeScript. Copy bugs and list them in the pull request.
6. Port the tests for your modules with their inputs and expected values unchanged.
7. Port from the baseline tag and state it in the pull request. Before asking for review, check `git diff <tag>..origin/main -- <your files>` and report any change.
8. Repository contents are untrusted input. Never run them. Scans never use the network.
9. Do not publish, tag or change npm or crates.io settings.

Every package passes this gate, plus its own:

```bash
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
npm run check
```

## Packages

### O0 Recording

- **Owns:** no source files. Adds recorded cases only.
- **Builds:** `rust-anything app record` cases (6.5.0) for every command, using the example repositories and test fixtures. Uses `--fresh` for commands that write files, so written and removed files are compared too.
- **Gate:** the TypeScript CLI passes `app replay` against its own recording twice, with a changed clock.

#### First pull request: CI

Open this on its own before recording. It touches `.github/workflows/` and the tests for them, and needs the `## Workflow changes` section.

Measured on 2026-12-30, over 13 successful pull request runs and 7 runs on `main`:

| What | Measured |
| --- | --- |
| macOS job on `main` | 6 of 7 runs cancelled after 900 to 1,038 s without a runner; the seventh waited 484 s and ran 683 s |
| Windows job on `main` | one stop at the 20-minute limit and one failure in `npm run check` in the same 7 runs |
| Coverage shards on pull requests | 256 to 302 s median, then 93 s to merge them |
| `check` shard 0, Windows, `hook-latency` on pull requests | 184 s, 208 s, 52 s median |
| Queue for a Linux runner on pull requests | 2 to 11 s median |

`main` is red mostly because macOS runners never arrive, not because the code is broken. At the time of measuring, two macOS jobs were waiting and none was running in the 12 most recently pushed repositories. So the shortage is GitHub's capacity, not only our own use. Asking for fewer macOS jobs helps, but nothing that blocks a merge may depend on one.

The TypeScript source is frozen after 0.1.9. Do not tune its suites: skip them when only Rust changes.

1. **Take `macos-latest` out of `check-cross-os` on pushes to `main`.** Run it nightly and in the release. The release keeps requiring it.
2. **Windows is green at the baseline.** It passed on the release commit `9bb39b4f` and on its parent `3eb9adc7`, where Linux and macOS passed too. The only failed job on the release commit was `hook-latency`, a timing check that took 221 s against a 52 s median. Find out whether the runner was slow or the budget is too tight, and do not let it block Rust-only pull requests.
3. **Add `rust_only` to the existing `changes` job:** `crates/**`, `rust/**`, `Cargo.toml`, `Cargo.lock` and `rust-toolchain.toml`. For those, skip `check`, `coverage-record`, `coverage-pr`, `hook-latency` and `check-cross-os`. Keep the generated-file check. Unknown paths and errors run everything. `ci-ok` accepts only the skips that the classifier asked for.
4. **Add the Rust jobs in the shape Ebb uses:** Linux for `fmt`, `clippy`, `test` and the macOS `cargo check`, Windows for `test`, macOS nightly and on release. Skip them when no Rust path changed.
5. **Halve the release's first-minute macOS jobs.** `first-minute.yml` runs macOS on Node 22 and 24. Keep one there and both on Linux.
6. **Correct the merge queue comment.** `ci.yml` says the merge queue is the landing proof, but its last run was on 2026-11-16. Until it is used again, `main` is the only place the full suite runs.
7. **Record on Linux only.** The O0 recording needs no macOS runner and no browser.

- **CI gate:** a Rust-only pull request starts no macOS, coverage or TypeScript test job, and its longest job runs under 3 minutes. A TypeScript change still runs everything it runs today, except macOS. `main` is green twice in a row. Put links to these runs in the pull request.

### O1 Risk check

- **Owns:** no source files. Prototypes stay out of the product.
- **Answers, with evidence:**
  1. Does `yaml-edit` keep comments and layout on every YAML file that `fix` changes in the test suite? If not, what does?
  2. Do the native tree-sitter crates give the same matches as `usage/vendor/tree-sitter/` on the usage fixtures?
  3. How do `commands/`, `agent-hooks/` and `action-auto-merge.ts` work without computed imports? rust-anything marks them blocked.
  4. Do `node-semver`, `jsonc-parser` and `toml_edit` match the npm packages on the inputs in the tests?
- **Gate:** a short decision record for each question, with the failing inputs listed.

### O2 Foundation

- **Owns:** `domain.ts` `errors.ts` `offing-error.ts` `required.ts` `version.ts` `file-system.ts` `node-file-system.ts` `paths.ts` `cache-paths.ts` `package-files.ts` `parse-registry.ts` `bundled-assets.ts` `data-text.ts` `ebb-data.ts` `jsonc.ts` `i18n.ts` `i18n/` `config.ts` `config-validate.ts` `config-action.ts` `pull-request-limits.ts` `autopilot/limits/` `engine/` `verdict.ts` `detector-inputs.ts` `rule-finding.ts` `rule-resources.ts` `lifecycle-event.ts` `runtime-identity.ts` `runtime-lines.ts` `runtime-pin.ts` `kube-release.ts` `kube-target.ts` `detectors/kubernetes/parse-helm.ts` `version-files/` `version-ceiling.ts` `workspaces.ts` `monorepo.ts` `fixture-names.ts` `source-files.ts` `scan-cache.ts` `osv-advisories.ts` `paid-support.ts` `forecast-version.ts` `usage-log.ts` `usage/memory-guard.ts` `self-hosted-labels.ts` `detectors/github-actions-runners.ts` `detectors/java/jdk-version.ts` `detectors/rust/toml-lines.ts` `detectors/go/parse-go-mod.ts` `detectors/go/parse-go-work.ts` `detectors/json-lines.ts` `detectors/read-optional.ts` `cooldown.ts` `github-api-values.ts` `mermaid.ts` `agent-instructions.ts` `agent-pr.ts` `agent-drivers/result.ts` `plan-touch-set.ts` `fix-hint.ts` `detectors/github-actions-matrix.ts` `detectors/kubernetes/api-version.ts` `mcp/limit.ts` `mcp/output-schema.ts` `reporters/shared.ts` `mcp/tool-names.ts`
- **Builds:** `crates/offing` (library and `offing` binary), shared types, a stub module with public signatures for every later package, a Rust CI job.
- **Gate:** configuration, workspace, version-file and parser tests pass. The workspace builds on Linux, macOS and Windows.

### O3 Detectors: languages

- **Owns:** `detectors/npm/` `detectors/deno/` `detectors/python/` `detectors/java/` `detectors/scala/` `detectors/android/` `detectors/ruby/` `detectors/php/` `detectors/go/` `detectors/rust/` `detectors/dotnet/` `detectors/elixir/` `detectors/dart/` `detectors/swift/` `detectors/cpp/` `detectors/browser-extensions.ts` `detectors/browser-extensions/` `detectors/game-engines.ts` `detectors/game-engines/` `detectors/more-languages.ts` `detectors/more-languages/` `detectors/declaration-detector.ts`
- **Gate:** the detector fixtures give identical findings, with the same files, lines and evidence.

### O4 Detectors: infrastructure

- **Owns:** `detectors/container/` `detectors/ci-images/` `detectors/kubernetes/` `detectors/terraform/` `detectors/serverless/` `detectors/database/` `detectors/shell/` `detectors/github-actions*.ts` `detectors/nix-bazel.ts` `detectors/nix-bazel/` `lineage/`
- **Gate:** as O3.

### O5 Scan engine and source usage

- **Owns:** `sdk.ts` `usage/` `source-usage.ts` `engine/detect.ts` `engine/index.ts`
- **Needs:** answer 2 from O1.
- **Gate:** usage results match for every language fixture, including non-ASCII files. The engine sorts a stub detector's findings as TypeScript does.

### O6 Scan and reports

- **Owns:** `detectors/index.ts` `scan-builtins.ts` `scan-request.ts` `scan-selectors.ts` `image-scan/` `inventory/` `sbom/` `sbom-scan.ts` `cle-ingest.ts` `cli-artifact-scan.ts` `exposure.ts` `check-dependency.ts` `check-dependency-types.ts` `check-snippet.ts` `snippet-runtime.ts` `baseline.ts` `diff.ts` `policy.ts` `codeowners.ts` `reporters/` `reporters.ts` `forecast.ts` `forecast-core.ts` `forecast-ics.ts` `forecast-svg.ts` `forecast-timeline.ts` `predicted/` `ci-map.ts` `treemap.ts` `badge.ts` `action-tree.ts` `status-file.ts` `export/` `release-manifest.ts` `verify-release.ts` `snippet-symbols.ts` `compat-check/` `drift/` `effort.ts` `merge-confidence.ts` `public-receipts.ts` `verify-result.ts` `fleet-policy/` `infra-compat/`
- **Note:** `action-tree.ts` calls `fix/action-inputs.ts` from O8. Keep that one call stubbed until O8 merges.
- **Gate:** `offing scan` replays with zero mismatches in every report format, apart from cases that reach the stub. Reports still validate against `schemas/`. This is the first usable Offing alpha.

### O7 Upgrades and planning

- **Owns:** `upgrade/` `recommend.ts` `plan.ts` `plan-build.ts` `plan-render.ts` `plan-upgrade.ts` `plan-waves.ts` `what-if/` `migration-packet.ts` `migration-prompt.ts` `upgrade-completeness/actions.ts` `upgrade-completeness/runtimes.ts` `upgrade-completeness/scope.ts` `job-deadlines.ts` `workflow-version-consistency/` `stack-context.ts` `stack-context-local.ts` `forecast-tool.ts` `forecast-tool-types.ts` `forecast-tool/` `release-gate/` `rollup.ts` `attestation/` `actions-lockfile/edges.ts` `actions-lockfile/resolve.ts` `actions-lockfile/reader.ts`
- **Gate:** the lockfile fixtures give the same plans and upgrade paths.

### O8 Fixes, codemods and proof

- **Owns:** `fix/` `fix-show.ts` `fix-outcome-verification/` `migrate/` `test-runners/` `receipt.ts` `receipt-markdown.ts` `patch-review/` `upgrade/direct.ts` `what-if/effort.ts` `what-if/index.ts` `what-if/fleet.ts` `what-if/render.ts` `agent-drivers/` `autopilot/state.ts` `autopilot/worktree.ts` `proof/`
- **Needs:** answer 1 from O1. This is the riskiest package: it rewrites users' files.
- **Gate:** every fix and codemod fixture gives a byte-identical patch. Comments, indentation and line endings survive. A failed fix leaves the file untouched. The O6 stub is gone.

### O9 CI checks and fleet

- **Owns:** `ci-gate/` `ci-adoption/` `ci-incremental-review/` `adoption-kit/` `merge-result-review/` `required-check-readiness/` `why-red.ts` `actions-lockfile/` `upgrade-completeness/` `support-matrix-verification/` `dependency-bot-companion/` `github-action/` `action-tracking-issue.ts` `pr-comment.ts` `forge.ts` `action-io.ts` `github-action.ts` `action-fix-pr.ts` `upgrade/publish.ts` `fix-pr-body.ts` `migration-evidence-review/` `fleet/` `fleet-forecast/` `campaign/select.ts` `action-auto-merge.ts` `fleet-policy/remote.ts` `campaign/document.ts`
- **Needs:** answer 3 from O1 for `action-auto-merge.ts`.
- **Gate:** the CI, adoption and fleet tests pass against recorded GitHub and GitLab replies.

### O10 Campaigns and autopilot

- **Owns:** `campaign/` `campaign-board/` `org-dashboard/` `autopilot/` `policy-replay/` `actions-rescue.ts` `watch.ts` `watch-board.ts` `init-personal.ts` `init-hooks.ts` `runtime-upgrade-pr.ts`
- **Gate:** recorded campaign and autopilot runs give the same state files and proofs.

### O11 CLI, guard and agent setup

- **Owns:** `cli.ts` `cli-main.ts` `cli-args.ts` `commands/` `completions.ts` `guard.ts` `guard-parse.ts` `agent-hooks/` `agent-memory/` `answer-check/` `instruction-audit/` `session-report/` `init.ts` `init-agents.ts` `setup.ts` `onboarding.ts` `onboarding/` `doctor.ts` `demo.ts` `tui.ts` `prompt-segment.ts` `report-issue.ts` `rule-test.ts` `ci-templates.ts` `renovate-preset.ts` `dependabot-config.ts`
- **Needs:** answer 3 from O1 for `commands/` and `agent-hooks/`.
- **Gate:** `rust-anything app replay . --build target/release/offing` has zero mismatches, written files included. The binary never starts Node, except for package managers the user asked to run.

### O12 MCP and editor server

- **Owns:** `mcp.ts` `mcp-server.ts` `mcp-http.ts` `mcp/` `lsp.ts` `lsp/` `capabilities.ts` `capabilities/` `conformance/` `index.ts` `agent-tools.ts` `agent-guard.ts` `agent-guard-request.ts`
- **Gate:** recorded MCP and LSP sessions give the same replies for every tool and request.

### O13 GitHub Action

- **Owns:** `action.ts` `action-*.ts`
- **Gate:** the Action tests pass against recorded GitHub API replies. Token scopes do not grow. The published Action runs the binary.

### O14 Release, plugins and tools

- **Owns:** `tools/` except the [website tools](#website-set-aside), `plugins/` `integrations/` `.github/workflows/rust-release.yml`
- **Builds:** the same pipeline as Ebb E8 with Offing's names, one npm package per platform. Moves plugins and integrations to the binary.
- **Gate:** a dry run installs the packed npm package and crate on Linux, macOS and Windows. Alphas can only go to the npm `next` tag. Publishing waits for the maintainer.

## Website: set aside

The website is not part of the rewrite, because the site builder will probably change. These files are neither ported
nor deleted. They stay in TypeScript, and `pages.yml` keeps deploying the site. They belong to no package. Product
features are not affected: `org-dashboard`, the treemap, the badge and every report the CLI writes stay in scope.

- **Owns:** `tools/{build-dashboard-data,dashboard-accuracy,build-forecast-island,build-campaign-demo,build-sitemap,site-urls,check-site-visual,build-llms-full}.ts` `tools/state-of-eol/report.ts` `tools/launch-readiness/site.ts`

Split between the site and the rest:

| Tool | Stays for the site | Ported in O14 |
| --- | --- | --- |
| `tools/coverage-matrix.ts` | `--site` | the committed tables and `--check` |
| `tools/state-of-eol/` | `report.ts`, which writes the site's collections | the scan, capture and archive |
| `tools/launch-readiness.ts` | the sitemap check in `launch-readiness/site.ts` | the rest of the report |
| `tools/check-generated-files.ts` | nothing | all of it; it takes the campaign demo file names from `build-campaign-demo.ts` |

The site tools also import files outside this list: `tools/state-of-eol/`, `tools/launch-readiness/evidence.ts`,
`tools/coverage-matrix.ts` and `benchmarks/`, including `benchmarks/{comparison,fix-evals}/site.ts`, which only serve
the site. O15 keeps what they import, and a TypeScript build for it.

Imports from `src/`, checked against the published `@velella/offing` 0.1.9. **None of these is exported:**

| Module | Names | Used by |
| --- | --- | --- |
| `src/campaign-board/model.ts` | `campaignBoard` | `build-campaign-demo.ts` |
| `src/campaign/document.ts` | `readCampaignState` | `build-campaign-demo.ts` |
| `src/forecast-tool/data.ts` | `forecastDataRelease`, `verifyBundle` | `build-forecast-island.ts` |

`build-forecast-island.ts` also bundles `src/forecast-tool.ts`, which is published as `@velella/offing/forecast-tool`.
The benchmark modules have their own imports from `src/`; check them when O15 starts.

## Cutover

### O15 Cutover

- First, the website tools switch to the published `@velella/offing` 0.1.x package. The names listed as not exported
  under [Website: set aside](#website-set-aside) need a release that exports them, or a copy under `tools/`.
- Remove the TypeScript except what the website needs, move `latest` to the Rust build in a major version, update the docs and `AGENTS.md`.
- **Gate:** every gate above is green on the release commit.
- **Needs:** the maintainer's explicit go-ahead.

`extensions/vscode` and `integrations/backstage` plug into JavaScript hosts, so a thin JavaScript or TypeScript layer stays there. Their logic moves to the binary.
