#!/usr/bin/env bash
set -euo pipefail

[[ "${HF_DATASET:-}" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]
[[ "$HF_DATASET" != *..* ]]
[[ "${VERSION:-}" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2}(\.[1-9][0-9]*)?$ ]]
: "${HF_TOKEN:?Configure a fine-grained Hugging Face write token before enabling the mirror.}"
: "${RUNNER_TEMP:?}"

assets="$RUNNER_TEMP/dataset"
repo="$RUNNER_TEMP/hf"
askpass="$RUNNER_TEMP/hf-askpass"
snapshot="snapshots/$VERSION"
origin="https://huggingface.co/datasets/$HF_DATASET"

# The public repository must already exist and have a main branch.
git clone --branch main --single-branch "$origin" "$repo"
if [[ -e "$repo/$snapshot" ]]; then
  diff -qr "$assets" "$repo/$snapshot"
else
  mkdir -p "$repo/$snapshot"
  cp "$assets/"* "$repo/$snapshot/"
fi

# A rerun of an older release can fill in its immutable path without changing the viewer.
current=""
if [[ -f "$repo/README.md" ]]; then
  current="$(sed -nE 's@^    path: snapshots/([0-9.]+)/rules.jsonl$@\1@p' "$repo/README.md")"
fi
if [[ -z "$current" || "$(printf '%s\n' "$current" "$VERSION" | sort -V | tail -n 1)" == "$VERSION" ]]; then
  {
    cat <<CARD
---
license: cc-by-4.0
configs:
- config_name: rules
  default: true
  data_files:
  - split: train
    path: $snapshot/rules.jsonl
CARD
    if [[ -f "$assets/predictions.jsonl" ]]; then
      cat <<CARD
- config_name: predictions
  data_files:
  - split: train
    path: $snapshot/predictions.jsonl
CARD
    fi
    cat <<CARD
---

# Ebb lifecycle dataset

Data version: \`$VERSION\`

[Source release](https://github.com/velella-sh/ebb/releases/tag/data-v$VERSION) · [Snapshot files]($snapshot)
CARD
    sed '1d; 2,/^---$/d' docs/dataset.md
  } > "$repo/README.md"
fi

git -C "$repo" add -- "$snapshot" README.md
if ! git -C "$repo" diff --cached --quiet; then
  git -C "$repo" -c user.name="Ebb data release" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -m "Mirror Ebb lifecycle dataset $VERSION"
  # The repository namespace may be an organization. Git authenticates as the token owner.
  HF_USERNAME="$(curl --fail --silent --show-error --header @- https://huggingface.co/api/whoami-v2 <<AUTH | jq -er '.name | select(type == "string" and length > 0)'
Authorization: Bearer $HF_TOKEN
AUTH
)"
  export HF_USERNAME
  umask 077
  cat > "$askpass" <<'ASKPASS'
#!/bin/sh
case "$1" in
  Username*) printf '%s\n' "$HF_USERNAME" ;;
  Password*) printf '%s\n' "$HF_TOKEN" ;;
  *) exit 1 ;;
esac
ASKPASS
  chmod +x "$askpass"
  trap 'rm -f "$askpass"' EXIT
  GIT_ASKPASS="$askpass" GIT_TERMINAL_PROMPT=0 git -C "$repo" push origin HEAD:main
fi

# Confirm the exact checksummed content is visible to an anonymous reader.
public="$RUNNER_TEMP/hf-public"
mkdir -p "$public"
head="$(git -C "$repo" rev-parse HEAD)"
revision="$origin/resolve/$head"
curl --fail --silent --show-error --location --retry 3 "$revision/README.md" --output "$public/README.md"
cmp "$repo/README.md" "$public/README.md"
url="$revision/$snapshot"
for file in "$assets/"*; do
  name="${file##*/}"
  curl --fail --silent --show-error --location --retry 3 "$url/$name" --output "$public/$name"
done
cmp "$assets/DATASET-SHA256SUMS" "$public/DATASET-SHA256SUMS"
cmp "$assets/DATASET-SHA256SUMS.sigstore.json" "$public/DATASET-SHA256SUMS.sigstore.json"
(cd "$public" && sha256sum --check --strict DATASET-SHA256SUMS)
