---
title: Maven relocations
description: How replacementsFor follows the group, artifact and version changes published in Maven POMs.
layout: doc
permalink: /spec/maven-relocations/
---

The bundled data carries relocation rules read from the `distributionManagement/relocation` element of published POMs.

```js
import { replacementsFor } from "@velella/ebb";

const [moved] = replacementsFor("pkg:maven/org.apache.activemq/artemis-server", "2.50.0");
moved.purl; // pkg:maven/org.apache.artemis/artemis-server
moved.relocation.stop; // resolved
```

A relocation moves coordinates. It does not say that the old release reached end of life, and the rule names no date.

`replacementsFor` returns the last evidenced target. Its `relocation.hops` list each step as the source and target package URLs with their versions and the POM that declares the move. A coordinate or version the POM omits keeps the source value. A query's `classifier` and `type` qualifiers carry over to the target.

`relocation.stop` says why the traversal ended:

| Stop | Meaning |
| --- | --- |
| `resolved` | No further relocation rule applies to the target. |
| `cycle` | The next step returns to a package version already on the path. |
| `missing-pom` | A further rule matches but cites no POM. |
| `depth-limit` | Eight hops were followed. |

Queries stay offline. Each rule covers only the versions whose POMs were read. An empty result does not mean that an artifact never moved.

The importer promotes nothing from a POM that declares an external entity or uses an unresolved property, that changes only the version, or whose target Maven Central does not publish. Data comes from [Maven Central](https://repo1.maven.org/maven2/) and the meaning of relocation from the [Maven relocation guide](https://maven.apache.org/guides/mini/guide-relocation.html). [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/maven-relocations.json) lists verified and unresolved keys.
