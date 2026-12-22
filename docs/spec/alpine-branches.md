---
title: Alpine branches and repositories
description: How support context answers differ by Alpine branch, repository, architecture and package revision.
layout: doc
permalink: /spec/alpine-branches/
---

The bundled data carries [support context](support-context.md) claims for a fixed cohort of Alpine packages: `nginx`, `postgresql17` and `redis` in `main` and `community`, on 3.21 through 3.25, for `x86_64` and `aarch64`. Each claim names the exact builds that the APK index listed for one branch, repository and architecture.

```js
import { check } from "@velella/ebb";

check("pkg:apk/alpine/nginx", "1.28.3-r12", {
  context: { distribution: "alpine", release: "3.22", repository: "main", architecture: "x86_64" },
});
```

All four context fields are required. A package can move between repositories from one branch to the next: `postgresql17` is in `main` on 3.24 and in `community` on 3.25.

`main` is supported until the branch end date and then reports `end-of-life`. `community` is supported until its own date in the Alpine release feed and then reports `unsupported`. Without `asOf`, a window that was already closed when the data was captured reports its closed state.

`edge` and `testing` have no published end date, so they report `unknown`, as do other packages, architectures and builds that no captured index listed. Dates come from [releases.json](https://alpinelinux.org/releases.json) and policy from [Alpine releases](https://alpinelinux.org/releases/). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/alpine-branches.json) lists verified and unresolved keys.
