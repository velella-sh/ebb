---
layout: default
title: Bioconductor releases and package sets
permalink: /spec/bioconductor-lifecycle/
---

# Bioconductor releases and package sets

`requirementsOf()` answers the R line of a Bioconductor release and of a listed package version. The rows are [compatibility rows](https://velella.sh/ebb/api/v1/schemas/compat.v1.schema.json).

- A release is `pkg:generic/bioconductor` with its version, such as `3.22`. Its row cites an archived copy of the release announcements and names the announcement.
- A package is `pkg:bioconductor/<name>` with the exact version its release index lists. Names are case-sensitive. The package rows cover a fixed set of software packages.
- A row starts on its release date. It has no date when the announcements and `config.yaml` disagree on it.
- The development version is not a row.
- A package missing from a later index is not retired. Earlier rows stay. A missing archive, a missing package and an official removal are reported apart in coverage, and none of them creates a lifecycle claim.

The sources are the [release announcements](https://bioconductor.org/about/release-announcements/), [`config.yaml`](https://bioconductor.org/config.yaml), the [removed packages](https://bioconductor.org/about/removed-packages/) and the public `PACKAGES` index of each release. No package code is installed or run. [Coverage](https://github.com/velella-sh/ebb/blob/main/metrics/coverage/bioconductor-lifecycle.json) lists verified and unresolved keys.
