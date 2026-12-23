---
title: Hex release retirements
description: How support context reports retired and reinstated Hex releases for Elixir and Erlang packages.
layout: doc
permalink: /spec/hex-retirements/
---

The bundled data carries upstream [support context](support-context.md) claims for the retired releases of a fixed cohort of public Hex packages: `cowlib`, `ex_doc`, `hackney`, `phoenix_live_view`, `plug` and `tesla`.

```js
import { check } from "@velella/ebb";

check("pkg:hex/plug", "1.20.1", { context: {} }); // upstream: unsupported
check("pkg:hex/plug", "1.20.2", { context: {} }); // upstream: unknown
```

Support context is only attached when the caller passes `context`. A retired release can still be resolved and installed, so a retirement is the publisher's recommendation: it does not change the lifecycle rules that match a version.

The first condition carries the Hex reason code (`other`, `invalid`, `security`, `deprecated` or `renamed`; a code Ebb does not know stays a number). A second condition quotes the publisher's message when there is one. The message is unverified guidance, not a checked replacement.

Hex does not publish when a release was retired, so `effectiveFrom` is the day Ebb first observed it. When a later complete observation shows the release is no longer retired, the claim stays and gains `withdrawnOn`: `asOf` before that day still reports the retirement, and a query without `asOf` reports `unknown`.

Other packages, private repositories and versions never observed as retired report `unknown`, which does not mean supported. Data comes from the [Hex repository](https://repo.hex.pm/versions) and the meaning of retirement from [mix hex.retire](https://hexdocs.pm/hex/Mix.Tasks.Hex.Retire.html). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/hex-retirements.json) lists verified and unresolved keys.
