import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it, test } from "node:test";
import {
  formatChangelogSection,
  generateAtomFeed,
  prependChangelogEntry,
  type ChangelogRelease,
  main,
  regenerateChangelogs,
} from "../tools/release/data-changelog.js";
import { diffRules } from "../src/diff.js";
import { type RegistryV2Rule } from "../src/registry.js";

const sampleFromRules: RegistryV2Rule[] = [
  {
    id: "npm.package.request.deprecated",
    purl: "pkg:npm/request",
    ecosystem: "npm",
    event: "deprecated",
    vers: "vers:npm/*",
    title: "request package deprecation",
    summary: "Deprecated",
    severity: "medium",
    sources: [{ title: "request deprecation", url: "https://www.npmjs.com/package/request" }],
    provenance: {
      observedAt: "2026-10-13",
      reviewedAt: "2026-10-13",
      reviewer: "arminazimi",
      method: "manual",
    },
  },
  {
    id: "nodejs.runtime.eol-18",
    purl: "pkg:generic/nodejs",
    ecosystem: "nodejs",
    event: "end-of-life",
    vers: "vers:npm/>=18.0.0|<19.0.0",
    deadline: "2025-04-30",
    title: "Node.js 18 end-of-life",
    summary: "EOL",
    severity: "high",
    sources: [{ title: "Node.js schedule", url: "https://nodejs.org" }],
    provenance: {
      observedAt: "2026-10-15",
      reviewedAt: "2026-10-15",
      reviewer: "maintainer1",
      method: "manual",
    },
  },
];

const sampleToRules: RegistryV2Rule[] = [
  {
    id: "npm.package.request.deprecated",
    purl: "pkg:npm/request",
    ecosystem: "npm",
    event: "deprecated",
    vers: "vers:npm/*",
    title: "request package deprecation",
    summary: "Deprecated",
    severity: "medium",
    replacement: "pkg:npm/undici",
    sources: [{ title: "request deprecation", url: "https://www.npmjs.com/package/request" }],
    provenance: {
      observedAt: "2026-10-13",
      reviewedAt: "2026-11-14",
      reviewer: "arminazimi",
      method: "manual",
    },
  },
  {
    id: "nodejs.runtime.eol-18",
    purl: "pkg:generic/nodejs",
    ecosystem: "nodejs",
    event: "end-of-life",
    vers: "vers:npm/>=18.0.0|<19.0.0",
    deadline: "2025-05-30", // shifted 30 days
    title: "Node.js 18 end-of-life",
    summary: "EOL",
    severity: "high",
    sources: [{ title: "Node.js schedule", url: "https://nodejs.org" }],
    provenance: {
      observedAt: "2026-10-15",
      reviewedAt: "2026-10-15",
      reviewer: "maintainer1",
      method: "manual",
    },
  },
  {
    id: "npm.package.left-pad.deprecated",
    purl: "pkg:npm/left-pad",
    ecosystem: "npm",
    event: "deprecated",
    vers: "vers:npm/*",
    title: "left-pad unpublish",
    summary: "Unpublished",
    severity: "high",
    sources: [{ title: "left-pad", url: "https://www.npmjs.com/package/left-pad" }],
    provenance: {
      observedAt: "2026-11-14",
      reviewedAt: "2026-11-14",
      reviewer: "contributor2",
      method: "manual",
    },
  },
];

describe("data-changelog: section formatter", () => {
  it("formats summary and groups rules by ecosystem with contributor and PR attribution", () => {
    const diffResult = diffRules(sampleFromRules, sampleToRules);
    const section = formatChangelogSection(diffResult, {
      version: "0.4.0",
      date: "2026-11-14",
      pullRequest: 360,
    });

    assert.match(section, /## \[0\.4\.0\] - 2026-11-14/);
    assert.match(section, /### Summary/);
    assert.match(section, /- \*\*Added:\*\* 1 rule/);
    assert.match(section, /- \*\*Changed:\*\* 2 rules/);
    assert.match(section, /- \*\*Removed:\*\* 0 rules/);

    // npm ecosystem group
    assert.match(section, /### npm/);
    assert.match(
      section,
      /- \*\*Added\*\* \[`npm\.package\.left-pad\.deprecated`\]\(https:\/\/velella\.sh\/ebb\/api\/v1\/rules\/npm\.package\.left-pad\.deprecated\.json\).*by @contributor2 in \[#360\]/,
    );
    assert.match(
      section,
      /- \*\*Changed\*\* \[`npm\.package\.request\.deprecated`\]\(https:\/\/velella\.sh\/ebb\/api\/v1\/rules\/npm\.package\.request\.deprecated\.json\).*by @arminazimi in \[#360\]/,
    );

    // nodejs ecosystem group
    assert.match(section, /### nodejs/);
    assert.match(
      section,
      /- \*\*Changed\*\* \[`nodejs\.runtime\.eol-18`\]\(https:\/\/velella\.sh\/ebb\/api\/v1\/rules\/nodejs\.runtime\.eol-18\.json\).*deadline extended by 30 days.*by @maintainer1/,
    );
  });
});

describe("data-changelog: entry prepending", () => {
  it("prepends release entry after the main heading in existing changelog", () => {
    const existing = "# Ebb Lifecycle Data Changelog\n\nIntro text.\n\n## [0.3.0] - 2026-11-13\n\n- Past items.\n";
    const newEntry = "## [0.4.0] - 2026-11-14\n\n- New items.";
    const result = prependChangelogEntry(existing, newEntry);

    assert.match(
      result,
      /^# Ebb Lifecycle Data Changelog\n\n## \[0\.4\.0\] - 2026-11-14\n\n- New items\.\n\nIntro text\./,
    );
  });
});

describe("data-changelog: atom feed generator", () => {
  it("produces valid Atom XML containing entries and metadata", () => {
    const releases: ChangelogRelease[] = [
      {
        version: "0.4.0",
        date: "2026-11-14",
        summary: "Release 0.4.0 summary",
        content: "<p>Release 0.4.0 html content</p>",
        author: "arminazimi",
      },
    ];

    const xml = generateAtomFeed(releases);
    assert.match(xml, /<\?xml version="1.0" encoding="utf-8"\?>/);
    assert.match(xml, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
    assert.match(xml, /<title>Ebb Lifecycle Data Changelog<\/title>/);
    assert.match(xml, /href="https:\/\/github\.com\/velella-sh\/ebb\/releases\/tag\/v0\.4\.0"/);
    assert.match(xml, /<id>tag:velella\.sh,2026-11-14:ebb:data-release:0\.4\.0<\/id>/);
    assert.match(xml, /<summary type="text">Release 0\.4\.0 summary<\/summary>/);
    assert.match(xml, /<content type="html"><!\[CDATA\[<p>Release 0\.4\.0 html content<\/p>\]\]><\/content>/);
    assert.match(xml, /<name>arminazimi<\/name>/);
  });

  it("uses the data release tag for dated snapshots and same-day revisions", () => {
    for (const version of ["2026.12.04", "2026.12.04.2"]) {
      const feed = generateAtomFeed([{ version, date: "2026-12-04", summary: "Review update", content: "" }]);
      assert.ok(feed.includes(`href="https://github.com/velella-sh/ebb/releases/tag/data-v${version}"`));
    }
  });
});

describe("data-changelog: CLI script execution", () => {
  it("runs tools/release/data-changelog.ts via Node subprocess and writes files", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "ebb-changelog-test-"));
    const outMd = join(tmp, "CHANGELOG.md");
    const outFeed = join(tmp, "feed.atom");

    try {
      execFileSync(
        process.execPath,
        [
          "dist/tools/release/data-changelog.js",
          "--from",
          "bundled",
          "--to",
          "active",
          "--version",
          "0.4.0-test",
          "--date",
          "2026-11-14",
          "--pr",
          "360",
          "--out-md",
          outMd,
          "--out-feed",
          outFeed,
        ],
        { cwd: resolve("."), encoding: "utf8" },
      );

      const mdContent = await readFile(outMd, "utf8");
      assert.match(mdContent, /## \[0\.4\.0-test\] - 2026-11-14/);
      assert.match(mdContent, /### Summary/);

      const feedContent = await readFile(outFeed, "utf8");
      assert.match(feedContent, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
      assert.match(feedContent, /0\.4\.0-test/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("data-changelog: rule linking (release-log-6)", () => {
  it("links every rule ID in DATA-CHANGELOG.md to the static API rule file", async () => {
    const content = await readFile(resolve("DATA-CHANGELOG.md"), "utf8");
    const ruleItemRegex = /- \*\*(?:Added|Changed|Removed)\*\*\s+(`[^`]+`|\[`[^`]+`\]\([^)]+\))/g;
    let match: RegExpExecArray | null;
    let count = 0;
    while ((match = ruleItemRegex.exec(content)) !== null) {
      count++;
      const item = match[1]!;
      assert.match(
        item,
        /^\[`[a-zA-Z0-9_.-]+`\]\(https:\/\/velella\.sh\/ebb\/api\/v1\/rules\/[a-zA-Z0-9_.-]+\.json\)$/,
        `Rule entry "${item}" must be a link to its static API rule file`,
      );
    }
    assert.ok(count >= 8, "Should have verified multiple rule links in DATA-CHANGELOG.md");
  });

  it("links every rule ID in docs/data-changelog.md to the static API rule file", async () => {
    const content = await readFile(resolve("docs/data-changelog.md"), "utf8");
    const ruleItemRegex = /- \*\*(?:Added|Changed|Removed)\*\*\s+(`[^`]+`|\[`[^`]+`\]\([^)]+\))/g;
    let match: RegExpExecArray | null;
    let count = 0;
    while ((match = ruleItemRegex.exec(content)) !== null) {
      count++;
      const item = match[1]!;
      assert.match(
        item,
        /^\[`[a-zA-Z0-9_.-]+`\]\(https:\/\/velella\.sh\/ebb\/api\/v1\/rules\/[a-zA-Z0-9_.-]+\.json\)$/,
        `Rule entry "${item}" in docs must be a link to its static API rule file`,
      );
    }
    assert.ok(count >= 8, "Should have verified multiple rule links in docs/data-changelog.md");
  });
});

describe("data-changelog: Atom feed validation (release-log-7)", () => {
  function validateAtomXml(xml: string) {
    // Required feed elements
    assert.match(xml, /<feed\s+[^>]*xmlns="http:\/\/www\.w3\.org\/2005\/Atom"[^>]*>/);
    assert.match(xml, /<title>[^<]+<\/title>/);
    assert.match(xml, /<id>[^<]+<\/id>/);
    assert.match(xml, /<updated>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z<\/updated>/);

    // Extract entries
    const entryMatches = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
    assert.ok(entryMatches.length > 0, "Feed must contain at least one entry");

    const seenIds = new Set<string>();
    const dates: number[] = [];

    for (const entry of entryMatches) {
      const titleMatch = entry.match(/<title>([^<]+)<\/title>/);
      assert.ok(titleMatch, "Entry must have a title");

      const idMatch = entry.match(/<id>([^<]+)<\/id>/);
      assert.ok(idMatch, "Entry must have an id");
      const entryId = idMatch[1]!;
      assert.equal(seenIds.has(entryId), false, `Duplicate entry id found: ${entryId}`);
      seenIds.add(entryId);

      const updatedMatch = entry.match(/<updated>([^<]+)<\/updated>/);
      assert.ok(updatedMatch, "Entry must have an updated timestamp");
      const ts = Date.parse(updatedMatch[1]!);
      assert.ok(!Number.isNaN(ts), `Invalid date format: ${updatedMatch[1]}`);
      dates.push(ts);

      // Entry must contain summary or content
      const hasSummaryOrContent = /<summary[^>]*>[\s\S]*?<\/summary>|<content[^>]*>[\s\S]*?<\/content>/.test(entry);
      assert.ok(hasSummaryOrContent, `Entry ${entryId} must have summary or content`);
    }

    // Dates in order: descending / non-increasing
    for (let i = 1; i < dates.length; i++) {
      assert.ok(dates[i - 1]! >= dates[i]!, `Dates are not in order: ${dates[i - 1]} vs ${dates[i]}`);
    }
  }

  it("validates docs/data-changelog.atom against Atom XML rules", async () => {
    const xml = await readFile(resolve("docs/data-changelog.atom"), "utf8");
    validateAtomXml(xml);
  });

  it("validates generateAtomFeed output against Atom XML rules", () => {
    const releases: ChangelogRelease[] = [
      {
        version: "0.4.0",
        date: "2026-11-14",
        summary: "Release 0.4.0",
        content: "<p>0.4.0 content</p>",
      },
      {
        version: "0.3.0",
        date: "2026-11-13",
        summary: "Release 0.3.0",
        content: "<p>0.3.0 content</p>",
      },
    ];
    const xml = generateAtomFeed(releases);
    validateAtomXml(xml);
  });
});

test("generateAtomFeed renders entries, escaping and tag prefixes", () => {
  const xml = generateAtomFeed(
    [
      { version: "2026.01.02", date: "2026-01-02", summary: "a & b", content: "<p>x</p>" },
      { version: "0.4.0", date: "2025-01-01", summary: "s", content: "c", author: "Me <m>" },
    ],
    { title: "T" },
  );
  assert.match(xml, /<title>T<\/title>/);
  assert.match(xml, /releases\/tag\/data-v2026\.01\.02/);
  assert.match(xml, /releases\/tag\/v0\.4\.0/);
  assert.match(xml, /a &amp; b/);
  assert.match(xml, /Me &lt;m&gt;/);
  assert.match(xml, /<updated>2026-01-02T00:00:00Z<\/updated>/);
  assert.match(generateAtomFeed([]), /<feed /);
});

test("prependChangelogEntry handles headed and headerless content", () => {
  assert.equal(prependChangelogEntry("# H\n\nold\n", "NEW"), "# H\n\nNEW\n\nold\n");
  assert.equal(prependChangelogEntry("old", "NEW"), "# Ebb Lifecycle Data Changelog\n\nNEW\n\nold\n");
});

test("regenerateChangelogs links rule ids and ignores missing files; main writes outputs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-changelog-"));
  const cwd = process.cwd();
  const origWrite = process.stdout.write;
  const out: string[] = [];
  process.stdout.write = ((s: string) => {
    out.push(String(s));
    return true;
  }) as never;
  try {
    process.chdir(dir);
    await regenerateChangelogs();
    assert.equal(out.length, 0);

    await writeFile(join(dir, "DATA-CHANGELOG.md"), "# C\n\nnpm.package.request.deprecated\n");
    await mkdir(join(dir, "docs"));
    await regenerateChangelogs({ baseUrl: "https://e.test/api" });
    assert.ok(out.some((l) => l.includes("Linked rule IDs in DATA-CHANGELOG.md")));
    await readFile(join(dir, "DATA-CHANGELOG.md"), "utf8");

    await main(["--regenerate"]);

    const outMd = join(dir, "out", "CL.md");
    const outDoc = join(dir, "out", "doc.md");
    const outFeed = join(dir, "out", "feed.atom");
    await main([
      "--from",
      "bundled",
      "--to",
      "bundled",
      "--version",
      "9.9.9",
      "--date",
      "2026-02-03",
      "--pr",
      "#12",
      "--contributor",
      "tester",
      "--out-md",
      outMd,
      "--out-doc",
      outDoc,
      "--out-feed",
      outFeed,
    ]);
    assert.match(await readFile(outMd, "utf8"), /9\.9\.9/);
    assert.match(await readFile(outDoc, "utf8"), /9\.9\.9/);
    assert.match(await readFile(outFeed, "utf8"), /tester/);
    // second run reads the existing files
    await main(["--from", "bundled", "--to", "bundled", "--out-md", outMd, "--out-feed", outFeed]);
    assert.ok(out.some((l) => l.includes("Wrote Atom feed")));
  } finally {
    process.stdout.write = origWrite;
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});
