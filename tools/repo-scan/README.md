# Repository lifecycle report

GitHub's repository search API ranks the candidates within each group by stars. The npm pool uses JavaScript and TypeScript, PyPI uses Python, Go modules use Go, Maven and Gradle use Java, Kotlin and Groovy, and Dockerfile uses GitHub's Dockerfile language and Docker topic. Each selected repository has the matching root manifest at its observed default-branch commit. Exclude private and archived repositories, forks, GitHub mirrors and repositories that identify themselves as mirrors, awesome lists, and Velella repositories. Use the higher star count first and the repository name to break ties. Take ten distinct repositories per group in the documented order.

`search.json` records the fields used from GitHub REST repository search and GraphQL commit/tree observations. Each ranked response retains its candidates through the first row below the selection cutoff where present. `repos.json` records the selection result. Replay it without fetching live GitHub results.

```sh
node --experimental-strip-types tools/repo-scan/select.ts replay tools/repo-scan/search.json /tmp/ebb-pins.json
cmp tools/repo-scan/repos.json /tmp/ebb-pins.json
```

The version lock records the released Syft archive SHA-256, Ebb npm SHA-512 and signed registry version and SHA-256. Preparation verifies both the bundle and its release log against the GitHub Actions identity. During scanning, network access is denied and the pinned source is read as files without running its code. The resulting raw artifact records the CycloneDX digest and the Ebb output and exit status for each repository. The digest removes Syft's random document serial and generation timestamp and normalizes its path-dependent root component reference.

A preparatory scan emits `summary.json` and `sample.json` for review. The SHA-256 sort seed is `ebb-repo-scan-YYYY-MM-DD`. Place one JSON entry for each sampled finding in `tools/repo-scan/reviews/YYYY-MM-DD.json`, with the returned ID, a classification of `correct`, `wrong-version`, `dev-only`, or `unused`, and the URL of the lockfile or manifest at the exact pinned commit. The public report will require matching reviews and a signed raw archive. The current workflow uploads synthetic fixture output for verification.

## First report status

Ebb 0.2.1 verifies and stages signed data 2026.12.04. A plain batch scan still loads its bundled data because the signed bundle's creation date is the same as the bundled data's review date. The scanner stops if the CLI has not activated the exact pinned signed data. A signed data release with a later date is needed before the production scan and audit.
