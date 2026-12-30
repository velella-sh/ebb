#!/bin/sh
# Records rust/app-cases/ from the pinned TypeScript CLI. RUST_ANYTHING is the 6.5.0 binary.
set -eu
cd "$(dirname "$0")/.."
: "${RUST_ANYTHING:=rust-anything}"
sh rust/prepare-original.sh
node rust/cases.mjs > rust/.original/inputs.jsonl
rm -rf rust/app-cases
# The documentation examples rust-anything collects run too: keep them offline and out of the user's cache,
# then drop them. They have no pinned environment, and rust/cases.mjs covers the same commands.
EBB_OFFLINE=1 EBB_DATA_DIR=cache EBB_DATA_MAX_AGE_DAYS=100000 TZ=UTC RUST_ANYTHING_ALLOW_DROPPED=1 \
  "$RUST_ANYTHING" app record . --sandbox --inputs rust/.original/inputs.jsonl --no-traps \
  --fresh rust/fixtures --timeout 60 \
  --normalize 'age="ageDays": ?\d+' \
  --normalize 'agetext=Data age:\s+\d+ days|\*\*Age:\*\* \d+ days|\d+d old' \
  --normalize 'staleage=Data is \d+ days old' \
  --normalize 'agemetric=ebb_data_age_seconds \d+' \
  --normalize 'fetched="fetchedAt": "[^"]+"|Date fetched:\s+\S+' \
  -- node rust/.original/dist/src/bin.js
rm -rf rust/app-cases/example-*
node rust/drop-examples.cjs
