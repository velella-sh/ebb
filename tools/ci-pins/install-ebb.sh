#!/usr/bin/env bash
# Run in a disposable consumer directory. Lock the exact candidate bytes before
# npm reads them, including when exercising the published registry URL.
set -euo pipefail
archive=${1:?Expected an absolute path to the Ebb tarball}
test ! -e package-lock.json
integrity="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
manifest=$(tar -xOf "$archive" package/package.json)
version=$(jq -er 'select(.name == "@velella/ebb" and (.dependencies | length) == 0) | .version' <<< "$manifest")
resolved="file:$archive"
spec=$resolved
offline=true
if [[ $# == 2 ]]; then
  resolved=$(jq -er --arg hash "$integrity" 'select(.integrity == $hash) | .tarball' "$2")
  test "$resolved" = "https://registry.npmjs.org/@velella/ebb/-/ebb-$version.tgz"
  spec=$version
  offline=false
fi
if [[ ! -f package.json ]]; then printf '{}\n' >package.json; fi
jq --arg spec "$spec" '.dependencies["@velella/ebb"] = $spec' package.json >package.tmp
mv package.tmp package.json
jq --arg resolved "$resolved" --arg integrity "$integrity" --slurpfile root package.json \
  '{lockfileVersion: 3, packages: {"": $root[0], "node_modules/@velella/ebb": {version, bin, resolved: $resolved, integrity: $integrity}}}' \
  <<< "$manifest" >package-lock.json
npm ci --offline="$offline" --ignore-scripts --no-audit --no-fund
