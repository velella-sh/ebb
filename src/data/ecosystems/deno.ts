// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = "deno" as const;

export const rules: readonly RegistryV2Rule[] = [
  {
    id: "deno.runtime.eol-1.x",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=1.0.0|<2.0.0",
    event: "end-of-life",
    title: "Deno 1.x is end-of-life",
    summary:
      "Deno 1.x was superseded by Deno 2.0 (released October 2024). Deno 1.x is end-of-life and no longer receives feature updates or bug fixes.",
    severity: "high",
    replacement: "Deno 2.0 or later",
    replacements: [
      {
        purl: "pkg:generic/deno",
        name: "Deno 2.9 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=2.9.3|<2.10.0",
        note: "Review the Deno 2 breaking changes and select the LTS channel. Deno 2.9 LTS maintenance ends 2027-01-31.",
      },
    ],
    deadline: "2024-10-09",
    sources: [
      {
        title: "Deno 2.0.0 Release",
        url: "https://github.com/denoland/deno/releases/tag/v2.0.0",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://github.com/denoland/deno/releases/tag/v2.0.0",
        archivedAt: "2026-10-26",
      },
      {
        title: "Deno release channels and LTS maintenance",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-28",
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
      constraints: ["Upgrade to Deno 2.0 or later while verifying compatibility with Deno 2 breaking changes."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin in deno.json, deno.jsonc, or environment setup to Deno 2.0 or later.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
  {
    id: "deno.runtime.eol-0.x",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=0.1.0|<1.0.0",
    event: "end-of-life",
    title: "Deno 0.x pre-release is end-of-life",
    summary: "Deno 0.x pre-release versions are obsolete and end-of-life following the release of Deno 1.0.0.",
    severity: "high",
    replacement: "Deno 2.0 or later",
    replacements: [
      {
        purl: "pkg:generic/deno",
        name: "Deno 2.9 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=2.9.3|<2.10.0",
        note: "Review the Deno 2 breaking changes and select the LTS channel. Deno 2.9 LTS maintenance ends 2027-01-31.",
      },
    ],
    deadline: "2020-05-13",
    sources: [
      {
        title: "Deno 1.0.0 Release",
        url: "https://github.com/denoland/deno/releases/tag/v1.0.0",
        accessedAt: "2026-11-28",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://github.com/denoland/deno/releases/tag/v1.0.0",
        archivedAt: "2026-10-26",
      },
      {
        title: "Deno release channels and LTS maintenance",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-28",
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
      constraints: ["Upgrade to Deno 2.0 or later."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin in deno.json, deno.jsonc, or environment setup to Deno 2.0 or later.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
  {
    id: "deno.bun.runtime.eol-1.0",
    ecosystem: "deno",
    purl: "pkg:generic/bun",
    vers: "vers:semver/>=1.0.0|<1.1.0",
    event: "end-of-life",
    title: "Bun 1.0.x is end-of-life",
    summary: "Bun 1.0.x was superseded by Bun 1.1.0 and is end-of-life.",
    severity: "high",
    replacement: "Bun 1.4.5 or the current stable release",
    replacements: [
      {
        purl: "pkg:generic/bun",
        vers: "vers:semver/1.4.5",
        name: "Bun 1.4.5",
        kind: "upgrade",
        note: "Bun identifies 1.4.5 as the current stable security release at review. Check the latest stable release before upgrading.",
      },
    ],
    deadline: "2024-04-01",
    sources: [
      {
        title: "Bun 1.1.0 Release",
        url: "https://github.com/oven-sh/bun/releases/tag/bun-v1.1.0",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://github.com/oven-sh/bun/releases/tag/bun-v1.1.0",
        archivedAt: "2026-10-26",
      },
      {
        title: "Bun v1.4.5 security release",
        url: "https://bun.com/blog/release-notes/bun-v1.4.5",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: ["Use the current stable Bun release."],
      steps: [
        {
          id: "upgrade-bun-runtime",
          title: "Upgrade Bun runtime",
          instructions: "Update the project’s Bun version pin and CI to the current stable Bun release.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "bun --version", purpose: "Confirm active Bun runtime version." }],
    },
  },
  {
    id: "deno.bun.runtime.eol-0.x",
    ecosystem: "deno",
    purl: "pkg:generic/bun",
    vers: "vers:semver/>=0.1.0|<1.0.0",
    event: "end-of-life",
    title: "Bun 0.x pre-release is end-of-life",
    summary: "Bun 0.x pre-release versions are obsolete and end-of-life following the Bun 1.0.0 release.",
    severity: "high",
    replacement: "Bun 1.4.5 or the current stable release",
    replacements: [
      {
        purl: "pkg:generic/bun",
        vers: "vers:semver/1.4.5",
        name: "Bun 1.4.5",
        kind: "upgrade",
        note: "Bun identifies 1.4.5 as the current stable security release at review. Check the latest stable release before upgrading.",
      },
    ],
    deadline: "2023-09-08",
    sources: [
      {
        title: "Bun 1.0.0 Release",
        url: "https://github.com/oven-sh/bun/releases/tag/bun-v1.0.0",
        accessedAt: "2026-12-03",
        archiveUrl: "https://web.archive.org/web/20261026000000/https://github.com/oven-sh/bun/releases/tag/bun-v1.0.0",
        archivedAt: "2026-10-26",
      },
      {
        title: "Bun v1.4.5 security release",
        url: "https://bun.com/blog/release-notes/bun-v1.4.5",
        accessedAt: "2026-12-03",
      },
    ],
    provenance: {
      observedAt: "2026-10-26",
      reviewedAt: "2026-12-03",
      reviewer: "codex-agent",
      reviewers: ["arminazimi", "codex-agent"],
      method: "manual",
    },
    migration: {
      constraints: ["Use the current stable Bun release."],
      steps: [
        {
          id: "upgrade-bun-runtime",
          title: "Upgrade Bun runtime",
          instructions: "Update the project’s Bun version pin and CI to the current stable Bun release.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "bun --version", purpose: "Confirm active Bun runtime version." }],
    },
  },
  {
    id: "deno.runtime.lts-2-1.end-of-support",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=2.1.0|<2.2.0",
    event: "end-of-support",
    title: "Deno LTS 2.1 is no longer maintained",
    summary:
      "The Deno LTS table lists maintenance for the 2.1 LTS line ending on 2025-04-30. That LTS line no longer receives backported security or critical bug fixes.",
    severity: "high",
    replacement: "Deno LTS 2.9 (until 2027-01-31) or current stable",
    replacements: [
      {
        purl: "pkg:generic/deno",
        name: "Deno 2.9 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=2.9.3|<2.10.0",
        note: "Run deno upgrade lts to select the LTS channel. The same version number can name a stable build. Maintenance ends on 2027-01-31.",
      },
    ],
    deadline: "2025-04-30",
    sources: [
      {
        title: "Deno stability and releases (LTS)",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: ["Keep deno.json / deno.jsonc, CI setup, and deployment pins on one Deno release channel."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin to a currently maintained release (stable or LTS) using the project's existing install path.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
  {
    id: "deno.runtime.lts-2-2.end-of-support",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=2.2.0|<2.3.0",
    event: "end-of-support",
    title: "Deno LTS 2.2 is no longer maintained",
    summary:
      "The Deno LTS table lists maintenance for the 2.2 LTS line ending on 2025-10-31. That LTS line no longer receives backported security or critical bug fixes.",
    severity: "high",
    replacement: "Deno LTS 2.9 (until 2027-01-31) or current stable",
    replacements: [
      {
        purl: "pkg:generic/deno",
        name: "Deno 2.9 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=2.9.3|<2.10.0",
        note: "Run deno upgrade lts to select the LTS channel. The same version number can name a stable build. Maintenance ends on 2027-01-31.",
      },
    ],
    deadline: "2025-10-31",
    sources: [
      {
        title: "Deno stability and releases (LTS)",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: ["Keep deno.json / deno.jsonc, CI setup, and deployment pins on one Deno release channel."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin to a currently maintained release (stable or LTS) using the project's existing install path.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
  {
    id: "deno.runtime.lts-2-5.end-of-support",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=2.5.0|<2.6.0",
    event: "end-of-support",
    title: "Deno LTS 2.5 is no longer maintained",
    summary:
      "The Deno LTS table lists maintenance for the 2.5 LTS line ending on 2026-04-30. That LTS line no longer receives backported security or critical bug fixes.",
    severity: "high",
    replacement: "Deno LTS 2.9 (until 2027-01-31) or current stable",
    replacements: [
      {
        purl: "pkg:generic/deno",
        name: "Deno 2.9 LTS",
        kind: "upgrade",
        vers: "vers:semver/>=2.9.3|<2.10.0",
        note: "Run deno upgrade lts to select the LTS channel. The same version number can name a stable build. Maintenance ends on 2027-01-31.",
      },
    ],
    deadline: "2026-04-30",
    sources: [
      {
        title: "Deno stability and releases (LTS)",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-28",
      },
    ],
    provenance: {
      observedAt: "2026-11-15",
      reviewedAt: "2026-11-28",
      reviewer: "codex-agent",
      method: "manual",
      reviewers: ["codex-agent"],
    },
    migration: {
      constraints: ["Keep deno.json / deno.jsonc, CI setup, and deployment pins on one Deno release channel."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin to a currently maintained release (stable or LTS) using the project's existing install path.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
  {
    id: "deno.runtime.lts-2-9.scheduled-end-of-support",
    ecosystem: "deno",
    purl: "pkg:generic/deno",
    vers: "vers:semver/>=2.9.3|<2.10.0",
    event: "scheduled-end-of-life",
    title: "Deno LTS 2.9 maintenance ends on 2027-01-31",
    summary:
      "The Deno LTS table schedules maintenance for the 2.9 LTS line, starting at 2.9.3, through 2027-01-31. After that date the LTS channel moves on and 2.9 no longer receives LTS backports.",
    severity: "low",
    replacement: "The next Deno LTS line or current stable",
    deadline: "2027-01-31",
    sources: [
      {
        title: "Deno stability and releases (LTS)",
        url: "https://docs.deno.com/runtime/fundamentals/stability_and_releases/",
        accessedAt: "2026-11-15",
      },
    ],
    provenance: { observedAt: "2026-11-15", reviewedAt: "2026-11-15", reviewer: "unreviewed", method: "manual" },
    migration: {
      constraints: ["Keep deno.json / deno.jsonc, CI setup, and deployment pins on one Deno release channel."],
      steps: [
        {
          id: "upgrade-deno-runtime",
          title: "Upgrade Deno runtime",
          instructions:
            "Update the Deno version pin to a currently maintained release (stable or LTS) using the project's existing install path.",
          targets: "declaration",
        },
      ],
      verification: [{ command: "deno --version", purpose: "Confirm active Deno runtime version." }],
    },
  },
] as const;

export const data: RegistryV2 = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "deno",
  freshness: { maxReviewAgeDays: 90 },
  rules: [...rules],
};

export default rules;
