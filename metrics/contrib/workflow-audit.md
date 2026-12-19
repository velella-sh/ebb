# Registry workflow audit

Baseline [3bd1f205](https://github.com/velella-sh/ebb/tree/3bd1f205/.github/workflows). Registry validation already runs on `pull_request`. Zero steps in `new-rule-check.yml` run on `pull_request_target`. Each matrix entry (gates, accuracy, canary) has the same exposure.

| Step | Contributor content | Token and secrets |
| --- | --- | --- |
| Checkout | Checks out the merge tree with history | Contents read, credentials not persisted |
| Local setup | Runs the merge tree's composite action, Node setup and npm ci | Contents read, no explicit secrets |
| npm run build | Runs contributor build scripts | Contents read, no explicit secrets |
| Replay | Runs compiled contributor checks with the base SHA and matrix name | Contents read, no explicit secrets |

The separate `rule-evidence-review.yml` runs on `pull_request_target` and manual dispatch. Its job token has contents read and pull requests write throughout. No repository secret is referenced.

| Step | Contributor content | Token exposure |
| --- | --- | --- |
| Checkout | Default branch only | Action token, credentials not persisted |
| Setup | Trusted dependencies and scripts | Job token available to actions |
| Check JSON | Fetches PR Git objects, runs default-branch code against data without checking out the PR | GH_TOKEN for PR metadata |
| Update comment | Reads generated Markdown as a file | GH_TOKEN for reading and writing comments |

The automatic merge path ignores both workflows' artifacts. Its inspection checks out the base SHA. The trusted workflow checks out main, compares the entire submission with Git objects and independently replays evidence. Only the merge and refresh steps receive the automation secret.
