#!/usr/bin/env bash
set -euo pipefail

# Scorecard v5.7.0 embeds OSV-Scanner v2.7.1. Digests come from that release's SHA256SUMS.
version=v2.7.1
case "$(uname -s)/$(uname -m)" in
  Darwin/arm64) platform=darwin_arm64; checksum=b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3 ;;
  Darwin/x86_64) platform=darwin_amd64; checksum=b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b ;;
  Linux/aarch64) platform=linux_arm64; checksum=983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81 ;;
  Linux/x86_64) platform=linux_amd64; checksum=fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8 ;;
  *) printf 'Unsupported OSV-Scanner platform\n' >&2; exit 2 ;;
esac

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
scanner="$scratch/osv-scanner"
curl --fail --silent --show-error --location \
  "https://github.com/google/osv-scanner/releases/download/$version/osv-scanner_$platform" -o "$scanner"
printf '%s  %s\n' "$checksum" "$scanner" | shasum -a 256 --check >&2
chmod +x "$scanner"
"$scanner" scan source --recursive --format json "$@" .
