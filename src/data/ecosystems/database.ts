// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "database" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "database.postgresql.end-of-life-10",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=10.0.0|<11.0.0",
    event: "end-of-life",
    title: "PostgreSQL 10 is no longer a supported major version",
    summary:
      "The PostgreSQL Global Development Group lists 10 as unsupported: its final release was on 2022-11-10, so it receives no further bug or security fixes.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/postgresql",
        name: "PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "The PostgreSQL versioning policy lists major 15 as supported through 2027-11-11. Follow the major-upgrade procedure.",
      },
    ],
    deadline: "2022-11-10",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261029000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-29",
      },
    ],
    provenance: {
      observedAt: "2026-10-29",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "A PostgreSQL data directory written by one major version cannot be started by another. Changing the image tag of a service that has a volume will fail or, worse, start with an empty database.",
        "Upgrade with pg_upgrade or a dump and restore (pg_dumpall, then psql), and move to a supported major in one planned change instead of one major at a time unless the tool you use requires it.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every PostgreSQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database cluster",
          instructions:
            "Run the upgrade with pg_upgrade or restore a dump into a new instance on the target major version. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old PostgreSQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended PostgreSQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.postgresql.end-of-life-11",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=11.0.0|<12.0.0",
    event: "end-of-life",
    title: "PostgreSQL 11 is no longer a supported major version",
    summary:
      "The PostgreSQL Global Development Group lists 11 as unsupported: its final release was on November 9, 2023, so it receives no further bug or security fixes. A database image tag or managed engine_version on this line runs unsupported software.",
    severity: "high",
    replacement: "PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/postgresql",
        name: "PostgreSQL 16",
        kind: "upgrade",
        vers: "vers:semver/>=16.0.0|<17.0.0",
        note: "PostgreSQL lists major 16 as supported through 2028-11-09. Follow its major-upgrade procedure.",
      },
    ],
    deadline: "2023-11-09",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-22",
      },
      {
        title: "endoflife.date: PostgreSQL",
        url: "https://endoflife.date/postgresql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://endoflife.date/postgresql",
        archivedAt: "2026-10-22",
      },
    ],
    provenance: {
      observedAt: "2026-10-22",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "A PostgreSQL data directory written by one major version cannot be started by another. Changing the image tag of a service that has a volume will fail or, worse, start with an empty database.",
        "Upgrade with pg_upgrade or a dump and restore (pg_dumpall, then psql), and move to a supported major in one planned change instead of one major at a time unless the tool you use requires it.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every PostgreSQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database cluster",
          instructions:
            "Run the upgrade with pg_upgrade or restore a dump into a new instance on the target major version. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old PostgreSQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended PostgreSQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.postgresql.end-of-life-12",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=12.0.0|<13.0.0",
    event: "end-of-life",
    title: "PostgreSQL 12 is no longer a supported major version",
    summary:
      "The PostgreSQL Global Development Group lists 12 as unsupported: its final release was on November 21, 2024, so it receives no further bug or security fixes. A database image tag or managed engine_version on this line runs unsupported software.",
    severity: "high",
    replacement: "PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/postgresql",
        name: "PostgreSQL 16",
        kind: "upgrade",
        vers: "vers:semver/>=16.0.0|<17.0.0",
        note: "PostgreSQL lists major 16 as supported through 2028-11-09. Follow its major-upgrade procedure.",
      },
    ],
    deadline: "2024-11-21",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-22",
      },
      {
        title: "endoflife.date: PostgreSQL",
        url: "https://endoflife.date/postgresql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://endoflife.date/postgresql",
        archivedAt: "2026-10-22",
      },
    ],
    provenance: {
      observedAt: "2026-10-22",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "A PostgreSQL data directory written by one major version cannot be started by another. Changing the image tag of a service that has a volume will fail or, worse, start with an empty database.",
        "Upgrade with pg_upgrade or a dump and restore (pg_dumpall, then psql), and move to a supported major in one planned change instead of one major at a time unless the tool you use requires it.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every PostgreSQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database cluster",
          instructions:
            "Run the upgrade with pg_upgrade or restore a dump into a new instance on the target major version. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old PostgreSQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended PostgreSQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.postgresql.end-of-life-13",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=13.0.0|<14.0.0",
    event: "end-of-life",
    title: "PostgreSQL 13 is no longer a supported major version",
    summary:
      "The PostgreSQL Global Development Group lists 13 as unsupported: its final release was on November 13, 2025, so it receives no further bug or security fixes. A database image tag or managed engine_version on this line runs unsupported software.",
    severity: "high",
    replacement: "PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/postgresql",
        name: "PostgreSQL 16",
        kind: "upgrade",
        vers: "vers:semver/>=16.0.0|<17.0.0",
        note: "PostgreSQL lists major 16 as supported through 2028-11-09. Follow its major-upgrade procedure.",
      },
    ],
    deadline: "2025-11-13",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-22",
      },
      {
        title: "endoflife.date: PostgreSQL",
        url: "https://endoflife.date/postgresql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261022000000/https://endoflife.date/postgresql",
        archivedAt: "2026-10-22",
      },
    ],
    provenance: {
      observedAt: "2026-10-22",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "A PostgreSQL data directory written by one major version cannot be started by another. Changing the image tag of a service that has a volume will fail or, worse, start with an empty database.",
        "Upgrade with pg_upgrade or a dump and restore (pg_dumpall, then psql), and move to a supported major in one planned change instead of one major at a time unless the tool you use requires it.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every PostgreSQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database cluster",
          instructions:
            "Run the upgrade with pg_upgrade or restore a dump into a new instance on the target major version. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old PostgreSQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended PostgreSQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.postgresql.end-of-life-14",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=14.0.0|<15.0.0",
    event: "end-of-life",
    title: "PostgreSQL 14 is end-of-life",
    summary:
      "The PostgreSQL Global Development Group lists 14 as unsupported following its final release on 2026-11-12. The community no longer issues bug or security fixes for this major version.",
    severity: "high",
    replacement: "PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/postgresql",
        name: "PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "The PostgreSQL versioning policy lists major 15 as supported through 2027-11-11. Follow the major-upgrade procedure.",
      },
    ],
    deadline: "2026-11-12",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-12-02",
        archiveUrl: "https://web.archive.org/web/20261024000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-24",
      },
    ],
    provenance: {
      observedAt: "2026-10-24",
      reviewedAt: "2026-12-02",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "A PostgreSQL data directory written by one major version cannot be started by another. Changing the image tag of a service that has a volume will fail or, worse, start with an empty database.",
        "Upgrade with pg_upgrade or a dump and restore (pg_dumpall, then psql), and move to a supported major in one planned change instead of one major at a time unless the tool you use requires it.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every PostgreSQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database cluster",
          instructions:
            "Run the upgrade with pg_upgrade or restore a dump into a new instance on the target major version. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old PostgreSQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended PostgreSQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.postgresql.end-of-life-15",
    ecosystem: "database",
    purl: "pkg:generic/postgresql",
    vers: "vers:semver/>=15.0.0|<16.0.0",
    event: "scheduled-end-of-life",
    title: "PostgreSQL 15 reaches end of life on 2027-11-11",
    summary:
      "The PostgreSQL Global Development Group lists 2027-11-11 as the final release date for major version 15. Community bug and security fixes end after that release.",
    severity: "low",
    deadline: "2027-11-11",
    sources: [
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "database.mysql.end-of-life-5.7",
    ecosystem: "database",
    purl: "pkg:generic/mysql",
    vers: "vers:semver/>=5.7.0|<5.8.0",
    event: "end-of-life",
    title: "MySQL 5.7 is end-of-life",
    summary:
      "MySQL 5.7 reached end of life on 2023-10-31 and no longer receives security or bug fixes from Oracle. The mysql.com lifecycle page could not be read when this rule was reviewed (it refuses automated requests), so the date is taken from the endoflife.date record for MySQL.",
    severity: "high",
    replacement: "MySQL 8.4 LTS or later",
    replacements: [
      {
        purl: "pkg:generic/mysql",
        name: "MySQL 8.4 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=8.4.0|<8.5.0",
        note: "Oracle recommends MySQL 8.4 LTS. Review the supported upgrade path and back up data.",
      },
    ],
    deadline: "2023-10-31",
    sources: [
      {
        title: "MySQL supported platforms and lifecycle",
        url: "https://www.mysql.com/support/supportedplatforms/database.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261107000000/https://www.mysql.com/support/supportedplatforms/database.html",
        archivedAt: "2026-11-07",
      },
      {
        title: "endoflife.date: MySQL",
        url: "https://endoflife.date/mysql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://endoflife.date/mysql",
        archivedAt: "2026-11-07",
      },
      {
        title: "MySQL release retirement and upgrade notices",
        url: "https://www.mysql.com/support/eol-notice.html",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "MySQL does not support skipping major release lines on upgrade. MySQL 5.7 must move to 8.0 before 8.4; 8.0 can move to 8.4 in place.",
        "A MySQL data directory is upgraded by the new server on first start and cannot be started by the old version again, so a backup is the only way back.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every MySQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database server",
          instructions:
            "Run mysqlcheck or the MySQL Shell upgrade checker against the old server, fix what it reports, then start the target version on the same data directory, or restore a logical dump into a new instance. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old MySQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MySQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.mysql.end-of-life-8.0",
    ecosystem: "database",
    purl: "pkg:generic/mysql",
    vers: "vers:semver/>=8.0.0|<8.1.0",
    event: "end-of-life",
    title: "MySQL 8.0 is end-of-life",
    summary:
      "MySQL 8.0 reached end of life on 2026-04-30 and no longer receives security or bug fixes from Oracle. The mysql.com lifecycle page could not be read when this rule was reviewed (it refuses automated requests), so the date is taken from the endoflife.date record for MySQL.",
    severity: "high",
    replacement: "MySQL 8.4 LTS or later",
    replacements: [
      {
        purl: "pkg:generic/mysql",
        name: "MySQL 8.4 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=8.4.0|<8.5.0",
        note: "Oracle recommends MySQL 8.4 LTS. Review the supported upgrade path and back up data.",
      },
    ],
    deadline: "2026-04-30",
    sources: [
      {
        title: "MySQL supported platforms and lifecycle",
        url: "https://www.mysql.com/support/supportedplatforms/database.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261107000000/https://www.mysql.com/support/supportedplatforms/database.html",
        archivedAt: "2026-11-07",
      },
      {
        title: "endoflife.date: MySQL",
        url: "https://endoflife.date/mysql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://endoflife.date/mysql",
        archivedAt: "2026-11-07",
      },
      {
        title: "MySQL release retirement and upgrade notices",
        url: "https://www.mysql.com/support/eol-notice.html",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "MySQL does not support skipping major release lines on upgrade. MySQL 5.7 must move to 8.0 before 8.4; 8.0 can move to 8.4 in place.",
        "A MySQL data directory is upgraded by the new server on first start and cannot be started by the old version again, so a backup is the only way back.",
        "For managed databases, engine_version changes do not apply major upgrades unless allow_major_version_upgrade is set; plan the maintenance window before applying.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup or snapshot of every MySQL instance in the reported files before changing any version. A major version change is not reversible by changing the version back.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the database server",
          instructions:
            "Run mysqlcheck or the MySQL Shell upgrade checker against the old server, fix what it reports, then start the target version on the same data directory, or restore a logical dump into a new instance. On a managed database, upgrade through a snapshot restore or a reviewed engine_version change with allow_major_version_upgrade.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in Compose files, or engine_version in Terraform, to the release in the replacement. Do this in every file and environment that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ORMs, CI service containers, and local setup documentation that assume the old MySQL version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MySQL image tag after the change.",
        },
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new engine_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the engine_version change is the only database change, and that it is intended.",
        },
      ],
    },
  },
  {
    id: "database.redis.end-of-life-7.0",
    ecosystem: "database",
    purl: "pkg:generic/redis",
    vers: "vers:semver/>=7.0.0|<7.1.0",
    event: "end-of-life",
    title: "Redis 7.0 is end-of-life",
    summary:
      "Redis 7.0 reached end of life on 2024-07-29 and no longer receives fixes from the vendor: the Redis Open Source supported-versions table drops it, and 7.0.15 from 2024-01-09 is the last patch for the line.",
    severity: "high",
    replacement: "Redis 7.4 or later",
    replacements: [
      {
        purl: "pkg:generic/redis",
        name: "Redis 7.4",
        kind: "upgrade",
        vers: "vers:semver/>=7.4.0|<7.5.0",
        note: "The Redis release policy lists 7.4 in extended maintenance through 2029-12-01.",
      },
    ],
    deadline: "2024-07-29",
    sources: [
      {
        title: "Redis Open Source version management",
        url: "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261029000000/https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        archivedAt: "2026-10-29",
      },
      {
        title: "endoflife.date: Redis",
        url: "https://endoflife.date/redis",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261029000000/https://endoflife.date/redis",
        archivedAt: "2026-10-29",
      },
    ],
    provenance: {
      observedAt: "2026-10-29",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Redis persists data in RDB snapshots and the AOF log; a dataset written by a newer server cannot be read by an older one, so a backup taken before the upgrade is the only way back.",
        "Replication and ACL behavior changed across the 7.x minor lines; read the release notes for every minor you cross and move traffic to an upgraded replica before switching over.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume, or restore the backup into a fresh one.",
        "Managed Redis services such as ElastiCache and Memorystore name their own engine version and are not matched by this rule; check their support policy separately.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified RDB snapshot (BGSAVE) or copy the AOF and its directory for every Redis instance in the reported files before changing any version. Keep the backup until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-server",
          title: "Upgrade the Redis server",
          instructions:
            "Start the target Redis version against the existing data directory on a staging instance, or as a replica of the current server, and check the log and INFO for load errors. On Compose, change the image tag and confirm the container starts with the same volume.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs Redis, including overrides, to the release in the replacement. Do this in every environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update Redis client libraries, ACL users that depend on renamed commands, and CI service containers or local setup documentation that assume the old Redis version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended Redis image tag after the change.",
        },
        {
          command: "redis-cli INFO server",
          purpose: "Confirm redis_version on the running server reports the target release.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired Redis version line.",
        },
      ],
    },
  },
  {
    id: "database.azure-postgresql.standard-support-ended-11-to-13",
    ecosystem: "database",
    purl: "pkg:generic/azure-database-postgresql",
    vers: "vers:semver/>=11.0.0|<14.0.0",
    event: "end-of-support",
    title: "Azure Database for PostgreSQL 11, 12, and 13 are past standard support",
    summary:
      "The Azure Database for PostgreSQL version policy lists 2026-07-31 as the standard support end date for PostgreSQL 11, 12, and 13. After that date Azure offers only time-boxed Extended Support, and it does not allow new servers on those major versions.",
    severity: "high",
    replacement: "PostgreSQL 14 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-database-postgresql",
        name: "Azure PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:semver/>=15.0.0|<16.0.0",
        note: "Microsoft lists standard support through 2027-11-11. Check required major-upgrade steps.",
      },
    ],
    deadline: "2026-07-31",
    sources: [
      {
        title: "Azure Database for PostgreSQL version policy",
        url: "https://learn.microsoft.com/azure/postgresql/flexible-server/concepts-version-policy",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261026000000/https://learn.microsoft.com/azure/postgresql/flexible-server/concepts-version-policy",
        archivedAt: "2026-10-26",
      },
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-26",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "The version argument on azurerm_postgresql_flexible_server and azurerm_postgresql_server names the major version; changing it alone does not move an existing server or its data.",
        "Azure applies a major version upgrade through its managed upgrade operation. Take a backup or point-in-time restore point first, and do not treat changing version back as a rollback.",
        "Azure Extended Support keeps the server running after the standard support end date, but it is time-boxed and does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the server",
          instructions:
            "Take a verified backup or point-in-time restore point of every Azure Database for PostgreSQL server reported, before changing its major version.",
          targets: "all",
        },
        {
          id: "upgrade-server",
          title: "Upgrade the server to a supported major",
          instructions:
            "Upgrade the server to PostgreSQL 14 or later with Azure's major version upgrade, or restore the backup into a new flexible server on the replacement major and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change version in every azurerm_postgresql_flexible_server and azurerm_postgresql_server block that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update PostgreSQL drivers, ORMs, extensions, and Azure networking or identity settings that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new version argument.",
        },
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the version change is intended and is the only server change.",
        },
        {
          command: 'az postgres flexible-server list --query "[].{name:name, version:version}"',
          purpose: "Confirm each reported flexible server now reports a supported PostgreSQL major version.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses a PostgreSQL image tag that matches the replacement.",
        },
      ],
    },
  },
  {
    id: "database.azure-mysql.standard-support-ended-5.7",
    ecosystem: "database",
    purl: "pkg:generic/azure-database-mysql",
    vers: "vers:semver/>=5.7.0|<5.8.0",
    event: "end-of-support",
    title: "Azure Database for MySQL 5.7 is past standard support",
    summary:
      "The Azure Database for MySQL version support policy lists 2026-09-30 as the standard support end date for MySQL 5.7. Azure moves the server to paid Extended Support on 2026-10-01; the MySQL community retired 5.7 on 2023-10-31. The mysql.com lifecycle page refuses automated requests (HTTP 403), so the community date is taken from the endoflife.date record for MySQL.",
    severity: "high",
    replacement: "MySQL 8.0 or later",
    replacements: [
      {
        purl: "pkg:generic/azure-database-mysql",
        name: "Azure MySQL 8.4",
        kind: "upgrade",
        vers: "vers:semver/>=8.4.0|<8.5.0",
        note: "Microsoft lists the Azure MySQL 8.4 line as generally available. Check upgrade steps from MySQL 5.7.",
      },
    ],
    deadline: "2026-09-30",
    sources: [
      {
        title: "Azure Database for MySQL version support policy",
        url: "https://learn.microsoft.com/en-us/azure/mysql/concepts-version-policy",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261107000000/https://learn.microsoft.com/en-us/azure/mysql/concepts-version-policy",
        archivedAt: "2026-11-07",
      },
      {
        title: "MySQL supported platforms and lifecycle",
        url: "https://www.mysql.com/support/supportedplatforms/database.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261107000000/https://www.mysql.com/support/supportedplatforms/database.html",
        archivedAt: "2026-11-07",
      },
      {
        title: "endoflife.date: MySQL",
        url: "https://endoflife.date/mysql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://endoflife.date/mysql",
        archivedAt: "2026-11-07",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "The version argument on azurerm_mysql_flexible_server and azurerm_mysql_server names the major version; changing it alone does not upgrade an existing server or its data.",
        "Upgrade through Azure's managed operation or restore into a new server on the replacement version. A failed upgrade is not reversed by changing version back.",
        "Azure Extended Support keeps MySQL 5.7 running after the standard support end date, but it is time-boxed and may be charged.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the server",
          instructions:
            "Take a verified backup or point-in-time restore point of every Azure Database for MySQL server reported, before changing its version.",
          targets: "all",
        },
        {
          id: "upgrade-server",
          title: "Upgrade the server to a supported version",
          instructions:
            "Upgrade the server to MySQL 8.0 or later through Azure's managed upgrade, or restore the backup into a new flexible server on the replacement version and move the application connection string.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change version in every azurerm_mysql_flexible_server and azurerm_mysql_server block that runs this database, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and authentication",
          instructions:
            "Update MySQL drivers, ORMs, and users that rely on mysql_native_password; MySQL 8.4 uses caching_sha2_password by default.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new version argument.",
        },
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the version change is intended and is the only server change.",
        },
        {
          command: 'az mysql flexible-server list --query "[].{name:name, version:version}"',
          purpose: "Confirm each reported flexible server now reports a supported MySQL version.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses a MySQL image tag that matches the replacement.",
        },
      ],
    },
  },
  {
    id: "database.google-cloud-sql-postgresql.extended-support-9.6-to-12",
    ecosystem: "database",
    purl: "pkg:generic/google-cloud-sql-postgresql",
    vers: "vers:semver/>=9.6.0|<13.0.0",
    event: "end-of-support",
    title: "Cloud SQL for PostgreSQL 9.6 through 12 are in extended support",
    summary:
      "The Cloud SQL for PostgreSQL version policy lists PostgreSQL 9.6, 10, 11, and 12 with extended support starting 2025-02-01 and deprecation on 2028-02-01. The PostgreSQL community no longer supports those majors, and Cloud SQL charges for extended support.",
    severity: "high",
    replacement: "PostgreSQL 14 or later",
    replacements: [
      {
        purl: "pkg:generic/google-cloud-sql-postgresql",
        name: "Cloud SQL PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:semver/>=15.0.0|<16.0.0",
        note: "Google lists standard support through 2028-02-01. Check supported intermediate major upgrades.",
      },
    ],
    deadline: "2025-02-01",
    sources: [
      {
        title: "Cloud SQL for PostgreSQL database versions and version policies",
        url: "https://cloud.google.com/sql/docs/postgres/db-versions",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://cloud.google.com/sql/docs/postgres/db-versions",
        archivedAt: "2026-10-26",
      },
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-26",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Cloud SQL moves an instance to extended support when the PostgreSQL community reaches end of life. Extended support is time-boxed to three years and is charged from 2025-05-01.",
        "Changing database_version can upgrade the instance in place or recreate it, depending on the target. Read the plan before applying and take a backup first.",
        "A major version upgrade cannot be reversed by changing database_version back; restore the backup instead.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the instance",
          instructions:
            "Take an on-demand backup of every Cloud SQL for PostgreSQL instance reported, before changing its major version.",
          targets: "all",
        },
        {
          id: "upgrade-instance",
          title: "Upgrade the instance",
          instructions:
            "Upgrade the instance to PostgreSQL 14 or later with Cloud SQL's in-place major version upgrade, or restore the backup into a new instance on the replacement major and move the application connection string.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change database_version in every google_sql_database_instance and google_sql_source_representation_instance block that runs this database, using the POSTGRES_ prefix for the replacement major.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update PostgreSQL drivers, ORMs, extensions, and any maintenance or backup automation that names the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new database_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the database_version change is intended and is the only instance change.",
        },
        {
          command: 'gcloud sql instances list --format="table(name,databaseVersion)"',
          purpose: "Confirm each reported instance now reports a supported PostgreSQL database version.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses a PostgreSQL image tag that matches the replacement.",
        },
      ],
    },
  },
  {
    id: "database.google-cloud-sql-postgresql.extended-support-13",
    ecosystem: "database",
    purl: "pkg:generic/google-cloud-sql-postgresql",
    vers: "vers:semver/>=13.0.0|<14.0.0",
    event: "end-of-support",
    title: "Cloud SQL for PostgreSQL 13 is in extended support",
    summary:
      "The Cloud SQL for PostgreSQL version policy lists PostgreSQL 13 with extended support starting 2026-02-01 and deprecation on 2029-02-01. The PostgreSQL community no longer supports 13, and Cloud SQL charges for extended support.",
    severity: "high",
    replacement: "PostgreSQL 14 or later",
    replacements: [
      {
        purl: "pkg:generic/google-cloud-sql-postgresql",
        name: "Cloud SQL PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:semver/>=15.0.0|<16.0.0",
        note: "Google lists standard support through 2028-02-01. Check supported intermediate major upgrades.",
      },
    ],
    deadline: "2026-02-01",
    sources: [
      {
        title: "Cloud SQL for PostgreSQL database versions and version policies",
        url: "https://cloud.google.com/sql/docs/postgres/db-versions",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://cloud.google.com/sql/docs/postgres/db-versions",
        archivedAt: "2026-10-26",
      },
      {
        title: "PostgreSQL versioning policy",
        url: "https://www.postgresql.org/support/versioning/",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://www.postgresql.org/support/versioning/",
        archivedAt: "2026-10-26",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Cloud SQL moves an instance to extended support when the PostgreSQL community reaches end of life. Extended support is time-boxed to three years and is charged.",
        "Changing database_version can upgrade the instance in place or recreate it, depending on the target. Read the plan before applying and take a backup first.",
        "A major version upgrade cannot be reversed by changing database_version back; restore the backup instead.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the instance",
          instructions:
            "Take an on-demand backup of every Cloud SQL for PostgreSQL 13 instance reported, before changing its major version.",
          targets: "all",
        },
        {
          id: "upgrade-instance",
          title: "Upgrade the instance",
          instructions:
            "Upgrade the instance to PostgreSQL 14 or later with Cloud SQL's in-place major version upgrade, or restore the backup into a new instance on the replacement major and move the application connection string.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change database_version in every google_sql_database_instance and google_sql_source_representation_instance block that runs this database, using the POSTGRES_ prefix for the replacement major.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update PostgreSQL drivers, ORMs, extensions, and any maintenance or backup automation that names PostgreSQL 13.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new database_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the database_version change is intended and is the only instance change.",
        },
        {
          command: 'gcloud sql instances list --format="table(name,databaseVersion)"',
          purpose: "Confirm each reported instance now reports a supported PostgreSQL database version.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses a PostgreSQL image tag that matches the replacement.",
        },
      ],
    },
  },
  {
    id: "database.google-cloud-sql-mysql.extended-support-5.6-to-5.7",
    ecosystem: "database",
    purl: "pkg:generic/google-cloud-sql-mysql",
    vers: "vers:semver/>=5.6.0|<5.8.0",
    event: "end-of-support",
    title: "Cloud SQL for MySQL 5.6 and 5.7 are in extended support",
    summary:
      "The Cloud SQL for MySQL version policy lists MySQL 5.6 and 5.7 with extended support starting 2025-02-01 and deprecation on 2028-02-01. Oracle no longer supports those release series, and Cloud SQL charges for extended support. The mysql.com lifecycle page refuses automated requests (HTTP 403), so the upstream dates are taken from the endoflife.date record for MySQL.",
    severity: "high",
    replacement: "MySQL 8.0 or later",
    replacements: [
      {
        purl: "pkg:generic/google-cloud-sql-mysql",
        name: "Cloud SQL MySQL 8.4",
        kind: "upgrade",
        vers: "vers:semver/>=8.4.0|<8.5.0",
        note: "Google names MySQL 8.4 as its default Cloud SQL major line. Check the required intermediate upgrade path.",
      },
    ],
    deadline: "2025-02-01",
    sources: [
      {
        title: "Cloud SQL for MySQL database versions and version policies",
        url: "https://cloud.google.com/sql/docs/mysql/db-versions",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://cloud.google.com/sql/docs/mysql/db-versions",
        archivedAt: "2026-11-07",
      },
      {
        title: "MySQL supported platforms and lifecycle",
        url: "https://www.mysql.com/support/supportedplatforms/database.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261107000000/https://www.mysql.com/support/supportedplatforms/database.html",
        archivedAt: "2026-11-07",
      },
      {
        title: "endoflife.date: MySQL",
        url: "https://endoflife.date/mysql",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261107000000/https://endoflife.date/mysql",
        archivedAt: "2026-11-07",
      },
    ],
    provenance: {
      observedAt: "2026-11-07",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: [
        "Cloud SQL moves an instance to extended support when the MySQL community reaches end of life. Extended support is time-boxed to three years and is charged.",
        "Changing database_version can upgrade the instance in place or recreate it, depending on the target. Read the plan before applying and take a backup first.",
        "A major version upgrade cannot be reversed by changing database_version back; restore the backup instead.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the instance",
          instructions:
            "Take an on-demand backup of every Cloud SQL for MySQL instance reported, before changing its major version.",
          targets: "all",
        },
        {
          id: "upgrade-instance",
          title: "Upgrade the instance",
          instructions:
            "Upgrade the instance to MySQL 8.0 or later with Cloud SQL's in-place major version upgrade, or restore the backup into a new instance on the replacement major and move the application connection string.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change database_version in every google_sql_database_instance and google_sql_source_representation_instance block that runs this database, using the MYSQL_ prefix for the replacement major.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and authentication",
          instructions:
            "Update MySQL drivers, ORMs, and users that rely on mysql_native_password; MySQL 8.4 uses caching_sha2_password by default.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform validate",
          purpose: "Check that the Terraform configuration is valid with the new database_version.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm the database_version change is intended and is the only instance change.",
        },
        {
          command: 'gcloud sql instances list --format="table(name,databaseVersion)"',
          purpose: "Confirm each reported instance now reports a supported MySQL database version.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses a MySQL image tag that matches the replacement.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.end-of-support-9.6",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=9.6|<9.7",
    event: "end-of-support",
    title: "RDS for PostgreSQL 9.6 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for PostgreSQL 9.6 on 2022-04-30. RDS Extended Support was not offered for this version, so it receives no further RDS security or bug fixes. Upgrade to PostgreSQL 15 or later.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for RDS PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2022-04-30",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.end-of-support-10",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=10|<11",
    event: "end-of-support",
    title: "RDS for PostgreSQL 10 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for PostgreSQL 10 in April 2023 (AWS publishes only the month). RDS Extended Support was not offered for this version, so it receives no further RDS security or bug fixes. Upgrade to PostgreSQL 15 or later.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for RDS PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.end-of-support-11",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=11|<12",
    event: "end-of-support",
    title: "RDS for PostgreSQL 11 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for PostgreSQL 11 on 2024-02-29. RDS Extended Support may keep it running for a fee through 2027-03-31. Upgrade to PostgreSQL 15 or later.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for RDS PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2024-02-29",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.end-of-support-12",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=12|<13",
    event: "end-of-support",
    title: "RDS for PostgreSQL 12 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for PostgreSQL 12 on 2025-02-28. RDS Extended Support may keep it running for a fee through 2028-02-29. Upgrade to PostgreSQL 15 or later.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for RDS PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2025-02-28",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.end-of-support-13",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=13|<14",
    event: "end-of-support",
    title: "RDS for PostgreSQL 13 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for PostgreSQL 13 on 2026-02-28. RDS Extended Support may keep it running for a fee through 2029-02-28. Upgrade to PostgreSQL 15 or later.",
    severity: "high",
    replacement: "PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for RDS PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2026-02-28",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.scheduled-end-of-support-14",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=14|<15",
    event: "scheduled-end-of-life",
    title: "RDS for PostgreSQL 14 reaches end of standard support on 2027-02-28",
    summary:
      "AWS ends standard support for RDS for PostgreSQL 14 on 2027-02-28. RDS Extended Support may keep it running for a fee through 2030-02-28. Upgrade to PostgreSQL 16 or later before then.",
    severity: "low",
    replacement: "PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/postgres",
        name: "Amazon RDS PostgreSQL 16",
        kind: "upgrade",
        vers: "vers:intdot/>=16|<17",
        note: "AWS lists standard support for RDS PostgreSQL 16 through February 2029. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2027-02-28",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on PostgreSQL 16 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches PostgreSQL 16 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='postgres'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-postgres.scheduled-end-of-support-15",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=15|<16",
    event: "scheduled-end-of-life",
    title: "RDS for PostgreSQL 15 standard support ends on 2028-02-29",
    summary:
      "AWS lists 2028-02-29 as the end of standard support for the PostgreSQL 15 major engine version. Individual minor releases can lose standard support earlier.",
    severity: "low",
    deadline: "2028-02-29",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "database.aws-rds-postgres.end-of-extended-support-15",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=15|<16",
    event: "end-of-extended-support",
    title: "RDS for PostgreSQL 15 Extended Support ends on 2031-02-28",
    summary:
      "AWS schedules paid Extended Support for enrolled PostgreSQL 15 databases from 2028-03-01 through 2031-02-28 at the major engine version level. AWS has yet to designate a PostgreSQL 15 minor release as eligible.",
    severity: "low",
    deadline: "2031-02-28",
    sources: [
      {
        title: "Release calendars for Amazon RDS for PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html",
        accessedAt: "2026-12-02",
      },
      {
        title: "Amazon RDS Extended Support with Amazon RDS",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-12-02",
      },
    ],
    provenance: { observedAt: "2026-12-02", reviewedAt: "2026-12-02", reviewer: "codex-agent", method: "manual" },
  },
  {
    id: "database.aws-rds-mysql.end-of-support-5.7",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/mysql",
    vers: "vers:intdot/>=5.7|<5.8",
    event: "end-of-support",
    title: "RDS for MySQL 5.7 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for MySQL 5.7 on 2024-02-29. RDS Extended Support may keep it running for a fee through 2029-06-30. Upgrade to MySQL 8.0 or later.",
    severity: "high",
    replacement: "MySQL 8.0 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/mysql",
        name: "RDS for MySQL 8.4",
        kind: "upgrade",
        vers: "vers:intdot/>=8.4|<8.5",
        note: "Amazon RDS lists MySQL 8.4. Check required intermediate major upgrades and pick a supported engine version in your region.",
      },
    ],
    deadline: "2024-02-29",
    sources: [
      {
        title: "MySQL on Amazon RDS versions",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/MySQL.Concepts.VersionMgmt.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/MySQL.Concepts.VersionMgmt.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on MySQL 8.0 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches MySQL 8.0 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='mysql'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-rds-mysql.end-of-support-8.0",
    ecosystem: "database",
    purl: "pkg:generic/aws-rds/mysql",
    vers: "vers:intdot/>=8.0|<8.1",
    event: "end-of-support",
    title: "RDS for MySQL 8.0 is past end of standard support",
    summary:
      "AWS ended standard support for RDS for MySQL 8.0 on 2026-07-31. RDS Extended Support may keep it running for a fee through 2029-07-31. Upgrade to MySQL 8.4 or later.",
    severity: "high",
    replacement: "MySQL 8.4 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-rds/mysql",
        name: "RDS for MySQL 8.4",
        kind: "upgrade",
        vers: "vers:intdot/>=8.4|<8.5",
        note: "Amazon RDS lists MySQL 8.4. Check required intermediate major upgrades and pick a supported engine version in your region.",
      },
    ],
    deadline: "2026-07-31",
    sources: [
      {
        title: "MySQL on Amazon RDS versions",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/MySQL.Concepts.VersionMgmt.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/MySQL.Concepts.VersionMgmt.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Amazon RDS Extended Support",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on MySQL 8.4 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches MySQL 8.4 or later.",
        },
        {
          command:
            "aws rds describe-db-instances --query \"DBInstances[?Engine=='mysql'].[DBInstanceIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB instance now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-postgresql.end-of-support-11",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/postgresql",
    vers: "vers:intdot/>=11|<12",
    event: "end-of-support",
    title: "Aurora PostgreSQL 11 is past end of standard support",
    summary:
      "AWS ended standard support for Aurora PostgreSQL 11 on 2024-02-29. RDS Extended Support may keep it running for a fee through 2027-03-31. Upgrade to Aurora PostgreSQL 15 or later.",
    severity: "high",
    replacement: "Aurora PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/postgresql",
        name: "Aurora PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for Aurora PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2024-02-29",
    sources: [
      {
        title: "Release calendars for Aurora PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-postgresql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-postgresql.end-of-support-12",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/postgresql",
    vers: "vers:intdot/>=12|<13",
    event: "end-of-support",
    title: "Aurora PostgreSQL 12 is past end of standard support",
    summary:
      "AWS ended standard support for Aurora PostgreSQL 12 on 2025-02-28. RDS Extended Support may keep it running for a fee through 2028-02-29. Upgrade to Aurora PostgreSQL 15 or later.",
    severity: "high",
    replacement: "Aurora PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/postgresql",
        name: "Aurora PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for Aurora PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2025-02-28",
    sources: [
      {
        title: "Release calendars for Aurora PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-postgresql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-postgresql.end-of-support-13",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/postgresql",
    vers: "vers:intdot/>=13|<14",
    event: "end-of-support",
    title: "Aurora PostgreSQL 13 is past end of standard support",
    summary:
      "AWS ended standard support for Aurora PostgreSQL 13 on 2026-02-28. RDS Extended Support may keep it running for a fee through 2029-02-28. Upgrade to Aurora PostgreSQL 15 or later.",
    severity: "high",
    replacement: "Aurora PostgreSQL 15 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/postgresql",
        name: "Aurora PostgreSQL 15",
        kind: "upgrade",
        vers: "vers:intdot/>=15|<16",
        note: "AWS lists standard support for Aurora PostgreSQL 15 through February 2028. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2026-02-28",
    sources: [
      {
        title: "Release calendars for Aurora PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora PostgreSQL 15 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora PostgreSQL 15 or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-postgresql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-postgresql.scheduled-end-of-support-14",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/postgresql",
    vers: "vers:intdot/>=14|<15",
    event: "scheduled-end-of-life",
    title: "Aurora PostgreSQL 14 reaches end of standard support on 2027-02-28",
    summary:
      "AWS ends standard support for Aurora PostgreSQL 14 on 2027-02-28. RDS Extended Support may keep it running for a fee through 2030-02-28. Upgrade to Aurora PostgreSQL 16 or later before then.",
    severity: "low",
    replacement: "Aurora PostgreSQL 16 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/postgresql",
        name: "Aurora PostgreSQL 16",
        kind: "upgrade",
        vers: "vers:intdot/>=16|<17",
        note: "AWS lists standard support for Aurora PostgreSQL 16 through February 2029. Check available and valid upgrade targets.",
      },
    ],
    deadline: "2027-02-28",
    sources: [
      {
        title: "Release calendars for Aurora PostgreSQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraPostgreSQLReleaseNotes/aurorapostgresql-release-calendar.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora PostgreSQL 16 or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora PostgreSQL 16 or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-postgresql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-mysql.end-of-support-5.6",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/mysql",
    vers: "vers:intdot/>=5.6|<5.7",
    event: "end-of-support",
    title: "Aurora MySQL version 1 is past end of standard support",
    summary:
      "AWS ended standard support for Aurora MySQL version 1 (MySQL 5.6 compatible) on 2023-02-28. RDS Extended Support was not offered for this version, so it receives no further Aurora security or bug fixes. Upgrade to Aurora MySQL version 3 (MySQL 8.0 compatible) or later.",
    severity: "high",
    replacement: "Aurora MySQL version 3 (MySQL 8.0 compatible) or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/mysql",
        name: "Aurora MySQL 8.4",
        kind: "upgrade",
        vers: "vers:intdot/>=8.4|<8.5",
        note: "AWS maps this Aurora engine line to MySQL 8.4. Check supported migration steps or an available compatible restoration path.",
      },
    ],
    deadline: "2023-02-28",
    sources: [
      {
        title: "Release calendars for Amazon Aurora MySQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraMySQLReleaseNotes/AuroraMySQL.release-calendars.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraMySQLReleaseNotes/AuroraMySQL.release-calendars.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora MySQL version 3 (MySQL 8.0 compatible) or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora MySQL version 3 (MySQL 8.0 compatible) or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-mysql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-aurora-mysql.end-of-support-5.7",
    ecosystem: "database",
    purl: "pkg:generic/aws-aurora/mysql",
    vers: "vers:intdot/>=5.7|<5.8",
    event: "end-of-support",
    title: "Aurora MySQL version 2 is past end of standard support",
    summary:
      "AWS ended standard support for Aurora MySQL version 2 (MySQL 5.7 compatible) on 2024-10-31. RDS Extended Support may keep it running for a fee through 2029-06-30. Upgrade to Aurora MySQL version 3 (MySQL 8.0 compatible) or later.",
    severity: "high",
    replacement: "Aurora MySQL version 3 (MySQL 8.0 compatible) or later",
    replacements: [
      {
        purl: "pkg:generic/aws-aurora/mysql",
        name: "Aurora MySQL 8.4",
        kind: "upgrade",
        vers: "vers:intdot/>=8.4|<8.5",
        note: "AWS maps this Aurora engine line to MySQL 8.4. Check supported migration steps or an available compatible restoration path.",
      },
    ],
    deadline: "2024-10-31",
    sources: [
      {
        title: "Release calendars for Amazon Aurora MySQL",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraMySQLReleaseNotes/AuroraMySQL.release-calendars.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraMySQLReleaseNotes/AuroraMySQL.release-calendars.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "Using Amazon RDS Extended Support with Amazon Aurora",
        url: "https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "A major version upgrade on RDS or Aurora is a separate maintenance action; RDS does not apply it automatically, and changing the engine version back is not a rollback.",
        "Take a snapshot before a major version upgrade: the change cannot be undone in place.",
        "Extended Support keeps the instance or cluster running past the end of standard support for a fee; it does not replace moving to a supported major.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a snapshot",
          instructions:
            "Take a manual RDS snapshot of every reported instance or cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade to a supported major",
          instructions:
            "Upgrade with ModifyDBInstance or ModifyDBCluster and AllowMajorVersionUpgrade, or restore the snapshot into a new instance or cluster on Aurora MySQL version 3 (MySQL 8.0 compatible) or later and move the application connection string to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_db_instance, aws_rds_cluster, Compose, and Helm value that runs this database, not only the reported object.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and extensions",
          instructions:
            "Update database drivers, ORMs, extensions, and parameter groups that assume the old major version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only database change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this database is valid and uses an image tag that matches Aurora MySQL version 3 (MySQL 8.0 compatible) or later.",
        },
        {
          command:
            "aws rds describe-db-clusters --query \"DBClusters[?Engine=='aurora-mysql'].[DBClusterIdentifier,EngineVersion]\" --output table",
          purpose: "Confirm each reported DB cluster now reports a supported engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-elasticache-redis.end-of-support-4",
    ecosystem: "database",
    purl: "pkg:generic/aws-elasticache/redis",
    vers: "vers:intdot/>=4|<5",
    event: "end-of-support",
    title: "ElastiCache for Redis OSS 4 is past end of standard support",
    summary:
      "AWS ended standard support for ElastiCache for Redis OSS 4 on 2026-01-31. RDS Extended Support may keep it running for a fee through 2029-01-31. Upgrade to Valkey or Redis OSS 7.1 or later.",
    severity: "high",
    replacement: "Valkey or Redis OSS 7.1 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-elasticache/redis",
        name: "ElastiCache Redis OSS 7.1",
        kind: "upgrade",
        vers: "vers:intdot/>=7.1|<7.2",
        note: "AWS lists Redis OSS 7.1 for serverless caches and node-based clusters. Check configuration and valid engine upgrade targets.",
      },
    ],
    deadline: "2026-01-31",
    sources: [
      {
        title: "Engine versions and upgrading in ElastiCache",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "ElastiCache Extended Support",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "An ElastiCache engine upgrade is an in-place modification; the cache is unavailable while nodes are replaced, and restoring a cluster-mode-disabled cache over a newer engine is not a rollback.",
        "Take a manual backup before the change and verify that it can be restored.",
        "Extended Support keeps the cache running past the end of standard support for a fee; it does not replace moving to Valkey or Redis OSS 7.1 or later.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a backup",
          instructions:
            "Take a manual ElastiCache backup of every reported cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade the engine",
          instructions:
            "Modify the cache cluster or replication group to a supported engine version, or create a new cache on Valkey or Redis OSS 7.1 or later and move clients to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_elasticache_cluster and aws_elasticache_replication_group block, Compose service, and Helm value that runs this cache.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and parameter groups",
          instructions:
            "Update Redis clients, connection strings, and parameter groups that assume the old engine version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only cache change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this cache is valid and uses an image tag that matches Valkey or Redis OSS 7.1 or later.",
        },
        {
          command:
            "aws elasticache describe-cache-clusters --query \"CacheClusters[?Engine=='redis'].[CacheClusterId,EngineVersion]\" --output table",
          purpose: "Confirm each reported cache cluster now reports a supported Redis OSS engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-elasticache-redis.end-of-support-5",
    ecosystem: "database",
    purl: "pkg:generic/aws-elasticache/redis",
    vers: "vers:intdot/>=5|<6",
    event: "end-of-support",
    title: "ElastiCache for Redis OSS 5 is past end of standard support",
    summary:
      "AWS ended standard support for ElastiCache for Redis OSS 5 on 2026-01-31. RDS Extended Support may keep it running for a fee through 2029-01-31. Upgrade to Valkey or Redis OSS 7.1 or later.",
    severity: "high",
    replacement: "Valkey or Redis OSS 7.1 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-elasticache/redis",
        name: "ElastiCache Redis OSS 7.1",
        kind: "upgrade",
        vers: "vers:intdot/>=7.1|<7.2",
        note: "AWS lists Redis OSS 7.1 for serverless caches and node-based clusters. Check configuration and valid engine upgrade targets.",
      },
    ],
    deadline: "2026-01-31",
    sources: [
      {
        title: "Engine versions and upgrading in ElastiCache",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "ElastiCache Extended Support",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "An ElastiCache engine upgrade is an in-place modification; the cache is unavailable while nodes are replaced, and restoring a cluster-mode-disabled cache over a newer engine is not a rollback.",
        "Take a manual backup before the change and verify that it can be restored.",
        "Extended Support keeps the cache running past the end of standard support for a fee; it does not replace moving to Valkey or Redis OSS 7.1 or later.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a backup",
          instructions:
            "Take a manual ElastiCache backup of every reported cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade the engine",
          instructions:
            "Modify the cache cluster or replication group to a supported engine version, or create a new cache on Valkey or Redis OSS 7.1 or later and move clients to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_elasticache_cluster and aws_elasticache_replication_group block, Compose service, and Helm value that runs this cache.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and parameter groups",
          instructions:
            "Update Redis clients, connection strings, and parameter groups that assume the old engine version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only cache change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this cache is valid and uses an image tag that matches Valkey or Redis OSS 7.1 or later.",
        },
        {
          command:
            "aws elasticache describe-cache-clusters --query \"CacheClusters[?Engine=='redis'].[CacheClusterId,EngineVersion]\" --output table",
          purpose: "Confirm each reported cache cluster now reports a supported Redis OSS engine version.",
        },
      ],
    },
  },
  {
    id: "database.aws-elasticache-redis.scheduled-end-of-support-6",
    ecosystem: "database",
    purl: "pkg:generic/aws-elasticache/redis",
    vers: "vers:intdot/>=6|<7",
    event: "scheduled-end-of-life",
    title: "ElastiCache for Redis OSS 6 reaches end of standard support on 2027-01-31",
    summary:
      "AWS ends standard support for ElastiCache for Redis OSS 6 on 2027-01-31. RDS Extended Support may keep it running for a fee through 2030-01-31. Upgrade to Valkey or Redis OSS 7.1 or later before then.",
    severity: "low",
    replacement: "Valkey or Redis OSS 7.1 or later",
    replacements: [
      {
        purl: "pkg:generic/aws-elasticache/redis",
        name: "ElastiCache Redis OSS 7.1",
        kind: "upgrade",
        vers: "vers:intdot/>=7.1|<7.2",
        note: "AWS lists Redis OSS 7.1 for serverless caches and node-based clusters. Check configuration and valid engine upgrade targets.",
      },
    ],
    deadline: "2027-01-31",
    sources: [
      {
        title: "Engine versions and upgrading in ElastiCache",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/engine-versions.html",
        archivedAt: "2026-10-30",
      },
      {
        title: "ElastiCache Extended Support",
        url: "https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        accessedAt: "2026-11-28",
        archiveUrl:
          "https://web.archive.org/web/20261030000000/https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/extended-support.html",
        archivedAt: "2026-10-30",
      },
    ],
    provenance: {
      observedAt: "2026-10-30",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "imported",
      importer: "aws-rds",
    },
    migration: {
      constraints: [
        "An ElastiCache engine upgrade is an in-place modification; the cache is unavailable while nodes are replaced, and restoring a cluster-mode-disabled cache over a newer engine is not a rollback.",
        "Take a manual backup before the change and verify that it can be restored.",
        "Extended Support keeps the cache running past the end of standard support for a fee; it does not replace moving to Valkey or Redis OSS 7.1 or later.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Take a backup",
          instructions:
            "Take a manual ElastiCache backup of every reported cluster and verify that it can be restored.",
          targets: "all",
        },
        {
          id: "upgrade-engine",
          title: "Upgrade the engine",
          instructions:
            "Modify the cache cluster or replication group to a supported engine version, or create a new cache on Valkey or Redis OSS 7.1 or later and move clients to it.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change engine_version in every aws_elasticache_cluster and aws_elasticache_replication_group block, Compose service, and Helm value that runs this cache.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and parameter groups",
          instructions:
            "Update Redis clients, connection strings, and parameter groups that assume the old engine version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "terraform plan",
          purpose: "Review the plan and confirm the engine_version change is intended and is the only cache change.",
        },
        {
          command: "docker compose config",
          purpose:
            "Confirm any local Compose service that mirrors this cache is valid and uses an image tag that matches Valkey or Redis OSS 7.1 or later.",
        },
        {
          command:
            "aws elasticache describe-cache-clusters --query \"CacheClusters[?Engine=='redis'].[CacheClusterId,EngineVersion]\" --output table",
          purpose: "Confirm each reported cache cluster now reports a supported Redis OSS engine version.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-4.0",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=4.0.0|<4.1.0",
    event: "end-of-life",
    title: "MongoDB Server 4.0 is end-of-life",
    summary: "MongoDB Server 4.0 reached end of life on 2022-04-30 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-04-30",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB documents that a deployment must upgrade through each major release in turn; it does not support jumping straight to a distant major. The 8.0 upgrade guide states that to upgrade from a version earlier than 7.0 you must successively upgrade major releases until you reach 7.0, and only then move to 8.0.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-4.2",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=4.2.0|<4.3.0",
    event: "end-of-life",
    title: "MongoDB Server 4.2 is end-of-life",
    summary: "MongoDB Server 4.2 reached end of life on 2023-04-30 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2023-04-30",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB documents that a deployment must upgrade through each major release in turn; it does not support jumping straight to a distant major. The 8.0 upgrade guide states that to upgrade from a version earlier than 7.0 you must successively upgrade major releases until you reach 7.0, and only then move to 8.0.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-4.4",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=4.4.0|<4.5.0",
    event: "end-of-life",
    title: "MongoDB Server 4.4 is end-of-life",
    summary: "MongoDB Server 4.4 reached end of life on 2024-02-29 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2024-02-29",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB documents that a deployment must upgrade through each major release in turn; it does not support jumping straight to a distant major. The 8.0 upgrade guide states that to upgrade from a version earlier than 7.0 you must successively upgrade major releases until you reach 7.0, and only then move to 8.0.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-5.0",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=5.0.0|<5.1.0",
    event: "end-of-life",
    title: "MongoDB Server 5.0 is end-of-life",
    summary: "MongoDB Server 5.0 reached end of life on 2024-10-31 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2024-10-31",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB documents that a deployment must upgrade through each major release in turn; it does not support jumping straight to a distant major. The 8.0 upgrade guide states that to upgrade from a version earlier than 7.0 you must successively upgrade major releases until you reach 7.0, and only then move to 8.0.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-5.1",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=5.1.0|<5.2.0",
    event: "end-of-life",
    title: "MongoDB Server 5.1 is end-of-life",
    summary: "MongoDB Server 5.1 reached end of life on 2022-01-19 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-01-19",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 5.1 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-5.2",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=5.2.0|<5.3.0",
    event: "end-of-life",
    title: "MongoDB Server 5.2 is end-of-life",
    summary: "MongoDB Server 5.2 reached end of life on 2022-03-23 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-03-23",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 5.2 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-5.3",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=5.3.0|<5.4.0",
    event: "end-of-life",
    title: "MongoDB Server 5.3 is end-of-life",
    summary: "MongoDB Server 5.3 reached end of life on 2022-07-19 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-07-19",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 5.3 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-6.0",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=6.0.0|<6.1.0",
    event: "end-of-life",
    title: "MongoDB Server 6.0 is end-of-life",
    summary: "MongoDB Server 6.0 reached end of life on 2025-07-31 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2025-07-31",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB documents that a deployment must upgrade through each major release in turn; it does not support jumping straight to a distant major. The 8.0 upgrade guide states that to upgrade from a version earlier than 7.0 you must successively upgrade major releases until you reach 7.0, and only then move to 8.0.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-6.1",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=6.1.0|<6.2.0",
    event: "end-of-life",
    title: "MongoDB Server 6.1 is end-of-life",
    summary: "MongoDB Server 6.1 reached end of life on 2023-02-09 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2023-02-09",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 6.1 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-6.2",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=6.2.0|<6.3.0",
    event: "end-of-life",
    title: "MongoDB Server 6.2 is end-of-life",
    summary: "MongoDB Server 6.2 reached end of life on 2023-04-24 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2023-04-24",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 6.2 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-6.3",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=6.3.0|<6.4.0",
    event: "end-of-life",
    title: "MongoDB Server 6.3 is end-of-life",
    summary: "MongoDB Server 6.3 reached end of life on 2023-08-31 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2023-08-31",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 6.3 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-7.1",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=7.1.0|<7.2.0",
    event: "end-of-life",
    title: "MongoDB Server 7.1 is end-of-life",
    summary: "MongoDB Server 7.1 reached end of life on 2024-01-23 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2024-01-23",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 7.1 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-7.2",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=7.2.0|<7.3.0",
    event: "end-of-life",
    title: "MongoDB Server 7.2 is end-of-life",
    summary: "MongoDB Server 7.2 reached end of life on 2024-03-27 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2024-03-27",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 7.2 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-7.3",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=7.3.0|<7.4.0",
    event: "end-of-life",
    title: "MongoDB Server 7.3 is end-of-life",
    summary: "MongoDB Server 7.3 reached end of life on 2024-10-02 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2024-10-02",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 7.3 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-8.1",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=8.1.0|<8.2.0",
    event: "end-of-life",
    title: "MongoDB Server 8.1 is end-of-life",
    summary: "MongoDB Server 8.1 reached end of life on 2025-09-30 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2025-09-30",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 8.1 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.mongodb.end-of-life-8.2",
    ecosystem: "database",
    purl: "pkg:generic/mongodb",
    vers: "vers:semver/>=8.2.0|<8.3.0",
    event: "end-of-life",
    title: "MongoDB Server 8.2 is end-of-life",
    summary: "MongoDB Server 8.2 reached end of life on 2026-07-31 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2026-07-31",
    sources: [
      {
        title: "MongoDB Server support policy (vendor)",
        url: "https://www.mongodb.com/legal/support-policy",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://www.mongodb.com/legal/support-policy",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/mongodb",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/mongodb",
        archivedAt: "2026-11-10",
      },
      {
        title: "MongoDB Versions and Upgrade Paths",
        url: "https://www.mongodb.com/docs/mongodb-versions/",
        accessedAt: "2026-11-11",
        archiveUrl: "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/mongodb-versions/",
        archivedAt: "2026-11-11",
      },
      {
        title: "Upgrade a Replica Set to MongoDB 8.0",
        url: "https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://www.mongodb.com/docs/manual/release-notes/8.0-upgrade-replica-set/",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "MongoDB 8.2 is a minor release between majors. Before MongoDB 9.0 you cannot skip minor releases; MongoDB documents moving from a minor release to the next major by upgrading through each remaining minor release first, or by downgrading to the previous major and upgrading from there.",
        "Upgrading the binaries and raising featureCompatibilityVersion are two separate steps for each release. While FCV stays at the old value a self-managed deployment can still downgrade; raising it enables features that write data older versions cannot read.",
        "Each release has its own upgrade page with standalone, replica set, and sharded cluster procedures, and its own compatibility changes. Read the page for every release you cross, and confirm your drivers support the target version before you start.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume only after a backup exists.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified backup of every MongoDB deployment in the reported files before changing any version, and keep it until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-data",
          title: "Upgrade the MongoDB deployment",
          instructions:
            "Follow the vendor upgrade procedure for your topology, one release at a time: replace the binaries (secondaries first, then step down the primary and upgrade it), then raise featureCompatibilityVersion once the release has run correctly. Test in a non-production deployment first.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs MongoDB, including overrides, to the release you upgraded to. Do this in every file and environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update drivers, ODMs, CI service containers, and local setup documentation that assume the old MongoDB version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended MongoDB image tag after the change.",
        },
        {
          command: 'mongosh --quiet --eval "db.version()"',
          purpose: "Confirm the running server reports the intended MongoDB version.",
        },
        {
          command: 'mongosh --quiet --eval "db.adminCommand({ getParameter: 1, featureCompatibilityVersion: 1 })"',
          purpose: "Confirm featureCompatibilityVersion matches the upgrade step you have completed.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.redis.end-of-life-5.0",
    ecosystem: "database",
    purl: "pkg:generic/redis",
    vers: "vers:semver/>=5.0.0|<5.1.0",
    event: "end-of-life",
    title: "Redis 5.0 is end-of-life",
    summary: "Redis 5.0 reached end of life on 2022-04-27 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-04-27",
    confidence: "tentative",
    confidenceNote:
      "The Redis documentation reviewed does not publish a supported upgrade path for jumping from 5.0 to a distant release; rehearsal on copied data is required.",
    sources: [
      {
        title: "Redis support policy (vendor)",
        url: "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        accessedAt: "2026-11-10",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/redis",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/redis",
        archivedAt: "2026-11-10",
      },
      {
        title: "Redis 7.0 release notes",
        url: "https://raw.githubusercontent.com/redis/redis/7.0/00-RELEASENOTES",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://raw.githubusercontent.com/redis/redis/7.0/00-RELEASENOTES",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "Redis persists data in RDB snapshots and the AOF log; a dataset written by a newer server cannot be read by an older one, so a backup taken before the upgrade is the only way back.",
        "Redis 7.0 and later use RDB format version 10, which older versions cannot read, and store the AOF as multiple files in a directory. When the target is 7.0 or later, plan for both changes.",
        "The Redis documentation reviewed does not publish a supported path for jumping from 5.0 to a distant release. Read the release notes of every major line you cross and rehearse the upgrade on a copy of the data first.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume, or restore the backup into a fresh one.",
        "Managed Redis services such as ElastiCache and Memorystore name their own engine version and are not matched by this rule; check their support policy separately.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified RDB snapshot (BGSAVE) or copy the AOF and its directory for every Redis instance in the reported files before changing any version. Keep the backup until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-server",
          title: "Upgrade the Redis server",
          instructions:
            "Start a supported Redis version against a copy of the data on a staging instance, or as a replica of the current server, and check the log and INFO for load errors before switching traffic. On Compose, change the image tag and confirm the container starts with the same volume.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs Redis, including overrides, to a supported release listed on the Redis Open Source version management page. Do this in every environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update Redis client libraries, ACL users that depend on changed commands, and CI service containers or local setup documentation that assume the old Redis version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended Redis image tag after the change.",
        },
        {
          command: "redis-cli INFO server",
          purpose: "Confirm redis_version on the running server reports the target release.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
  {
    id: "database.redis.end-of-life-6.0",
    ecosystem: "database",
    purl: "pkg:generic/redis",
    vers: "vers:semver/>=6.0.0|<6.1.0",
    event: "end-of-life",
    title: "Redis 6.0 is end-of-life",
    summary: "Redis 6.0 reached end of life on 2022-05-31 and no longer receives fixes from the vendor.",
    severity: "high",
    deadline: "2022-05-31",
    confidence: "tentative",
    confidenceNote:
      "The Redis documentation reviewed does not publish a supported upgrade path for jumping from 6.0 to a distant release; rehearsal on copied data is required.",
    sources: [
      {
        title: "Redis support policy (vendor)",
        url: "https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        accessedAt: "2026-11-10",
        archiveUrl:
          "https://web.archive.org/web/20261110000000/https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/",
        archivedAt: "2026-11-10",
      },
      {
        title: "endoflife.date (index; the vendor page above is the evidence)",
        url: "https://endoflife.date/redis",
        accessedAt: "2026-11-10",
        archiveUrl: "https://web.archive.org/web/20261110000000/https://endoflife.date/redis",
        archivedAt: "2026-11-10",
      },
      {
        title: "Redis 7.0 release notes",
        url: "https://raw.githubusercontent.com/redis/redis/7.0/00-RELEASENOTES",
        accessedAt: "2026-11-11",
        archiveUrl:
          "https://web.archive.org/web/20261111000000/https://raw.githubusercontent.com/redis/redis/7.0/00-RELEASENOTES",
        archivedAt: "2026-11-11",
      },
    ],
    provenance: {
      observedAt: "2026-11-10",
      reviewedAt: "2026-11-11",
      reviewer: "arminazimi",
      reviewers: ["arminazimi"],
      method: "imported",
      importer: "database-2",
    },
    migration: {
      constraints: [
        "Redis persists data in RDB snapshots and the AOF log; a dataset written by a newer server cannot be read by an older one, so a backup taken before the upgrade is the only way back.",
        "Redis 7.0 and later use RDB format version 10, which older versions cannot read, and store the AOF as multiple files in a directory. When the target is 7.0 or later, plan for both changes.",
        "The Redis documentation reviewed does not publish a supported path for jumping from 6.0 to a distant release. Read the release notes of every major line you cross and rehearse the upgrade on a copy of the data first.",
        "Changing a Compose image tag restarts the container but does not migrate data: point the new version at the existing volume, or restore the backup into a fresh one.",
        "Managed Redis services such as ElastiCache and Memorystore name their own engine version and are not matched by this rule; check their support policy separately.",
      ],
      steps: [
        {
          id: "back-up-data",
          title: "Back up the data first",
          instructions:
            "Take a verified RDB snapshot (BGSAVE) or copy the AOF and its directory for every Redis instance in the reported files before changing any version. Keep the backup until the new version serves traffic without errors.",
          targets: "all",
        },
        {
          id: "upgrade-server",
          title: "Upgrade the Redis server",
          instructions:
            "Start a supported Redis version against a copy of the data on a staging instance, or as a replica of the current server, and check the log and INFO for load errors before switching traffic. On Compose, change the image tag and confirm the container starts with the same volume.",
          targets: "declaration",
        },
        {
          id: "raise-declared-version",
          title: "Raise the declared version",
          instructions:
            "Change the image tag in every Compose file that runs Redis, including overrides, to a supported release listed on the Redis Open Source version management page. Do this in every environment, not only the reported line.",
          targets: "all",
        },
        {
          id: "align-clients",
          title: "Check clients and tooling",
          instructions:
            "Update Redis client libraries, ACL users that depend on changed commands, and CI service containers or local setup documentation that assume the old Redis version.",
          targets: "all",
        },
      ],
      verification: [
        {
          command: "docker compose config",
          purpose: "Confirm the Compose file is valid and shows the intended Redis image tag after the change.",
        },
        {
          command: "redis-cli INFO server",
          purpose: "Confirm redis_version on the running server reports the target release.",
        },
        {
          command: "terraform plan",
          purpose:
            "Review the plan and confirm no Terraform-managed resource still declares the retired version line, and that any version change is intended.",
        },
      ],
    },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "database",
  freshness: { maxReviewAgeDays: 90 },
  rules: [...rules],
};

export default rules;
