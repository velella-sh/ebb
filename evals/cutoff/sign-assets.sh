#!/usr/bin/env bash
set -euo pipefail

mode=${1:?Supply sign or verify}
directory=${2:?Supply the asset directory}
identity=${3:?Supply the exact GitHub Actions certificate identity}

case "$mode" in
  sign|verify) ;;
  *) echo "Use sign or verify." >&2; exit 1 ;;
esac

cd "$directory"
shopt -s nullglob
assets=(cutoff-*.json)
if ((${#assets[@]} == 0)); then
  echo "No cutoff JSON assets to sign or verify." >&2
  exit 1
fi

if [[ $mode == sign ]]; then
  sha256sum -- "${assets[@]}" > SHA256SUMS
fi
expected=$(sha256sum -- "${assets[@]}")
if [[ $expected != "$(cat SHA256SUMS)" ]]; then
  echo "SHA256SUMS does not match the complete selection of cutoff assets." >&2
  exit 1
fi
for file in "${assets[@]}" SHA256SUMS; do
  if [[ $mode == sign ]]; then
    cosign sign-blob --yes --bundle "$file.sigstore.json" "$file"
  fi
  cosign verify-blob --bundle "$file.sigstore.json" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com \
    --certificate-identity "$identity" "$file"
done
