# Reader and tooling review for 0.2.7

On 2026-12-19 we compared main at `677baa1a` with the candidate for [#2408](https://github.com/velella-sh/ebb/issues/2408). The [0.2.6 release notes](https://github.com/velella-sh/ebb/releases/tag/v0.2.6) announced no increase. Keep the [reader minimums](../../docs/readers.md) for 0.2.7. No finding requires an increase for 0.2.8. Recheck before Node 22 retires and give consumers one release of notice before dropping a line.

## Public contracts

| Surface | Evidence | Candidate check |
| --- | --- | --- |
| Node.js | [npm 0.2.6](https://registry.npmjs.org/@velella%2febb/0.2.6) declares `>=22` | Install the tarball and assert its engine in `tests/packed-runtime-lines.test.ts`. Exercise the CLI gate on Node 22 and the suite on Node 24. |
| TypeScript | Root dev dependency `^5.9.0`, locked at 5.9.3 | Build declarations and run API Extractor. A compiler major upgrade needs a separate migration and public API comparison. |
| Go | [v0.1.1 module](https://proxy.golang.org/github.com/velella-sh/ebb-go/@v/v0.1.1.mod) declares 1.26.0 | Built and tested the tag with Go 1.26.11 using `go build ./...` and `go test ./...`. |
| Python | [PyPI 0.1.1](https://pypi.org/pypi/velella-ebb/0.1.1/json) declares `>=3.11` | Built and installed the tagged wheel on 3.11.15, checked its metadata and ran all 16 unittest cases with vectors from the commit in `conformance.lock`. |

The Node 22 matrix also exercised Bun 1.4.5, Deno 2.9.9 and workerd via Miniflare. Run the following after `npm ci` and `npm run build`.

```sh
node --test dist/tests/bin-engine.test.js dist/tests/packed-runtime-lines.test.js \
  dist/tests/bun/*.test.js dist/tests/deno/*.test.js dist/tests/edge/*.test.js
```

## Lifecycle findings

We ran `checkAll(items, { asOf: "2026-12-19" })` with bundled data on 913 distinct PURL and version pairs before the update and 916 after. Both runs returned the same findings and zero errors. An empty match list can mean Ebb has no coverage.

- Include each resolved package in the root, fuzz, CI pins and Renovate runner lockfiles. Use the package name after the last `node_modules/` and encode the scope's leading `@` as `%40`.
- Map external workflow and composite action pins to GitHub repository PURLs and their release versions. Two invalid checkout hashes in `cutoff-record.yml` were evaluated by their stated tag and corrected to the upstream v7.0.1 commit. Keep Ebb v0.2.1 only for the legacy Action comparison.
- Include the Go reader's packageurl-go 0.1.7 dependency. Python has no runtime dependencies. Check generic nodejs 18, 22 and 24, golang 1.26 and python 3.11 through 3.13 at the start of each line.

| Finding | Decision and prerequisite |
| --- | --- |
| [Node 18 ended support on 2025-04-30](https://github.com/nodejs/Release/blob/main/schedule.json) | Keep only as a negative CLI fixture. CI restores Node 22 before building. Replace the fixture when another rejected version exercises the same error path. |
| [Node 22 and 24](https://github.com/nodejs/Release/blob/main/schedule.json) | Keep both through this release. Ebb flags 2027-04-30 and 2028-04-30 respectively. Keep Node types on the tested 24 line. |
| [Python 3.11, 3.12 and 3.13](https://devguide.python.org/versions/) | Ebb records October 2027, 2028 and 2029 respectively. Retain the reader minimum and the two workflow versions. |
| [3.12 removals](https://docs.python.org/3/whatsnew/3.12.html) and [3.13 removals](https://docs.python.org/3/whatsnew/3.13.html) | The 30 matches count five removed modules on both lines and 20 additional modules on 3.13. These describe standard library imports, not interpreter retirement. The reader does not import those modules. Check imports before adopting code that needs them. |
| [node-domexception 1.0.0](https://www.npmjs.com/package/node-domexception) | Renovate's node-fetch dependency uses fetch-blob. Wait for that chain to use the native DOMException before removing the shim. |
| [rimraf 2.4.5](https://registry.npmjs.org/rimraf/2.4.5) | Renovate uses bunyan, which uses mv. Wait for mv to migrate its callback API before forcing a major version. |
| [boolean 3.2.0](https://registry.npmjs.org/boolean/3.2.0) | npm also flags this package under global-agent and roarr. Replace via upstream updates when both stop requiring it. |

All three deprecated npm packages remain isolated in the Renovate test runner. The shipped reader has zero runtime dependencies. Keep Biome 2.6.10 because 2.6.11 changes formatting in three unrelated files. Defer the parse5, Miniflare and fast-check major migrations until the importer, workerd and fuzz suites have been checked against their new APIs.
