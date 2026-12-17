import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { EbbError } from "../../errors.js";
import { writeCliError } from "../errors.js";
import type { CliIo } from "../context.js";

const sbomUsage = "Usage: ebb sbom enrich <file> [--out <file>] [--format cyclonedx|spdx] [--predictions]";

export async function runSbom(args: string[], io: CliIo): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args,
      options: {
        out: { type: "string" },
        format: { type: "string" },
        predictions: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
    });
    if (values.help) {
      io.stdout.write(`${sbomUsage}\n`);
      return 0;
    }
    const [command, file] = positionals;
    if (command !== "enrich" || !file || positionals.length !== 2) throw new EbbError("internal", sbomUsage);
    const format = values.format;
    if (format !== undefined && format !== "cyclonedx" && format !== "spdx") {
      throw new EbbError("internal", "--format must be cyclonedx or spdx.");
    }
    if (values.out !== undefined && resolve(file) === resolve(values.out)) {
      throw new EbbError("internal", "Choose an output path different from the input SBOM.");
    }
    const { enrichSbom } = await import("../../sbom/index.js");
    const input: unknown = JSON.parse(readFileSync(file, "utf8"));
    const { document, summary } = enrichSbom(input, format, undefined, { predictions: values.predictions === true });
    const output = `${JSON.stringify(document, null, 2)}\n`;
    const report = `${JSON.stringify(summary)}\n`;
    if (values.out !== undefined) {
      const { writeAtomically } = await import("../../data-update.js");
      await writeAtomically(values.out, output);
      io.stdout.write(report);
    } else {
      io.stdout.write(output);
      io.stderr.write(report);
    }
    return 0;
  } catch (error) {
    return writeCliError(io.stderr, error, { exit: 2, remedy: sbomUsage });
  }
}
