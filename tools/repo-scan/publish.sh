#!/usr/bin/env bash
set -euo pipefail

raw=${1:?Supply the reviewed raw output directory}
day=${2:?Supply the scan day}
workflow_ref=${3:?Supply the workflow ref}
staged=${4:?Supply the attested payload directory}
[[ "$day" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]
[[ "$GITHUB_REPOSITORY" == velella-sh/ebb && "$GITHUB_REF" == refs/heads/* ]]
[[ "$workflow_ref" == "$GITHUB_REPOSITORY/.github/workflows/repo-scan.yml@$GITHUB_REF" ]]

tag="repo-scan-$day"
identity="https://github.com/$workflow_ref"
issuer=https://token.actions.githubusercontent.com
# Use the same staged bytes the workflow attested before publication.
mapfile -t artifacts < <(cd "$staged" && printf '%s\n' *.json *.jsonl | grep -vE '^release-provenance\.')
artifacts+=(SHA256SUMS)

if gh release view "$tag" >/dev/null 2>&1; then
  # A retry checks the existing signed snapshot before using its release URL.
  published=$(mktemp -d)
  trap 'rm -rf "$published"' EXIT
  gh release download "$tag" --dir "$published"
  cmp "$staged/SHA256SUMS" "$published/SHA256SUMS"
  (
    cd "$published"
    shasum -a 256 -c SHA256SUMS
    for file in "${artifacts[@]}"; do
      gh attestation verify "$file" --bundle release-provenance.sigstore.json --repo "$GITHUB_REPOSITORY" \
        --signer-workflow "${workflow_ref%@*}" --source-ref "$GITHUB_REF" --source-digest "$GITHUB_SHA"
    done
    for file in "${artifacts[@]}"; do
      cosign verify-blob --bundle "$file.sigstore.json" --certificate-oidc-issuer "$issuer" \
        --certificate-identity "$identity" "$file"
    done
  )
else
  (
    cd "$staged"
    sha256sum --check --strict SHA256SUMS
    assets=(release-provenance.sigstore.json release-provenance.intoto.jsonl)
    for file in "${artifacts[@]}"; do
      cosign sign-blob --yes --bundle "$file.sigstore.json" "$file"
      cosign verify-blob --bundle "$file.sigstore.json" --certificate-oidc-issuer "$issuer" \
        --certificate-identity "$identity" "$file"
      assets+=("$file" "$file.sigstore.json")
    done
    gh release create "$tag" "${assets[@]}" --repo "$GITHUB_REPOSITORY" --target "$GITHUB_SHA" --latest=false \
      --title "Repository lifecycle scan $day" --notes "Signed raw scan data, pinned inputs and sample review evidence."
  )
fi

cp "$raw/repo-scan-report.md" docs/repo-scan-report.md
python3 - <<'PY'
from pathlib import Path

navigation = Path("docs/_data/navigation.yml")
text = navigation.read_text()
if "url: /repo-scan-report/" not in text:
    anchor = "        url: /accuracy/\n"
    if text.count(anchor) != 1:
        raise SystemExit("Expected one Lifecycle date benchmark link in navigation")
    navigation.write_text(text.replace(anchor, anchor + "      - title: Repository lifecycle scan\n        url: /repo-scan-report/\n"))
PY

git add docs/repo-scan-report.md docs/_data/navigation.yml
branch="$GITHUB_REF_NAME"
if [[ "$branch" == main ]]; then branch="automation/$tag"; fi
if ! git diff --cached --quiet; then
  git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -m "docs: publish the $day repository lifecycle scan"
  gh auth setup-git
  git push origin "HEAD:refs/heads/$branch"
elif [[ "$GITHUB_REF_NAME" == main ]]; then
  exit 0
fi
number=$(gh pr list --head "$branch" --base main --state all --json number,isCrossRepository \
  --jq '[.[] | select(.isCrossRepository | not)][0].number // empty')
if [[ -z "$number" ]]; then
  printf 'Publish the report generated and verified in [this run](%s/%s/actions/runs/%s). The raw assets are available in the [signed release](%s/%s/releases/tag/%s).\n' \
    "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$GITHUB_RUN_ID" \
    "$GITHUB_SERVER_URL" "$GITHUB_REPOSITORY" "$tag" > "$raw/report-pr.md"
  gh pr create --head "$branch" --base main --title "Publish the $day repository lifecycle scan" --body-file "$raw/report-pr.md"
fi
