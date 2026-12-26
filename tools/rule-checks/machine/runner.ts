import type { RegistryV2Rule } from "../../../src/registry.js";
import { parseImageTable, RUNNER_IMAGES_README_URL } from "../../importers/runner-images.js";
import { containsDate } from "../../sources/source-date.js";
import type { Capture } from "./claim.js";

const LABEL = /^pkg:generic\/github-runner\/(.+)$/u;
const notice = /^https:\/\/(?:github\.com\/actions\/runner-images\/issues\/\d+|github\.blog\/changelog\/)/u;

/** The issue title and opening post, or a changelog page without its markup. */
function noticeText(body: string): string {
  const post = /"articleBody":("(?:[^"\\]|\\.)*")/u.exec(body)?.[1];
  if (!post) return body.replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " ");
  const title = /property="og:title" content="([^"]*)"/u.exec(body)?.[1] ?? "";
  return `${title}\n${JSON.parse(post) as string}`;
}

const names = (text: string, label: string) =>
  new RegExp(`(?<![\\w.-])${label.replaceAll(".", "\\.")}(?![\\w-]|\\.\\d)`, "iu").test(text);

/** GitHub's archived notice must name the retired label, its day and every replacement the rule records. */
export function runnerClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const label = LABEL.exec(rule.purl)?.[1];
  if (!label || (rule.event !== "removed" && rule.event !== "scheduled-end-of-life")) return;
  // Announcements write either the label or the OS name, such as "macOS 14" for macos-14.
  const written = [label, label.replace("-", " ")];
  const found = rule.sources.flatMap(({ url, archiveUrl }) => {
    const capture = notice.test(url) && archiveUrl ? captures.get(archiveUrl) : undefined;
    if (!capture) return [];
    const text = noticeText(capture.body);
    return written.some((name) => names(text, name)) && /\b(?:remov|retir|unsupported|deprecat)/iu.test(text)
      ? [{ url: capture.url, text }]
      : [];
  });
  if (!found.length) return;
  const unnamed = (rule.replacements ?? []).find(({ purl }) => {
    const target = LABEL.exec(purl)?.[1];
    return !target || !found.some(({ text }) => names(text, target));
  });
  if (unnamed)
    return {
      reason: `No archived GitHub notice names the replacement ${unnamed.purl}`,
    };
  // GitHub writes US numeric days, such as 6/28/2024, which containsDate does not read.
  const [year, month, day] = (rule.deadline ?? "").split("-");
  const numeric = new RegExp(`(?<![\\d/])0?${Number(month)}/0?${Number(day)}/${year}(?![\\d/])`, "u");
  return {
    location: found.map(({ url }) => `${url}: retirement notice for ${label}`).join("\n"),
    date: !!rule.deadline && found.some(({ text }) => containsDate(text, rule.deadline!) || numeric.test(text)),
    authoritative: true,
  };
}

/** A label listed in the runner-images "Available Images" table is one a workflow can move to. */
export function runnerRelease(
  purl: { type: string; namespace?: string | undefined; name: string },
  captures: ReadonlyMap<string, Capture>,
) {
  if (purl.type !== "generic" || purl.namespace !== "github-runner") return;
  const readme = captures.get(RUNNER_IMAGES_README_URL);
  return readme && parseImageTable(readme.body).some(({ labels }) => labels.includes(purl.name))
    ? { version: "0.0.0", retired: false }
    : undefined;
}
