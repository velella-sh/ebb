---
title: Managed PostgreSQL depth
description: Minor retirement, conditional charges and forced upgrades for managed PostgreSQL on three providers.
layout: doc
permalink: /spec/managed-database-depth/
---

PostgreSQL rules for Amazon RDS, Cloud SQL and Azure Database carry `consequences` milestones as defined by the [lifecycle consequences contract](https://velella.sh/ebb/spec/lifecycle-consequences/).

- Standard end is `maintenance-end`. RDS minor versions have their own dates, which can differ within one major.
- A charge is a `billing` milestone and an automatic upgrade is a `forced-upgrade` milestone. Both are `conditional`: they report `uncertain` once they start, because enrollment and opt-out state are unknown. Ebb never asserts a bill.
- A milestone exists only when the provider states the policy. Cloud SQL and Azure publish no minor retirement date, so none is inferred.
- Only rules that pass the evidence gates gain milestones. Cloud SQL and Azure PostgreSQL 14 standard-end rules do not yet, so they carry none.
- A moved date replaces only its own milestone, and the milestone `note` keeps the previous date.

Coverage, unresolved versions, skipped scopes and source age are recorded in `metrics/coverage/managed-database-depth.json`. The `managed-database-depth-7` acceptance key checks the packed candidate with `check()`.
