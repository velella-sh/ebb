import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { loadRegistries, type SourceReport } from "../check-sources.js";
import { captureBody, evidenceReader, verifyRefresh } from "../refresh-evidence.js";
import type { Capture } from "../rule-checks/machine/claim.js";
import { gateVersion } from "../rule-checks/gates.js";
import { limitFor } from "../safety/budget.js";
import type { Locators } from "../vendor-drift/locator.js";
import { documentKey, freshCapture } from "../vendor-drift/propose.js";
import { applyHealToRegistry, formatHealPrBody, healDeadSource } from "./index.js";

const exec = promisify(execFile);

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { report: { type: "string" }, out: { type: "string" }, "dry-run": { type: "boolean" } },
  });
  const report = JSON.parse(await readFile(values.report ?? "source-report.json", "utf8")) as SourceReport;
  const registries = await loadRegistries("registry");
  const results = [];
  const day = new Date().toISOString().slice(0, 10);
  const observe = evidenceReader(day);
  const attempted = new Map<string, number>();
  const entries = [
    ...(report.unreachable ?? []),
    ...(report["archived-only"] ?? []),
    ...(report.changed ?? [])
      .filter(({ reasons }) => reasons.includes("redirect") || reasons.includes("final-url"))
      .map(({ url, reasons }) => ({ url, reason: reasons.join(", ") })),
  ];
  for (const { url, reason } of new Map(entries.map((entry) => [entry.url, entry])).values()) {
    const affected = registries
      .map(({ registry }) => ({
        rules: registry.rules.filter(({ sources }) => sources.some((source) => source.url === url)),
        size: registry.rules.length,
      }))
      .filter(({ rules }) => rules.length);
    const rules = affected.flatMap(({ rules }) => rules);
    if (!rules.length) continue;
    if (
      affected.some(
        ({ rules, size }) => (attempted.get(rules[0]!.ecosystem) ?? 0) + rules.length > limitFor("changed", size),
      )
    ) {
      results.push({ url, result: "budget" });
      continue;
    }
    const original = await observe(url);
    if (original && original.finalUrl === url) {
      const current = await verifyRefresh(".", rules, day, new Map([[url, original]]), false);
      if (
        Object.values(current.gates).some((gates) =>
          gates.some(
            ({ entry }) => entry.tool === gateVersion && entry.check === "claim-on-source" && entry.result === "pass",
          ),
        )
      ) {
        results.push({ url, result: "live" });
        continue;
      }
    }
    const healed = await healDeadSource(url, rules, [{ timestamp: report.checkedAt, error: reason }], {
      fetchFn: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12_000) }),
    });
    if (!healed.candidate) {
      results.push({ url, result: "unresolved", healed });
      continue;
    }
    const temp = await mkdtemp(join(tmpdir(), "ebb-refresh-heal-"));
    const tree = join(temp, "tree");
    try {
      await exec("git", ["worktree", "add", "--detach", tree, "HEAD"]);
      await symlink(resolve("node_modules"), join(tree, "node_modules"));
      await applyHealToRegistry(healed, join(tree, "registry"));
      const updated = await loadRegistries(join(tree, "registry"));
      const ids = new Set(rules.map(({ id }) => id));
      const candidates = updated.flatMap(({ registry }) => registry.rules.filter(({ id }) => ids.has(id)));
      const captures = new Map<string, Capture>();
      const locatorsPath = join(tree, "tools/vendor-drift/locators.json");
      if (healed.decision === "archive" && original) {
        results.push({ url, result: "live", healed });
        continue;
      }
      if (healed.decision === "relocate") {
        const newUrl = healed.candidate.url;
        const archive = await freshCapture(newUrl, day);
        if (!archive) throw new Error("Relocated source has no verified capture");
        captures.set(archive.capture.url, captureBody(archive.capture.url, archive.content, day));
        for (const rule of candidates)
          for (const source of rule.sources) {
            if (source.url !== newUrl) continue;
            source.archiveUrl = archive.capture.url;
            source.archivedAt = archive.capture.day;
            const sourceMap = rule["x-release-line-sources"];
            if (sourceMap)
              for (const [line, value] of Object.entries(sourceMap)) {
                if (value === url) sourceMap[line] = newUrl;
              }
          }
        const locators = JSON.parse(await readFile(locatorsPath, "utf8")) as Locators;
        const previous = locators[url];
        if (previous?.length) {
          locators[newUrl] = [...(locators[newUrl] ?? []), ...previous];
          delete locators[url];
          await writeFile(locatorsPath, `${JSON.stringify(locators, null, 2)}\n`);
        }
      }
      for (const rule of candidates)
        for (const source of rule.sources) {
          for (const target of [source.url, source.archiveUrl]) {
            if (!target || captures.has(target)) continue;
            const capture = await observe(target);
            if (capture) captures.set(target, capture);
          }
        }
      const result = await verifyRefresh(tree, candidates, day, captures, !values["dry-run"]);
      if (!result.passed) {
        results.push({ url, result: "held", gates: result.gates });
        continue;
      }
      let pr: string | undefined;
      if (!values["dry-run"]) {
        const body = join(temp, "body.md");
        await writeFile(body, formatHealPrBody(healed));
        pr = (
          await exec("bash", [resolve("tools/safety/publish-refresh.sh"), `source-heal-${documentKey(url)}`, body], {
            cwd: tree,
          })
        ).stdout.trim();
      }
      for (const { ecosystem } of rules) attempted.set(ecosystem, (attempted.get(ecosystem) ?? 0) + 1);
      results.push({ url, result: "eligible", gates: result.gates, pr });
    } catch (error) {
      results.push({ url, result: "held", reason: (error as Error).message });
    } finally {
      await exec("git", ["worktree", "remove", "--force", tree]).catch(() => undefined);
      await rm(temp, { recursive: true, force: true });
    }
  }
  const output = `${JSON.stringify({ day, attempted: results.length, results }, null, 2)}\n`;
  if (values.out) await writeFile(values.out, output);
  else process.stdout.write(output);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
