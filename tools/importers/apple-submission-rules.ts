/**
 * Apple's SDK minimum for App Store Connect uploads, as create and update blocks on one SDK rule per platform.
 * A revised date keeps the earlier claim on the rule. A platform the notice does not name is left alone.
 *
 *   node dist/tools/importers/apple-submission-rules.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/apple-submission-rules.js --record   read Apple again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { ConsequenceMilestoneDefinition } from "../../src/domain.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { writeRegistry } from "../build/registry-shards.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { stripHtml } from "./html.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { archiveCapture, liveContext } from "./kit/http.js";
import { renderPromotion } from "./promote.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const PAGE_URL = "https://developer.apple.com/support/upcoming-requirements/";
export const SELECTION_PATH = "tools/importers/selection/apple-submission-rules.json";
export const RECORDING_PATH = "tests/importers/recordings/apple-submission-rules/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/apple-submission-rules/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/apple-submission-rules.json";
const REGISTRY_PATH = "registry/swift.json";
const REQUEST_CAP = 5;

export interface SubmissionNotice {
  /** Article id on Apple's page. */
  anchor: string;
  /** Digest of the article text. */
  revision: string;
  date: string;
  /** Required together with the SDK of the app's platform. */
  xcode: string;
  /** Alternatives: one per app platform, keyed like `ios`. */
  sdks: Record<string, number>;
}

export interface Selection {
  capturedAt: string;
  archiveUrl?: string;
  eligibleKeys: string[];
  inputs?: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  [key: string]: unknown;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const MONTHS = "January February March April May June July August September October November December".split(" ");

/** An article that states a build requirement in any other shape is reported, never guessed. */
export function parseNotices(html: string) {
  const notices: SubmissionNotice[] = [];
  const unresolved: { key: string; reason: string }[] = [];
  for (const [, anchor, body] of html.matchAll(/<article\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/article>/gu)) {
    const text = stripHtml(body!)
      .replaceAll(/&nbsp;|\u00a0/gu, " ")
      .replaceAll(/\s+/gu, " ")
      .replaceAll(/ ([.,])/gu, "$1")
      .trim();
    if (!/must be built with/iu.test(text)) continue;
    const found =
      /(?:Since|Starting) (\w+) (\d{1,2}), (\d{4}) Apps uploaded to App Store Connect must be built with Xcode (\d+(?:\.\d+)?) or later using an SDK for ([^.]+)\./u.exec(
        text,
      );
    const month = MONTHS.indexOf(found?.[1] ?? "") + 1;
    const sdks = Object.fromEntries(
      [...(found?.[5] ?? "").matchAll(/(iOS|iPadOS|tvOS|visionOS|watchOS|macOS) (\d+)/gu)].map(([, name, major]) => [
        name!.toLowerCase(),
        Number(major),
      ]),
    );
    if (!found || !month || !Object.keys(sdks).length) {
      unresolved.push({ key: anchor!, reason: "unrecognized-wording: no date, Xcode and SDK list in the known form." });
      continue;
    }
    const date = `${found[3]}-${String(month).padStart(2, "0")}-${found[2]!.padStart(2, "0")}`;
    notices.push({ anchor: anchor!, revision: sha256(text), date, xcode: found[4]!, sdks });
  }
  if (!notices.length) throw new ImporterError("Partial response: no SDK minimum notice on the page.");
  return { notices, unresolved };
}

type Superseded = { deadline: string; replacedAt: string };

function milestones(notice: SubmissionNotice, accessedAt: string, archiveUrl?: string) {
  const source = {
    title: "Apple upcoming requirements: SDK minimum requirements",
    url: PAGE_URL,
    pointer: `#${notice.anchor}`,
    accessedAt,
    ...(archiveUrl ? { archiveUrl, archivedAt: captureDate(archiveUrl) } : {}),
  };
  return (["create", "update"] as const).map(
    (operation): ConsequenceMilestoneDefinition => ({
      id: operation === "create" ? "new-submission" : "update-submission",
      event: operation === "create" ? "creation-block" : "update-block",
      operation,
      scope: "package",
      date: notice.date,
      datePrecision: "day",
      projection: "documented",
      source,
      note: `App Store Connect uploads only. Also requires Xcode ${notice.xcode} or later.`,
    }),
  );
}

function captureDate(archiveUrl: string): string {
  const day = /\/web\/(\d{4})(\d{2})(\d{2})/u.exec(archiveUrl)!;
  return `${day[1]}-${day[2]}-${day[3]}`;
}

/** Updates the rule of each named platform. A minimum with no rule yet is left for review. */
export function applyNotices(
  rules: readonly RegistryV2Rule[],
  notices: readonly SubmissionNotice[],
  accessedAt: string,
  archiveUrl?: string,
) {
  const next = [...rules];
  const changed: string[] = [];
  const covered = new Map<string, SubmissionNotice>();
  const unresolved: { key: string; reason: string }[] = [];
  for (const notice of notices) {
    for (const [platform, major] of Object.entries(notice.sdks)) {
      const key = `${platform}-sdk@${major}`;
      const index = next.findIndex(
        (rule) => rule.purl === `pkg:generic/${platform}-sdk` && rule.vers.endsWith(`<${major}.0.0`),
      );
      const rule = next[index];
      if (!rule) {
        unresolved.push({ key, reason: "no-rule: a new minimum needs a reviewed rule." });
        continue;
      }
      covered.set(key, notice);
      // Claim content only, so a refresh that finds the same facts writes nothing.
      const claim = (items: readonly ConsequenceMilestoneDefinition[] = []) =>
        items.map((item) => [item.operation, item.date, item.source.pointer, item.note]);
      const consequences = milestones(notice, accessedAt, archiveUrl);
      if (rule.deadline === notice.date && isDeepStrictEqual(claim(rule.consequences), claim(consequences))) continue;
      const extension = rule["x-apple-submission"] as { superseded: Superseded[] } | undefined;
      next[index] = {
        ...rule,
        deadline: notice.date,
        consequences,
        ...(rule.deadline && rule.deadline !== notice.date
          ? {
              "x-apple-submission": {
                superseded: [...(extension?.superseded ?? []), { deadline: rule.deadline, replacedAt: accessedAt }],
              },
            }
          : {}),
      };
      changed.push(rule.id);
    }
  }
  return { rules: next, changed, covered, unresolved };
}

export async function collect(context: ImporterContext) {
  return parseNotices(await context.fetchText(PAGE_URL));
}

export function coverageReport(
  selection: Selection,
  applied: ReturnType<typeof applyNotices>,
  unresolved: { key: string; reason: string }[],
  baseline: { coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const numerator = selection.eligibleKeys.filter((key) => applied.covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: sha256(JSON.stringify(selection.eligibleKeys)) },
    coverage: {
      numerator,
      denominator: selection.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: [...applied.covered].map(([key, { date, xcode, anchor }]) => ({
      key,
      date,
      xcode,
      source: `${PAGE_URL}#${anchor}`,
    })),
    unresolved: [...unresolved, ...applied.unresolved],
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded Apple requirements page", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
    evidence: selection.archiveUrl,
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<Selection>(SELECTION_PATH);
  const content = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(content) as { rules: RegistryV2Rule[] };
  if (values.record) {
    const now = isoDate(new Date());
    const live = await scanCheckpoint(liveContext(), ".cache/apple-submission-rules", now, REQUEST_CAP);
    const fresh = parseNotices(await live.fetchText(PAGE_URL));
    const current = applyNotices(registry.rules, fresh.notices, now, selection.archiveUrl);
    if (selection.inputs && !current.changed.length) {
      console.log("Apple SDK minimums are unchanged.");
      return;
    }
    // The first run keeps the capture chosen with the cohort; a later change gets its own.
    if (!selection.archiveUrl || selection.inputs) selection.archiveUrl = await archiveCapture(PAGE_URL);
    const recorder = recordingContext(live);
    await collect(recorder.context);
    await writeRecording(RECORDING_PATH, recorder.recording("apple-submission-rules"));
    const saved = await readRecording(RECORDING_PATH);
    selection.capturedAt = saved.recordedAt;
    selection.inputs = saved.responses.map(({ url, body = "" }) => ({
      url,
      accessedAt: saved.recordedAt,
      sha256: sha256(body),
      pointer: "article",
    }));
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording));
  const second = await collect(replayContext(recording));
  const applied = applyNotices(registry.rules, first.notices, selection.capturedAt, selection.archiveUrl);
  if (applied.changed.length) {
    registry.rules = applied.rules;
    writeRegistry(REGISTRY_PATH, renderPromotion(content, registry as never, applied.changed));
  }
  const report = coverageReport(
    selection,
    applied,
    first.unresolved,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) &&
      !applyNotices(applied.rules, second.notices, selection.capturedAt, selection.archiveUrl).changed.length,
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${applied.changed.length} Apple SDK rules changed.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
