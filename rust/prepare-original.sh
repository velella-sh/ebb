#!/bin/sh
# Builds the TypeScript CLI that `rust/app-cases/` was recorded from into rust/.original/.
# The commit pins both the code and the data set. To move the pin, change it here and re-record.
set -eu
pin=fc0c17b0c
root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/rust/.original"
rm -rf "$out"
mkdir -p "$out"
git -C "$root" archive "$pin" | tar -x -C "$out"
cd "$out"
npm ci --ignore-scripts --prefer-offline --no-audit --no-fund
npm run build
