#!/usr/bin/env bash
# Install and verify the report's pinned inputs in a dedicated directory.
set -euo pipefail

tool_dir=${1:?Usage: prepare.sh <absolute tool directory> [lock file | --fixture-tools-only]}
lock=${2:-$(dirname "$0")/syft.lock.json}
fixtures=false
if [ "$lock" = "--fixture-tools-only" ]; then
  fixtures=true
  lock=$(dirname "$0")/syft.lock.json
fi
case "$tool_dir" in /*) ;; *) echo "Use an absolute tool directory." >&2; exit 2 ;; esac
mkdir -p "$tool_dir"
if [ "$(uname -s)" = Darwin ]; then
  platform=darwin_arm64
else
  platform=linux_amd64
fi
syft_version=$(jq -er .syftVersion "$lock")
syft_check=$(jq -er --arg platform "$platform" '.archives[$platform]' "$lock")
ebb_version=$(jq -er .ebbVersion "$lock")
ebb_integrity=$(jq -er .ebbIntegrity "$lock")
data_version=$(jq -er .dataVersion "$lock")
data_sha=$(jq -er .dataSha256 "$lock")
archive="syft_${syft_version}_$platform.tar.gz"
bundle="ebb-data-$data_version.json"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

curl --fail --silent --show-error --location --retry 2 \
  "https://github.com/anchore/syft/releases/download/v$syft_version/$archive" --output "$stage/$archive"
printf '%s  %s\n' "$syft_check" "$stage/$archive" | shasum -a 256 --check
tar -xzf "$stage/$archive" -C "$tool_dir" syft

tgz=$(npm pack "@velella/ebb@$ebb_version" --ignore-scripts --pack-destination "$stage" --silent)
node --input-type=module - "$stage/$tgz" "$ebb_integrity" <<'JS'
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const [file, expected] = process.argv.slice(2);
const actual = "sha512-" + createHash("sha512").update(readFileSync(file)).digest("base64");
if (actual !== expected) throw new Error("Pinned Ebb package SHA-512 does not match");
JS
helper=$(cd "$(dirname "$0")/../ci-pins" && pwd -P)/install-ebb.sh
(cd "$tool_dir" && bash "$helper" "$stage/$tgz")
if "$fixtures"; then
  echo "Prepared tools for fixture-only scans with bundled Ebb data."
  exit 0
fi

gh release download "data-v$data_version" --repo velella-sh/ebb \
  --pattern "$bundle*" --pattern 'release-log.jsonl*' --pattern SHA256SUMS --dir "$stage"
(
  cd "$stage"
  awk -v file="$bundle" '$2 == file || $2 == (file ".sigstore.json") || $2 == "release-log.jsonl" || $2 == "release-log.jsonl.sigstore.json"' SHA256SUMS | shasum -a 256 --check
  printf '%s  %s\n' "$data_sha" "$bundle" | shasum -a 256 --check
  identity='^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$'
  for artifact in "$bundle" release-log.jsonl; do
    cosign verify-blob --bundle "$artifact.sigstore.json" \
      --certificate-oidc-issuer https://token.actions.githubusercontent.com \
      --certificate-identity-regexp "$identity" "$artifact"
  done
  jq -es --arg version "$data_version" --arg digest "$data_sha" \
    'any(.[]; .version == $version and .bundleSha256 == ("sha256:" + $digest))' release-log.jsonl >/dev/null
)

export EBB_DATA_DIR="$tool_dir/cache"
ebb="$tool_dir/node_modules/.bin/ebb"
pin_module=$(cd "$(dirname "$0")" && pwd -P)/pin-data.ts
"$ebb" update --offline --from "$stage/$bundle" --data-version "$data_version" --json >/dev/null
status=$(EBB_SCAN_DATA_VERSION="$data_version" node --experimental-strip-types --import "$pin_module" "$ebb" data-status --offline --json)
if ! jq -e --arg version "$data_version" '.source == "pinned" and .version == $version' <<< "$status" >/dev/null; then
  echo "The pinned Ebb CLI did not activate signed data $data_version. Stop before scanning." >&2
  exit 1
fi
