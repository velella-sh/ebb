#!/usr/bin/env bash
set -euo pipefail
inputs=$1
mkdir -p "$inputs/outcomes"
gh release download repo-scan-2026-12-05 --repo "$GITHUB_REPOSITORY" -p results.jsonl -D "$inputs"
# Only consume artifacts from weekly runs of the trusted main schedule.
gh run list --repo "$GITHUB_REPOSITORY" --workflow schedule.yml --branch main --event schedule \
  --limit 40 --json databaseId,createdAt --jq '.[] | select(.createdAt | fromdateiso8601 | strftime("%u") == "1") | .databaseId' |
while read -r run; do
  if gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/artifacts?per_page=100" --paginate \
    --jq '.artifacts[] | select(.expired == false) | .name' | grep '^gap-outcomes-' >/dev/null; then
    gh run download "$run" --repo "$GITHUB_REPOSITORY" --pattern 'gap-outcomes-*' -D "$inputs/outcomes/$run"
  fi
done
