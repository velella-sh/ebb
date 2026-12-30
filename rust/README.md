# Rust port

The plan is `records/rust-migration/ebb.md`. The library and the `ebb` binary are in `crates/ebb`; module paths mirror
`src/`. A stub's doc comment holds the TypeScript signature. The package that owns a file replaces the stub and may
refine its signatures; types TypeScript defines next to the functions are `serde_json::Value` until then. Keep the
`pub mod` lines a file declares.

```bash
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
```

## Approved crates

`chrono`, `fancy-regex`, `flate2`, `indexmap`, `regex`, `serde`, `serde_json`, `sha2`, `ureq`, and `sigstore-verify`
(package E2 checks it against `conformance/fixtures/distribution/` before relying on it). Adding one to `Cargo.toml`,
or any crate not listed, is its own pull request.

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
