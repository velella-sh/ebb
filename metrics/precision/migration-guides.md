# Installed migration guidance for 0.2.8

The [v0.2.7 sample](../../tools/repo-scan/canary-sample.json) contains 30 reviewed
findings and eight version probes without rule IDs. Group the findings by rule
and retain repeated rules with structured successor or upgrade candidates.
The [successor audit](../coverage/successors.json) and the npm notices linked
in the [guide](../../docs/migrations.md) distinguish those paths from unresolved
targets and alternatives.

| Rule | Findings | Gap in the existing guidance | Acceptance fixture |
| --- | ---: | --- | --- |
| npm.package.inflight.deprecated | 5 | The rule requests concurrency checks without a runnable implementation | 1.0.6 to lru-cache 11.6.3, duplicate calls, cleanup and retry |
| npm.package.uuid.deprecated-through-10 | 3 | The CLI names two module formats without exercising the import | 8.3.2 to uuid 14.0.3, ESM v4 generation and validation |

The installed npm 0.2.7 CLI lists `replacement` and has no `migrate` command.
On 2026-12-19 the published archive (SHA-256
`ce63d133766609097652f53a036b79985a2e0e9947ca900c96a8a1b123b1e798`)
and local release pack both returned the expected target PURLs, kinds and
version ranges for both inputs. Both examples passed on Node 22.23.1.
The CommonJS range is checked in the response. The JavaScript example runs ESM.

After building, run `node --test dist/tests/successors/migrations.test.js`.
Set `EBB_TEST_TARBALL` to an absolute archive path to replay a specific release.
Run `node dist/tools/docs/markdown.js --check-internal` and set
`EBB_SITE_BUILT_HTML` to the Mizzen output directory when running
`node --test dist/tests/docs-redirects.test.js` to include rendered navigation.
