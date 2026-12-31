# Rust port

The plan is `records/rust-migration/ebb.md`. The library and the `ebb` binary are in `crates/ebb`; module paths mirror
`src/`. A stub's doc comment holds the TypeScript signature. The package that owns a file replaces the stub and may
refine its signatures; types TypeScript defines next to the functions are `serde_json::Value` until then. Keep the
`pub mod` lines a file declares.

The maintainer tools are in `crates/ebb-tools`, which is never published: `cargo run -p ebb-tools -- import --list`.
Workflows still run the TypeScript tools.

```bash
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
```

The default `update` feature holds the HTTP client and signature verification (`ureq`, `sigstore-verify`). Without it
the check engine builds with no C code, and refuses downloaded data it cannot verify.

## WebAssembly

`crates/ebb-wasm` is `check`, `checkAll` and `rulesFor` for browsers and Workers, with a JSON boundary and hand-written
glue in `js/`, so it needs no binding generator. `MIGRATION.md` lists what happens to the other exports.

```bash
rustup target add wasm32-unknown-unknown
sh crates/ebb-wasm/build.sh
npm run build && node --test crates/ebb-wasm/test/wasm.test.mjs
```

On 2026-12-31, `ebb.wasm` with its data was 2,088,376 bytes: 1,280,592 gzipped, 1,172,537 with Brotli. With the data
left out it was 1,205,155, 420,437 and 318,238. The TypeScript browser entry, minified by esbuild, was 13,812,973,
764,464 and 487,657 with the data. The data is gzipped inside the module, so transport compression gains little on it.

To stay small, this target embeds only what the three functions read, builds the verdict index from the registry at run
time, and takes `regex` without its speed engines (but the backtracker) and without most Unicode tables. A pattern that
needs one of those tables, such as `\p{L}`, fails only when it is compiled.

## Approved crates

`chrono`, `fancy-regex`, `flate2`, `indexmap`, `regex`, `serde`, `serde_json`, `sha2`, `ureq`, and `sigstore-verify`
(package E2 checks it against `conformance/fixtures/distribution/` before relying on it), and, in `ebb-tools` only,
`yaml-rust2` (the YAML 1.2 files the importers read). Adding one to `Cargo.toml`, or any crate not listed, is its own
pull request.

`node rust/record-e11a.mjs` (after `npm run build`) records what the TypeScript modules of E11a answer in their own
tests, for `crates/ebb-tools/tests/e11a.rs`. `node rust/record-e10d.mjs` does the same for E10d and
`crates/ebb-tools/tests/e10d.rs`.

## CLI recording

`app-cases/` holds the TypeScript CLI as recorded by rust-anything 6.5.0 (`cargo install rust-anything@6.5.0`).
`record.sh` writes it; `cases.mjs` lists the cases; `fixtures/` holds the files they read.

```bash
sh rust/prepare-original.sh
rust-anything app replay .
rust-anything app replay . --build "node --import $PWD/rust/later.mjs $PWD/rust/.original/dist/src/bin.js"
```

The code and data are pinned to the commit in `prepare-original.sh`. A Rust build replayed against this recording must
embed the registry of that commit (`rust/.original/registry/`). `--data-status` ages are normalized.

Not recorded: the stale-data warning (it follows the real clock; port its unit test), and a data update that changes
the active data (every published bundle is older than the bundled data).

## MCP session

`rust/record-e7.mjs` records a stdio session with the TypeScript MCP server for `tests/e7_session.rs`, and writes
`crates/ebb/src/mcp/definitions.json` (the answers to `tools/list` and `resources/list`). Run it again when a tool, its
schema or its description changes. The transport is hand-written, like the TypeScript one: an MCP crate would add an
async runtime and answer the protocol's edge cases its own way.

```bash
npm run build && node rust/record-e7.mjs
node rust/record-e7.mjs --full --fuzz 1500 --seed 3 --out /tmp/e7.jsonl
EBB_E7_CASES=/tmp/e7.jsonl cargo test --release --test e7_session replays
```

## Release

`.github/workflows/rust-release.yml` publishes a `rust-v<version>` tag on `main`: the GitHub Release with checksums, npm
(`@velella/ebb` under `next`, plus one package per platform) and the `velella-ebb` crate. Only prereleases pass until
package E13, so npm `latest` stays TypeScript. Run it by hand for a dry run, which builds, packs and installs on Linux,
macOS and Windows and publishes nothing. Each job can be re-run alone; the macOS build is `build (macOS)`.

`release.yml` moves npm `next` to each stable TypeScript release, so an alpha stays on `next` only until then.

### Before the first tag

Once, by the maintainer. Run the workflow by hand on `main` with version `0.4.0-alpha.0` and download its
`release-files` and `crate-source` artifacts.

1. npm: publish the seven platform packages, which creates their names. Leave `velella-ebb-0.4.0-alpha.0.tgz` alone.

   ```bash
   for file in velella-ebb-{linux,darwin,win32}-*.tgz; do npm publish "./$file" --access public --tag next; done
   ```

2. crates.io: sign in with GitHub, verify the email address, and publish once with an API token.

   ```bash
   cd velella-ebb-0.4.0-alpha.0 && rm -f Cargo.toml.orig .cargo_vcs_info.json && cargo publish --no-verify
   ```

   Then add trusted publishing under the crate's settings and revoke the token.
3. npm: on each of the eight packages, add a GitHub Actions trusted publisher and allow `npm publish`. On
   `@velella/ebb` add a second one; keep the one for `release.yml`.
4. GitHub: create the `rust-release` environment. Add required reviewers if a tag alone should not publish.

Every trusted publisher uses owner `velella-sh`, repository `ebb`, workflow `rust-release.yml`, environment
`rust-release`. npm drops a new one that has not published within two days, so tag `rust-v0.4.0-alpha.1` soon after.
