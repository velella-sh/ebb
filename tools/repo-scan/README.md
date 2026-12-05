# Repository lifecycle report

GitHub's repository search API ranks the candidates within each group by stars. The npm pool uses JavaScript and TypeScript, PyPI uses Python, Go modules use Go, Maven and Gradle use Java, Kotlin and Groovy, and Dockerfile uses GitHub's Dockerfile language and Docker topic. Each selected repository has the matching root manifest at its observed default-branch commit. Exclude private and archived repositories, forks, GitHub mirrors and repositories that identify themselves as mirrors, awesome lists, and Velella repositories. Use the higher star count first and the repository name to break ties. Take ten distinct repositories per group in the documented order.

`search.json` records the fields used from GitHub REST repository search and GraphQL commit/tree observations. Each ranked response retains its candidates through the first row below the selection cutoff where present. `repos.json` records the selection result. Replay it without fetching live GitHub results.

```sh
node --experimental-strip-types tools/repo-scan/select.ts replay tools/repo-scan/search.json /tmp/ebb-pins.json
cmp tools/repo-scan/repos.json /tmp/ebb-pins.json
```

The version lock records the released Syft archive SHA-256, Ebb npm SHA-512 and signed registry version and SHA-256. Preparation verifies both the bundle and its release log against the GitHub Actions identity. Ebb stages the verified version with `update --offline --from ... --data-version ...`. The scanner selects that exact signed snapshot using the package's documented data pin, even when the automatic active-data resolver prefers newer or same-day bundled data. During scanning, network access is denied and the pinned source is read as files without running its code. The resulting raw artifact records the CycloneDX digest and the Ebb output and exit status for each repository. Before hashing, the scanner removes Syft's generated document serial and timestamp, derives component references from stable component order, and remaps the relationship references to preserve the dependency graph.

The scanner includes development dependencies in the JavaScript catalog. Syft's Yarn and Bun filters can choose different dependency paths when a lockfile contains multiple versions of one package. Keeping the lockfile entries makes the inventory reproducible and leaves development-only status to the sample review.

A preparatory scan emits `summary.json` and `sample.json` for review. The SHA-256 sort seed is `ebb-repo-scan-YYYY-MM-DD`. Place one JSON entry for each sampled finding in `tools/repo-scan/reviews/YYYY-MM-DD.json`, with the returned ID, a classification of `correct`, `wrong-version`, `dev-only`, or `unused`, and the URL of the lockfile or manifest at the exact pinned commit.

## Sign and publish a reviewed report

The quarterly workflow records a fresh selection and uploads it with two independent scan results. A manual run replays the checked-in pins or a quarterly run's selection artifact. To publish, dispatch the workflow with the reviewed UTC scan day and `publish=true`. Pass the quarterly run ID as `selection_run` when reusing its pins. The workflow compares the two scan outputs byte for byte, validates the 30 classifications, signs and verifies the raw release with the workflow identity, and opens or updates the report pull request.

After deployment, download the run's `repository-scan-replay` artifact and run `dist/tests/repo-scan/public.test.js` with Node's test runner. Set `EBB_REPO_SCAN_PUBLIC_DAY` to the scan day, `EBB_REPO_SCAN_REPLAY` to the downloaded directory and `EBB_REPO_SCAN_WORKFLOW_REF` to the exact publishing workflow ref in GitHub Actions. The test verifies every raw release signature, regenerates and compares the sample and tables, and compares the published raw output with the replay byte for byte.
