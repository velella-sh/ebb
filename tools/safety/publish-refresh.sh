#!/usr/bin/env bash
# Publish a candidate prepared by a trusted refresh job from the default branch.
set -euo pipefail

category=$1
body=$2
[[ "$GITHUB_REF" == refs/heads/main && "$category" =~ ^(contrib|precision|transitions|reverify|source-heal|vendor-drift|review-trail|osv-lines)(-[a-z0-9-]+)?$ ]]
git diff --quiet && exit 0
: "${EBB_AUTOMATION_TOKEN:?Set EBB_DATA_AUTOMATION_TOKEN to publish refresh changes}"
export GH_TOKEN="$EBB_AUTOMATION_TOKEN" GH_REPO="$GITHUB_REPOSITORY"
base=$(git rev-parse HEAD)
branch="data/refresh-$category"
ref="refs/heads/$branch"
title="data: refresh lifecycle evidence ($category)"
printf '\n[Refresh workflow run](%s/%s/actions/runs/%s)\n' "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID" >> "$body"

gh api "repos/$GH_REPO/rules/branches/main" | jq -e '
  [ .[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context ] as $checks
  | ["check (node 24)", "Registry gates", "Registry accuracy", "Registry canary"] - $checks == []
' >/dev/null

# Only the evidence, its associated cases, release notes, and reviewed data may be published.
if [[ "$category" == contrib-* ]]; then git add -- metrics/vendor-feeds/manual.json; fi
if [[ "$category" == osv-lines ]]; then git add -- src/data-update/osv-lines.ts tests/importers/recordings/osv-lines.json; fi
if [[ "$category" == precision ]]; then git add -- docs/accuracy.md metrics/precision metrics/contrib; fi
git add -- registry cases DATA-CHANGELOG.md tools/rule-checks tools/vendor-drift/locators.json
if [ -d metrics/refresh ]; then git add -- metrics/refresh; fi
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit -m "$title" >&2
head=$(git rev-parse HEAD)
npm run build --silent >&2
node dist/tools/safety/checks.js candidate "$base" >&2
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$base" ]]

gh auth setup-git
remote=$(git ls-remote --refs origin "$ref")
number=$(gh pr list --head "$branch" --base main --state open --json number,isCrossRepository \
  --jq 'map(select(.isCrossRepository | not)) | .[0].number // empty')
git -c http.https://github.com/.extraheader= push --force-with-lease="$ref:${remote%%$'\t'*}" origin "$head:$ref" >&2
if [[ -z "$number" ]]; then
  number=$(gh pr create --head "$branch" --base main --title "$title" --body-file "$body")
else
  gh pr edit "$number" --body-file "$body" >&2
fi
gh pr merge "$number" --auto --squash --match-head-commit "$head" >&2
gh pr view "$number" --json url --jq .url
