---
title: Ubuntu Pro and ESM service tiers
description: How support context answers differ by Ubuntu archive component and support plan.
layout: doc
permalink: /spec/ubuntu-esm-depth/
---

The bundled data carries [support context](support-context.md) claims for a fixed cohort of Ubuntu source packages: `nginx`, `pcre3` and `redis` on 22.04, 24.04 and 26.04. Each claim covers only the builds that Launchpad recorded in one archive component of one release.

| Term                | Layer             | Context `plan` | Main             | Universe         |
| ------------------- | ----------------- | -------------- | ---------------- | ---------------- |
| Standard            | `distribution`    | none           | `supported`      | `unsupported`    |
| ESM Infra           | `managed-service` | `esm-infra`    | with entitlement | no claim         |
| ESM Apps            | `managed-service` | `esm-apps`     | no claim         | with entitlement |
| Legacy add-on       | `commercial`      | `esm-legacy`   | with entitlement | with entitlement |

Paid terms need `context.provider` set to `ubuntu-pro`, a matching `plan` and `entitlement: "active"`. An inactive entitlement reports `not-covered`. A missing plan reports `unknown`. `context.release` is required, because a package can move between components: `pcre3` is in Main on 22.04 and in Universe on 24.04.

```js
import { check } from "@velella/ebb";

check("pkg:deb/ubuntu/redis", "5:6.0.16-1ubuntu1.2", {
  context: {
    distribution: "ubuntu",
    release: "22.04",
    provider: "ubuntu-pro",
    plan: "esm-apps",
    entitlement: "active",
  },
});
```

Other packages, `restricted` and `multiverse`, and per-architecture differences are not covered and report `unknown`. Dates come from distro-info-data and terms from [Ubuntu's ESM page](https://ubuntu.com/security/esm). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/ubuntu-esm-depth.json) lists verified and unresolved keys.
