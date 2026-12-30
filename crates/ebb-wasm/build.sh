#!/bin/sh
# Builds js/ebb.wasm. Needs `rustup target add wasm32-unknown-unknown`.
set -eu
cd "$(dirname "$0")"
cargo build --profile wasm --locked --target wasm32-unknown-unknown -p velella-ebb-wasm
cp "${CARGO_TARGET_DIR:-../../target}/wasm32-unknown-unknown/wasm/velella_ebb_wasm.wasm" js/ebb.wasm
