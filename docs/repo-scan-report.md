---
title: Repository lifecycle scan
description: Lifecycle evidence from the source manifests of selected public repositories.
layout: doc
permalink: /repo-scan-report/
---

This report used source commits selected by GitHub stars and scanned on 2026-12-05.
Syft 1.57.2 generated CycloneDX inventories. Ebb 0.2.1 checked them offline against signed data 2026.12.04.
The [signed raw data](https://github.com/velella-sh/ebb/releases/tag/repo-scan-2026-12-05) includes the pins, inventories' SHA-256 digests, CLI outputs and sample evidence.
The [scan scripts](https://github.com/velella-sh/ebb/tree/main/tools/repo-scan) reproduce the run.

## Coverage by manifest type

| Manifest type | Repositories | Components | Repositories with an end-of-life or deprecated component |
| --- | ---: | ---: | ---: |
| docker | 10 | 8910 | 5 |
| go | 10 | 8035 | 3 |
| jvm | 10 | 3063 | 2 |
| npm | 10 | 41834 | 8 |
| pypi | 10 | 8568 | 2 |

## Most frequent findings

| Manifest type | Rule | Findings | Evidence |
| --- | --- | ---: | --- |
| docker | `go.module.github.com.golang.protobuf.deprecated` | 3 | [Source 1](<https://proxy.golang.org/github.com/golang/protobuf/@v/v1.5.4.mod>), [Source 2](<https://go.dev/ref/mod#go-mod-file-module-deprecation>) |
| docker | `npm.package.eslint-9.deprecated` | 3 | [Source 1](<https://registry.npmjs.org/eslint>) |
| go | `go.module.github.com.golang.protobuf.deprecated` | 9 | [Source 1](<https://proxy.golang.org/github.com/golang/protobuf/@v/v1.5.4.mod>), [Source 2](<https://go.dev/ref/mod#go-mod-file-module-deprecation>) |
| go | `npm.package.uuid.deprecated-through-10` | 3 | [Source 1](<https://registry.npmjs.org/uuid/10.0.0>), [Source 2](<https://registry.npmjs.org/uuid>) |
| go | `npm.package.abab.deprecated` | 1 | [Source 1](<https://www.npmjs.com/package/abab>), [Source 2](<https://registry.npmjs.org/abab/latest>) |
| go | `npm.package.domexception.deprecated` | 1 | [Source 1](<https://www.npmjs.com/package/domexception>), [Source 2](<https://registry.npmjs.org/domexception/latest>) |
| go | `npm.package.eslint-9.deprecated` | 1 | [Source 1](<https://registry.npmjs.org/eslint>) |
| go | `npm.package.inflight.deprecated` | 1 | [Source 1](<https://www.npmjs.com/package/inflight>), [Source 2](<https://registry.npmjs.org/inflight/latest>) |
| go | `npm.package.resolve-url.deprecated` | 1 | [Source 1](<https://github.com/lydell/resolve-url#deprecated>), [Source 2](<https://registry.npmjs.org/resolve-url/latest>) |
| go | `npm.package.source-map-url.deprecated` | 1 | [Source 1](<https://github.com/lydell/source-map-url#deprecated>), [Source 2](<https://registry.npmjs.org/source-map-url/latest>) |
| jvm | `npm.package.inflight.deprecated` | 6 | [Source 1](<https://www.npmjs.com/package/inflight>), [Source 2](<https://registry.npmjs.org/inflight/latest>) |
| npm | `npm.package.inflight.deprecated` | 39 | [Source 1](<https://www.npmjs.com/package/inflight>), [Source 2](<https://registry.npmjs.org/inflight/latest>) |
| npm | `npm.package.uuid.deprecated-through-10` | 26 | [Source 1](<https://registry.npmjs.org/uuid/10.0.0>), [Source 2](<https://registry.npmjs.org/uuid>) |
| npm | `npm.package.querystring.deprecated` | 17 | [Source 1](<https://www.npmjs.com/package/querystring>), [Source 2](<https://registry.npmjs.org/querystring/latest>) |
| npm | `npm.package.har-validator.deprecated` | 16 | [Source 1](<https://www.npmjs.com/package/har-validator>), [Source 2](<https://registry.npmjs.org/har-validator/latest>) |
| npm | `npm.package.request.deprecated` | 16 | [Source 1](<https://www.npmjs.com/package/request>) |
| npm | `osv.npm.request` | 16 | [Source 1](<https://osv.dev/vulnerability/GHSA-p8p7-x288-28g6>) |
| npm | `npm.package.boom.deprecated` | 14 | [Source 1](<https://www.npmjs.com/package/boom>), [Source 2](<https://registry.npmjs.org/boom/latest>) |
| npm | `npm.package.abab.deprecated` | 13 | [Source 1](<https://www.npmjs.com/package/abab>), [Source 2](<https://registry.npmjs.org/abab/latest>) |
| npm | `npm.package.cryptiles.deprecated` | 13 | [Source 1](<https://www.npmjs.com/package/cryptiles>), [Source 2](<https://registry.npmjs.org/cryptiles/latest>) |
| npm | `npm.package.sntp.deprecated` | 13 | [Source 1](<https://www.npmjs.com/package/sntp>), [Source 2](<https://registry.npmjs.org/sntp/latest>) |
| pypi | `npm.package.lodash-isequal.deprecated` | 3 | [Source 1](<https://www.npmjs.com/package/lodash.isequal>), [Source 2](<https://registry.npmjs.org/lodash.isequal/latest>) |
| pypi | `npm.package.are-we-there-yet.eol` | 1 | [Source 1](<https://www.npmjs.com/package/are-we-there-yet>), [Source 2](<https://registry.npmjs.org/are-we-there-yet/latest>) |
| pypi | `npm.package.gauge.eol` | 1 | [Source 1](<https://www.npmjs.com/package/gauge>), [Source 2](<https://registry.npmjs.org/gauge/latest>) |
| pypi | `npm.package.inflight.deprecated` | 1 | [Source 1](<https://www.npmjs.com/package/inflight>), [Source 2](<https://registry.npmjs.org/inflight/latest>) |
| pypi | `npm.package.lodash-get.deprecated` | 1 | [Source 1](<https://www.npmjs.com/package/lodash.get>), [Source 2](<https://registry.npmjs.org/lodash.get/latest>) |
| pypi | `npm.package.npmlog.eol` | 1 | [Source 1](<https://www.npmjs.com/package/npmlog>), [Source 2](<https://registry.npmjs.org/npmlog/latest>) |

## Limits

A source inventory differs from the packages and versions in a deployed application. The JavaScript catalog includes both production and development dependencies. Unversioned packages and unresolved manifest entries can be missed.
The audit sampled 30 findings using SHA-256 order with seed `ebb-repo-scan-2026-12-05`. It found 3 correct, 0 wrong-version, 27 development-only, and 0 unused findings. The share outside the confirmed production findings was 90.0%.
The tables retain every original finding, including the ones audited in the sample.
