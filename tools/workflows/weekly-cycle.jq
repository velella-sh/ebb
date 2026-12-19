# Input is the paginated jobs response from the current scheduled run.
[.[].jobs[] | select(.conclusion == "success")] as $jobs
| ["sources", "wait-for-sources", "reverify", "wait-for-reverify",
   "review-trail", "wait-for-review-trail", "vendor-drift", "wait-for-refresh",
   "importers", "wait-for-importers", "data-release"] as $order
| reduce $order[] as $name ([];
    [$jobs[] | select(.name | startswith($name + " / "))] as $stage
    | if ($stage | length) == 0 then error("missing stage " + $name) else . end
    | ($stage | min_by(.started_at)) as $first
    | ($stage | max_by(.completed_at)) as $last
    | if $first.started_at < .[-1].completedAt then error("overlapping stage " + $name) else . end
    | . + [{name: $name, startedAt: $first.started_at, completedAt: $last.completed_at, url: $last.html_url}]
  ) as $stages
| (env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY) as $repo
| {run: ($repo + "/actions/runs/" + env.GITHUB_RUN_ID),
   release: ($repo + "/releases/tag/" + env.TAG),
   checkout: env.CHECKOUT, mergedCommits: (env.MERGED_COMMITS | split(" ")), stages: $stages}
