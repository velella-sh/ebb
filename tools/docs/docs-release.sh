#!/usr/bin/env bash
# Run the benchmark and package build in the data tag, never in the PR's registry.
set -euo pipefail
mode=$1
version=$2
[[ "$version" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}(\.[1-9][0-9]*)?$ ]]
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
bundle="ebb-data-$version.json"
gh release download "data-v$version" --repo velella-sh/ebb --dir "$dir" \
  --pattern "$bundle" --pattern "$bundle.sigstore.json"
git archive "refs/tags/data-v$version" | tar -x -C "$dir"
(
  cd "$dir"
  npm ci --ignore-scripts --no-audit --no-fund
  npm run build --silent
  snapshot=$(find metrics/accuracy -name 'endoflife-????-??-??.json' | sort | tail -1)
  node dist/tools/accuracy/compare.js "$snapshot" docs-agreement.json --recorded >/dev/null
  # The tag owns its packer path, including releases before the tools reorganization.
  archive=$(npm run pack:release --silent -- "$dir")
  wc -c < "$dir/$archive" > docs-packed.txt
)
node dist/tools/docs/docs-numbers.js "$mode" "$dir/$bundle" "$version" "$dir"
