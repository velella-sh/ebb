#!/usr/bin/env bash
set -euo pipefail

importer=$1
state=$2
[[ "$GITHUB_REF" == refs/heads/main && "$importer" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]
decision=$(cat "$state/decision" 2>/dev/null || echo skipped)
[[ "$decision" != skipped ]] || exit 0
if [[ -z "${EBB_AUTOMATION_TOKEN:-}" ]]; then
  [[ "$decision" == candidate ]] || exit 0
  echo "::error::Set EBB_DATA_AUTOMATION_TOKEN to enable verified importer pull requests."
  exit 1
fi

export GH_TOKEN="$EBB_AUTOMATION_TOKEN" GH_REPO="$GITHUB_REPOSITORY"
branch="importers/$importer"
ref="refs/heads/$branch"
marker="<!-- ebb-auto-promote:$importer -->"
base=$(git rev-parse HEAD)
# Keep retries and overlapping schedules from publishing a superseded observation.
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$base" ]] || exit 0
pr=$(gh pr list --head "$branch" --base main --state open --json number,body,isCrossRepository \
  --jq 'map(select(.isCrossRepository | not)) | .[0] // empty')
number=
if [[ -n "$pr" ]]; then
  jq -e --arg marker "$marker" '.body | startswith($marker + "\n")' <<<"$pr" >/dev/null
  number=$(jq -er .number <<<"$pr")
fi

case "$decision" in
  clean|hold)
    if [[ -n "$number" ]]; then gh pr close "$number"; fi
    exit 0
    ;;
  candidate) ;;
  *) exit 2 ;;
esac
# Auto-merge may merge immediately when no checks are required. Refuse to
# publish a candidate unless the production check contexts are enforced.
gh api "repos/$GH_REPO/rules/branches/main" | jq -e '
  [ .[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context ] as $checks
  | ["check (node 24)", "Registry gates", "Registry accuracy", "Registry canary"] - $checks == []
' >/dev/null
ecosystem=$(cat "$state/ecosystem")
count=$(cat "$state/rule-count")
[[ "$ecosystem" =~ ^[a-z0-9-]+$ && "$count" =~ ^[1-9][0-9]*$ ]]
path="registry/$ecosystem.json"
cp "$state/candidate.json" "$path"
title="data: promote verified $importer rules"
trailers=$(printf 'Ebb-Importer: %s\nEbb-Auto-Merged-Rules: %s' "$importer" "$count")
paths=("$path")
if [[ -f "$state/archive-head" ]]; then
  read -r archive_head < "$state/archive-head"
  [[ "$archive_head" =~ ^[a-f0-9]{40}$ && "$(git rev-parse "$archive_head^")" == "$base" ]]
  git reset --mixed "$archive_head"
  if [[ "$ecosystem" == npm ]]; then
    git restore --source="$archive_head" --worktree -- importer-evidence/npm-full
    paths+=(metrics/coverage/npm-full.json)
  elif [[ "$importer" == distro-* || "$importer" == vendor-* ]]; then
    git restore --source="$archive_head" --worktree -- importer-evidence/vendor-feeds
  else
    git restore --source="$archive_head" --worktree -- importer-evidence/registries-rest
    paths+=(metrics/coverage/registries-rest.json)
  fi
  paths+=("cases/$ecosystem.json" tools/rule-checks/evidence.json tools/rule-checks/captures)
  npm exec --no -- biome format --write "$path" "cases/$ecosystem.json" tools/rule-checks/evidence.json
fi
if [[ -d "registry/shards/$ecosystem" ]]; then
  node dist/tools/build/registry-shards.js "$path"
  paths[0]="registry/shards/$ecosystem"
fi
if [[ -f "$state/archive-head" ]]; then
  git add -- "${paths[@]}"
fi
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit -m "$title" -m "$trailers" -- "${paths[@]}"
head=$(git rev-parse HEAD)
trap 'git switch --detach "$base"' EXIT
npm run build --silent
if ! node dist/tools/safety/checks.js candidate "$base"; then
  if [[ -n "$number" ]]; then gh pr close "$number"; fi
  exit 1
fi

gh auth setup-git
remote=$(git ls-remote --refs origin "$ref")
[[ "$(git ls-remote origin refs/heads/main | cut -f1)" == "$base" ]] || exit 0
# Reset checkout's Authorization header for this push, including headers from its credential include.
git -c http.https://github.com/.extraheader= push --force-with-lease="$ref:${remote%%$'\t'*}" origin "$head:$ref"
{
  printf '%s\n\nApply the budgeted, machine-verified changes from %s.\n\n' "$marker" "$importer"
  printf '[Importer run](%s/%s/actions/runs/%s)\n\n' "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID"
  printf '%s\n' "$trailers"
} > "$state/pr.md"
if [[ -z "$number" ]]; then
  number=$(gh pr create --head "$branch" --base main --title "$title" --body-file "$state/pr.md")
else
  gh pr edit "$number" --body-file "$state/pr.md"
fi
gh pr merge "$number" --auto --squash --match-head-commit "$head" --subject "$title" --body "$trailers"
