# Pipeline health

One file per month (`YYYY-MM.json`) holds every scheduled run of every workflow: status, duration, attempts, conclusion and, for importer runs, the importer summary (requests, bytes, candidates, drafts, promoted, carried, quarantined, failed gates). No logs or response bodies are stored.

- The daily `Pipeline health` workflow builds these files from the GitHub Actions runs API and the importer artifacts. Nothing here is edited by hand.
- `fixes.json` lists every automatic repair, with the run, the importer, the catalog entry and the action taken.
- `summary.json` is the weekly summary shown on the [data releases page](https://velella.sh/ebb/data-releases/).
- Transient failures are rerun at most twice. An unknown failure switches the importer off.

## Recovery proof

`recovery-proof.json` records the run links and the summary comparison for issue #2196. The release readiness check reads it as the `recovery-proof` condition.
