---
title: Official image base distributions
description: Resolve a Docker Official Images tag to its base distribution and check that release in Ebb.
layout: doc
permalink: /image-variants/
---

[Compare Python and Node.js image tags](/images/) by runtime and base OS support.

For `FROM node:22`, the bundled snapshot maps the tag to Debian 12 (Bookworm). The Debian project schedules the end of Bookworm LTS for June 30, 2028. The end date applies to the [architectures covered by Debian LTS](https://www.debian.org/releases/bookworm/).

```js
import { check } from "@velella/ebb";
import { baseImageOf } from "@velella/ebb/image-variants";
const base = baseImageOf("pkg:docker/library/node", "22");
if (base.status === "known") {
  const { matches } = check(base.purl, base.version);
  console.log(matches.find((match) => match.ruleId === "container.host-debian.eol-12")?.date);
}
```

The Node.js package reads the tables offline, on first use. Pass the exact unversioned image PURL and literal tag, such as `pkg:docker/library/node` with `22-bookworm`. Use `pkg:docker/mcr.microsoft.com/windows/servercore` for the MCR Server Core image. For a verified manifest use its full tag and digest, such as `22@sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e`. Unresolved tags and digests return `{ status: "unknown" }`. A tag whose architectures or shared definitions point to different OS releases also returns `unknown`.

Use `codename("ubuntu", "noble")` for Ubuntu 24.04 and `codenamesOf("nodejs-lts")` for all recorded Node.js LTS names. The lookup families are `debian`, `ubuntu`, and `nodejs-lts`.

Use `nextCodename("debian", "bookworm")` to find the release that follows a base distribution codename. A known result carries the successor's `codename`, `version`, `releasedAt` (the UTC day of its initial release) and the vendor `source` with its `accessedAt` day:

```js
import { nextCodename } from "@velella/ebb/image-variants";
const next = nextCodename("debian", "bookworm");
if (next.status === "known") console.log(next.codename, next.version, next.releasedAt); // trixie 13 2025-08-09
```

Codenames that are unknown, still in testing, or lack a vendor source return `{ status: "unknown" }`. Only Debian successors published by the Debian project are recorded today.

## Coverage and refresh

The table includes official Fedora, Rocky Linux, AlmaLinux and Oracle Linux images alongside the existing Alpine, Debian and Ubuntu variants. Its [pinned Official Images commit](https://github.com/docker-library/official-images/tree/56f2a55d11088aa87768b9ff77a934584f5bcefd/library) identifies the Docker library files used for this snapshot.

The table also records published openSUSE Leap, FreeBSD and Windows Server base image tags. The publisher or registry URL appears in `source.url`. The repository, commit and path identify the archived response. The base mapping describes the contained OS line. For Windows containers, Microsoft publishes a separate [base image servicing calendar](https://learn.microsoft.com/en-us/virtualization/windowscontainers/deploy-containers/base-image-lifecycle). See the [OS coverage inventory](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/os-releases.json) for sampled images and supported version formats.

Caddy and Traefik list a generic Alpine directory with no release line, and their Windows variants fall outside the table's supported families. ClickHouse, Couchbase, CouchDB, MySQL, and ZooKeeper list application version directories. PHP records its release codename in a parent directory above the build profile. Tomcat uses Temurin base-image names with a distribution suffix. Both library files have snapshot hashes, and the importer leaves their tags unresolved. phpMyAdmin lists build profiles, and Redis lists family names without release lines. Cassandra and RabbitMQ use product or generic distribution directories, and Elasticsearch uses one product directory. Their definitions are recorded in the snapshot. Tags lacking release-level evidence stay unknown.

The [pinned JVM image definitions](https://github.com/docker-library/official-images/tree/56f2a55d11088aa87768b9ff77a934584f5bcefd/library) resolve `eclipse-temurin` tags with an explicit supported base release. The snapshot records the definitions of `amazoncorretto` and `azul-zulu`, whose relevant directories give no release of a supported base family.

The [weekly importer](/importers/) checks the official library file hashes every Tuesday and opens a pull request with a table draft when they change. The source has a seven-day freshness target.

The static API publishes [image variants](https://velella.sh/ebb/api/v1/image-variants.json) and [release codenames](https://velella.sh/ebb/api/v1/codenames.json). The [API index](https://velella.sh/ebb/api/v1/index.json) lists their SHA-256 hashes. See the [table formats](/formats/image-variants-v1/) for the source and lookup semantics.
