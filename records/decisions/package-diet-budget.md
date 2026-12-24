# npm package size budgets

| Artifact | Packed bytes | Unpacked bytes | Files |
| --- | ---: | ---: | ---: |
| npm 0.2.1, from the public registry | 697,621 | 7,830,201 | 395 |
| `main` at `2156bf4`, Node 22 and npm 10 | 697,617 | 7,830,168 | 395 |
| Staged release candidate | 507,352 | 4,016,151 | 392 |
| Target | 550,000 | 4,500,000 | Measured on every run |

Ebb ships one physical copy of the 26 ecosystem registries. Small JavaScript modules use standard JSON import attributes and retain their named exports and default rules array. They copy their in-memory rule data so adding compiled range metadata leaves direct JSON imports untouched. This keeps Node loading offline and lets browser bundlers include only the selected ecosystem.

The alternative generated the package's JSON from the existing ecosystem modules during staging. It needs to reproduce every registry document and replace the old modules with JSON imports to keep one physical copy. The chosen design keeps the repository registry as the source for both subpaths and removes the duplicated generated rule text from the source tree.

Staging minifies eligible registry files without changing their JSON values. The npm prediction table also ships in the signed dataset, so its original bytes are preserved. The data-release workflow signs its own artifacts independently of npm staging. Release packaging also omits three schemas used by repository tools. The [package inventory](https://velella.sh/ebb/size/#package-contents) records the consumer for each shipped top-level path.

| Runtime using the tarball | Source JSON imports | JSON generated from the old modules |
| --- | --- | --- |
| Node 22.23 and Node 24.22 | Passed | Passed |
| Bun 1.4 and Deno 2.9 | Passed | Passed |
| Chromium, Firefox, and WebKit through esbuild | Passed | Passed |
| Cloudflare workerd through Miniflare | Passed | Passed |
| CommonJS error guidance in Node 22 and 24 | Passed | Passed |

The registry component of the minification saved 946,788 unpacked bytes. Excluding the three tool schemas removed 8,812 bytes. Replacing the large generated ecosystem modules with import wrappers saved about 2.96 MB unpacked. The exact combined savings include a small change in package metadata.

The limits reserve about 40,000 bytes packed and 480,000 bytes unpacked above the measured candidate for ordinary changes to rules and documentation. The versioned npm release workflow checks the registry's file count and unpacked bytes against the exact tarball it tested, and writes the measurements to the release summary.

## Fixed targets replaced

The 550,000 packed and 4,500,000 unpacked byte targets applied to the dataset of the time. The published 0.2.2 tarball already exceeded both, and the registry has grown since. [Scaled budgets](https://github.com/velella-sh/ebb/pull/1975) replaced them: each limit is a fixed overhead plus an allowance per rule, with a hard cap. The current values are in [package size](https://velella.sh/ebb/size/) and `ebb.npmSize` in `package.json`.

The published 0.3.0 tarball fits the scaled budgets:

| Measure | Published | Budget |
| --- | ---: | ---: |
| Packed bytes | 1,467,020 | 2,493,520 |
| Unpacked bytes | 14,989,808 | 25,426,300 |
| Files | 615 | None |

The budget, export, subpath and offline tests from tag `v0.3.0` passed against the tarball downloaded from npm. Its unpacked bytes and file count match the registry metadata. This closes the package size acceptance in [#1433](https://github.com/velella-sh/ebb/issues/1433).
