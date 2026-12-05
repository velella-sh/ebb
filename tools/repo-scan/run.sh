#!/usr/bin/env bash
# Scan archived public source without executing it or allowing network access.
set -euo pipefail

pins=${1:?Usage: run.sh <repos.json> <tool directory> <scan day> <output> [fixture directory]}
tool_dir=${2:?Use an absolute tool directory}
day=${3:?Supply the scan date}
output=${4:?Supply an output directory}
fixture_dir=${5:-}
lock=${EBB_REPO_SCAN_LOCK:-$(dirname "$0")/syft.lock.json}
if [[ ! "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
  echo "Use a YYYY-MM-DD scan day." >&2
  exit 2
fi
if ! jq -e 'type == "array" and length > 0 and all(.[]; (.repository|test("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")) and (.sha|test("^[0-9a-f]{40}$")) and (.manifestType|IN("npm","pypi","go","jvm","docker"))) and ([.[].repository]|unique|length) == length' "$pins" >/dev/null; then
  echo "The repository list must have unique owner/name pairs and exact commit pins." >&2
  exit 2
fi

if [ "$(uname -s)" = Darwin ]; then
  networkless=(sandbox-exec -p '(version 1)(allow default)(deny network*)')
elif unshare --net true 2>/dev/null; then
  networkless=(unshare --net)
else
  networkless=(sudo -n unshare --net --setuid "$(id -u)" --setgid "$(id -g)")
fi
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
offline() {
  "${networkless[@]}" env -i "PATH=$PATH" "HOME=$stage" TZ=UTC "EBB_DATA_DIR=$tool_dir/cache" EBB_OFFLINE=1 \
    SYFT_CHECK_FOR_APP_UPDATE=false SYFT_GOLANG_USE_PACKAGES_LIB=false SYFT_JAVA_USE_NETWORK=false \
    SYFT_JAVA_USE_MAVEN_LOCAL_REPOSITORY=false SYFT_GOLANG_SEARCH_LOCAL_MOD_CACHE_LICENSES=false \
    SYFT_GOLANG_SEARCH_REMOTE_LICENSES=false SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES=false \
    SYFT_JAVASCRIPT_INCLUDE_DEV_DEPENDENCIES=true \
    SYFT_PYTHON_SEARCH_REMOTE_LICENSES=false "$@"
}
offline true
ebb="$tool_dir/node_modules/.bin/ebb"
scan=( "$ebb" )
if [ -z "$fixture_dir" ]; then
  version=$(jq -er .dataVersion "$lock")
  pin_module=$(cd "$(dirname "$0")" && pwd -P)/pin-data.mjs
  scan=(env "EBB_SCAN_DATA_VERSION=$version" node --import "$pin_module" "$ebb")
  offline "${scan[@]}" data-status --json | \
    jq -e --arg version "$version" '.source == "pinned" and .version == $version' >/dev/null
fi
mkdir -p "$output"
if [ -e "$output/results.jsonl" ]; then
  echo "Use an empty report output directory." >&2
  exit 2
fi

docker_bases=$(cd "$(dirname "$0")/../.." && pwd -P)/.github/action-canary/docker-bases.mjs
while IFS= read -r pin; do
  repo=$(jq -er .repository <<< "$pin")
  sha=$(jq -er .sha <<< "$pin")
  manifest=$(jq -er .manifestType <<< "$pin")
  printf 'Scanning %s at %s\n' "$repo" "$sha" >&2
  if [ -n "$fixture_dir" ]; then
    source_path=$(cd "$fixture_dir/$repo" && pwd -P)
  else
    mkdir "$stage/source" "$stage/git"
    git -C "$stage/git" init --quiet
    git -c protocol.file.allow=never -c core.hooksPath=/dev/null -C "$stage/git" fetch --quiet \
      --depth=1 --no-tags "https://github.com/$repo.git" "$sha"
    test "$(git -C "$stage/git" rev-parse FETCH_HEAD)" = "$sha"
    git -C "$stage/git" archive "$sha" | tar -xf - -C "$stage/source"
    source_path=$(cd "$stage/source" && pwd -P)
  fi
  offline "$tool_dir/syft" "dir:$source_path" --quiet --parallelism 2 \
    --source-name "$repo" --source-version "$sha" -o cyclonedx-json > "$stage/original.json"
  if [ "$manifest" = docker ]; then
    offline node --input-type=module - "$docker_bases" "$source_path/Dockerfile" "$stage/original.json" <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [helper, dockerfile, sbomPath] = process.argv.slice(2);
const { dockerBases } = await import(pathToFileURL(helper));
const sbom = JSON.parse(readFileSync(sbomPath, "utf8"));
sbom.components = [...(sbom.components ?? []), ...dockerBases(readFileSync(dockerfile, "utf8"))];
writeFileSync(sbomPath, JSON.stringify(sbom));
JS
  fi
  # The document serial, generation timestamp and root component reference vary with the run directory.
  jq -S --arg root "$sha" '
    .metadata.component["bom-ref"] as $original |
    del(.serialNumber, .metadata.timestamp) |
    if $original == null then . else walk(if . == $original then $root else . end) end
  ' "$stage/original.json" > "$stage/sbom.json"
  digest=$(shasum -a 256 "$stage/sbom.json" | cut -d' ' -f1)
  exit_code=0
  offline "${scan[@]}" check-all "$stage/sbom.json" --json --as-of "$day" > "$stage/ebb.json" || exit_code=$?
  jq -e 'has("results") and has("summary")' "$stage/ebb.json" >/dev/null
  jq -nSc --argjson pin "$pin" --arg digest "$digest" --argjson exit "$exit_code" \
    --slurpfile ebb "$stage/ebb.json" --slurpfile sbom "$stage/sbom.json" '
    {pin: $pin, sbomSha256: $digest, exitCode: $exit, ebb: $ebb[0],
     components: [$sbom[0].components[]? | select(.purl|type == "string") |
       {purl, version, locations: [.properties[]? | select(.name | contains(":location:")) | .value] | unique}]}
  ' >> "$stage/results.jsonl"
  if [ -z "$fixture_dir" ]; then rm -rf "$stage/source" "$stage/git"; fi
done < <(jq -c 'sort_by(.manifestType, .repository)[]' "$pins")
mv "$stage/results.jsonl" "$output/results.jsonl"
