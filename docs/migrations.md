---
title: Migration guides for inflight and uuid
description: Check a locked dependency with Ebb and test request coalescing or UUID generation before switching packages.
layout: doc
permalink: /migrations/
---

Use [ebb replacement](/cli/) with the version in your lockfile. Ebb 0.2.7 reports [structured targets](/successors/) offline. It has no `ebb migrate` command and makes no edits. For a transitive dependency, start by upgrading the parent that imports it.

We ranked the 30 [reviewed canary findings](https://github.com/velella-sh/ebb/blob/v0.2.7/tools/repo-scan/canary-sample.json) by rule, counting repeated lockfile occurrences. Only two rules with a named successor or upgrade appeared more than once. All five inflight findings came from React, so the counts measure sample frequency, not adoption across projects.

| Rank | Findings | Example input | What to verify |
| --- | ---: | --- | --- |
| 1 | 5 | inflight 1.0.6 | Concurrent callers share work and can retry after failure |
| 2 | 3 | uuid 8.3.2 | The module loader accepts the import and IDs remain version 4 |

Run each JavaScript block as a separate `.mjs` file on Node.js 22 with the indicated package installed. The assertions pass silently.

## Replace inflight with lru-cache

```sh
ebb replacement pkg:npm/inflight@1.0.6 --json
```

Look for `pkg:npm/lru-cache` with kind `successor`. The [npm deprecation notice](https://registry.npmjs.org/inflight) recommends lru-cache for keyed requests. This example uses [lru-cache 11.6.3](https://github.com/isaacs/node-lru-cache/tree/v11.6.3) to hold only pending promises. Move each callback consumer to await the shared result or handle its rejection. Include every input that changes the result, including tenant identity, in the key.

```js
import assert from "node:assert/strict";
import { LRUCache } from "lru-cache";

const pending = new LRUCache({ max: 100 });
function once(key, load) {
  const existing = pending.get(key);
  if (existing) return existing;
  const task = Promise.resolve().then(load).finally(() => {
    if (pending.peek(key) === task) pending.delete(key);
  });
  pending.set(key, task);
  return task;
}

let calls = 0;
const load = () => ++calls;
assert.deepEqual(await Promise.all([once("a", load), once("a", load)]), [1, 1]);
assert.equal(await once("a", load), 2);
await assert.rejects(once("a", () => Promise.reject(new Error("offline"))), /offline/);
assert.equal(await once("a", load), 3);
assert.equal(pending.size, 0);
```

At capacity the cache can evict a pending key. A later caller may start another request. If duplicates are unacceptable, bound concurrency before starting work. The identity check prevents an older completion from deleting a newer request.

## Upgrade uuid by module format

```sh
ebb replacement pkg:npm/uuid@8.3.2 --json
```

Both `upgrade` entries point to `pkg:npm/uuid`. The [npm notice](https://registry.npmjs.org/uuid/10.0.0) directs ESM users to the latest release and CommonJS users to [uuid 11](https://github.com/uuidjs/uuid/blob/v11.1.0/README.md). Check which loader runs your built application before updating the lockfile. Version 12 and later are ESM only.

For ESM, replace deep imports such as `uuid/v4` with a named import. This fixture uses [uuid 14.0.3](https://github.com/uuidjs/uuid/blob/v14.0.3/README.md) and checks the format without pinning a random value.

```js
import assert from "node:assert/strict";
import { v4, validate, version } from "uuid";

const id = v4();
assert.ok(validate(id));
assert.equal(version(id), 4);
```
