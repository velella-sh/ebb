import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBlocks } from "./inventory.js";

const sourceFiles: Record<string, string> = { python: "check.py", go: "main.go" };

/** The guide's "Install" through "Check a component" sections as one shell script and the output it promises. */
export function quickstartScript(markdown: string): { script: string; expected: string } {
  const start = markdown.indexOf("\n## Install\n");
  const check = markdown.indexOf("\n## Check a component\n", start);
  if (start < 0 || check < 0) throw new Error('Expected "## Install" followed by "## Check a component"');
  const end = markdown.indexOf("\n## ", check + 1);
  const script: string[] = [];
  let expected = "";
  for (const { language, code } of parseBlocks("guide", markdown.slice(start, end < 0 ? undefined : end))) {
    const file = sourceFiles[language];
    if (language === "sh" || language === "bash") script.push(code);
    else if (file) script.push(`cat > ${file} <<'QUICKSTART'\n${code}\nQUICKSTART`);
    else if (language === "text") expected = code.trim();
    else throw new Error(`Unsupported quick start block: ${language || "(plain)"}`);
  }
  if (!expected) throw new Error("Add a text block with the expected output");
  return { script: script.join("\n"), expected };
}

export function webLinks(markdown: string, base?: string): string[] {
  const targets = [...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? "");
  const links = targets.flatMap((target) => {
    if (target.startsWith("https://")) return [target];
    // Relative links in a repository's docs are covered by the internal link check.
    return base && !target.startsWith("#") ? [new URL(target, base).href] : [];
  });
  return [...new Set(links)];
}

if (import.meta.main) {
  const [file, base] = process.argv.slice(2);
  if (!file) throw new Error("Usage: quickstart.js <guide.md> [base-url]");
  const markdown = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  for (const link of webLinks(markdown, base)) {
    const { ok, status } = await fetch(link, { signal: AbortSignal.timeout(30_000) });
    if (!ok) throw new Error(`${file}: ${link} returned HTTP ${status}`);
  }
  const { script, expected } = quickstartScript(markdown);
  const cwd = mkdtempSync(join(tmpdir(), "ebb-quickstart-"));
  try {
    const output = execFileSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      // A fresh home keeps caches from hiding a missing step. Go's module cache must stay removable.
      env: { PATH: process.env.PATH, HOME: cwd, GOFLAGS: "-modcacherw" },
      timeout: 600_000,
    });
    process.stdout.write(output);
    if (!output.trimEnd().endsWith(expected)) throw new Error(`${file}: expected the output to end with\n${expected}`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
