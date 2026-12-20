---
title: "Server software and database coverage"
description: "Coverage before and after adding verified server and database lifecycle rules."
layout: doc
permalink: /server-software-coverage/
---

Coverage is measured against 17 prioritized products in the December 20, 2026 endoflife.date catalog. The catalog supplies identities and release lines. Maintainers supply lifecycle claims. The [coverage report](../metrics/coverage/server-software.json) records the baseline commit, the ranked products, the publisher policies, and the verdicts checked against the installed npm tarball.

| Cohort | Products with rules | Catalog lines with rules | Products with official image rules |
| --- | ---: | ---: | ---: |
| Server software | 0 → 7 of 11 | 0 → 62 of 297 | 1 → 2 |
| Databases | 0 → 6 of 6 | 0 → 21 of 75 | 0 → 2 |

Docker Hub pull totals and Artifact Hub subscriptions inform the order within each cohort. Pull totals include repeated and automated downloads. Chart subscriptions are voluntary. The report preserves product-specific sources and distinguishes those signals from installation counts.

The new official image rules cover selected Docker Library tags for Tomcat, RabbitMQ, Cassandra, and Elasticsearch. The Docker definitions establish the tag-to-version link. For example, a Cassandra 3.11 tag can inherit the release line’s end-of-life date, while a moving major tag can point to a different minor line.

The report records why nginx, Kafka, Jenkins, and GitLab remain outside the rule batch. Its notes also identify support scopes with commercial or account-specific terms, including RabbitMQ, Vault Enterprise, Oracle Database, and SQL Server. The Oracle rules describe the published Premier Support phase for 18c and 21c and preserve the publisher’s month precision.
