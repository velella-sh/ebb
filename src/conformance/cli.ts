import { wantsJson, writeCliError } from "../cli/errors.js";
import { EbbError } from "../errors.js";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { findPackageFileSync } from "../package-files.js";
import { runConsumer, type Vector } from "./consumer.js";
import { checkProducer } from "./producer.js";

const usage = `Usage:
  ebb conformance producer <file>
  ebb conformance consumer [--report <file>] [--schemes <list>] [--profiles <list>] [--vectors <file>] -- <command> [args...]
`;

export async function runConformance(
  args: string[],
  io: { stdout: { write(text: string): unknown }; stderr: { write(text: string): unknown } },
): Promise<number> {
  const [mode, file] = args;
  if (mode === "--help" || mode === "-h") {
    io.stdout.write(usage);
    return 0;
  }
  try {
    if (mode === "producer" && file && args.length === 2) {
      const issues = await checkProducer(
        JSON.parse(await readFile(file, "utf8")),
        new Date().toISOString().slice(0, 10),
      );
      if (issues.length) io.stderr.write(`${issues.join("\n")}\n`);
      else io.stdout.write("Producer document passed.\n");
      return issues.length ? 1 : 0;
    }
    const end = args.indexOf("--");
    const [command, ...commandArgs] = args.slice(end + 1);
    if (mode !== "consumer" || end < 1 || !command) {
      return writeCliError(io.stderr, new EbbError("internal", `Unknown conformance command "${command}".`), {
        exit: 2,
        remedy: usage.trim(),
      });
    }
    const { values } = parseArgs({
      args: args.slice(1, end),
      options: {
        report: { type: "string", default: "conformance-report.json" },
        schemes: { type: "string" },
        profiles: { type: "string" },
        vectors: { type: "string" },
      },
    });
    const profiles = values.profiles?.split(",").filter(Boolean);
    const defaultVectors = ["matching", "events", "predictions", "aliases", "vers-edges", "dates", "replacements"];
    const names = profiles?.includes("signed-distribution")
      ? profiles.length === 1
        ? ["distribution"]
        : [...defaultVectors, "distribution"]
      : defaultVectors;
    const paths = values.vectors
      ? [values.vectors]
      : names.map((name) => findPackageFileSync(`conformance/vectors/${name}.json`, import.meta.url));
    const vectors: Vector[] = [];
    for (const path of paths) {
      const entries: unknown = JSON.parse(await readFile(path, "utf8"));
      if (
        !Array.isArray(entries) ||
        !entries.length ||
        entries.some(
          (entry) =>
            typeof entry?.id !== "string" ||
            entry.expected === undefined ||
            [entry.schemes, entry.profiles].some(
              (tags) => tags !== undefined && (!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string")),
            ),
        )
      )
        throw new EbbError("data-unavailable", `${path}: expected a nonempty array of conformance vectors`);
      vectors.push(...entries);
    }
    const results = await runConsumer([command, ...commandArgs], vectors, {
      ...(values.schemes === undefined ? {} : { schemes: values.schemes.split(",").filter(Boolean) }),
      ...(profiles === undefined ? {} : { profiles }),
    });
    const pass = results.filter(({ status }) => status === "pass").length;
    const fail = results.filter(({ status }) => status === "fail").length;
    const summary = { pass, fail, skipped: results.length - pass - fail };
    await writeFile(values.report, `${JSON.stringify({ ...summary, results }, null, 2)}\n`);
    io.stdout.write(
      `${summary.pass} passed, ${summary.fail} failed, ${summary.skipped} skipped. Report: ${values.report}\n`,
    );
    return fail ? 1 : 0;
  } catch (error) {
    return writeCliError(io.stderr, error, { json: wantsJson(args), exit: 2, remedy: usage.trim() });
  }
}
