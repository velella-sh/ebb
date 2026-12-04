import { wantsJson, writeCliError } from "../cli/errors.js";
import { EbbError } from "../errors.js";
import { stat } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { CliIo } from "../cli.js";
import { producerIssues } from "../conformance/producer.js";
import { discover, locate, readSource, type Diagnostic } from "./discover.js";
import { standaloneValidators } from "./issues.js";
import { SourceError } from "./locations.js";
import { type Format, validationReport } from "./report.js";

const usage = "Usage: ebb validate [path] [--kind declaration|document] [--format text|json|github]\n";
const documentSchema = "https://velella.sh/ebb/schemas/lifecycle/document.schema.json";

export async function runValidate(args: string[], io: CliIo): Promise<number> {
  const cwd = process.cwd();
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        kind: { type: "string" },
        format: { type: "string", default: "text" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) {
      io.stdout.write(usage);
      return 0;
    }
    const { kind, format } = values;
    if (positionals.length > 1) throw new EbbError("internal", "provide at most one path");
    if (kind !== undefined && kind !== "declaration" && kind !== "document") {
      throw new EbbError("internal", "--kind must be declaration or document");
    }
    if (format !== "text" && format !== "json" && format !== "github") {
      throw new EbbError("internal", "--format must be text, json, or github");
    }
    const path = resolve(cwd, positionals[0] ?? ".");
    const info = await stat(path);
    const directory = info.isDirectory();
    if (!info.isFile() && !directory) throw new EbbError("internal", "expected a regular file or project directory");
    if (kind === "document" && directory) throw new EbbError("internal", "--kind document requires a JSON file");

    // Manifests have their own rules, while a generic JSON file can carry either document type.
    const generic = !directory && !["package.json", "pyproject.toml", "lifecycle.json"].includes(basename(path));
    let file = relative(cwd, path) || ".";
    let diagnostics: Diagnostic[];
    try {
      const source = kind === "document" || (kind === undefined && generic) ? await readSource(path, cwd) : undefined;
      const json = source?.input as { schemaVersion?: unknown; $schema?: unknown; rules?: unknown } | null | undefined;
      const document =
        source &&
        (kind === "document" ||
          json?.schemaVersion !== undefined ||
          json?.rules !== undefined ||
          json?.$schema === documentSchema);
      if (document) {
        const today = new Date().toISOString().slice(0, 10);
        diagnostics = (await producerIssues(source.input, today)).map(({ text: _text, ...issue }) =>
          locate(source, issue),
        );
      } else {
        const { validateDeclaration } = await standaloneValidators();
        ({ file, diagnostics } = await discover(path, directory, cwd, validateDeclaration, source));
      }
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      diagnostics = [
        {
          id: kind === "document" || generic ? "ELF-DIST-01" : "ELF-DECLARATION-04",
          pointer: "",
          file: error.file,
          line: error.line,
          message: error.message,
        },
      ];
    }
    return writeReport(format, file, diagnostics, io);
  } catch (error) {
    return writeCliError(io.stderr, error, { json: wantsJson(args), exit: 2, remedy: usage.trim() });
  }
}

function writeReport(format: Format, file: string, diagnostics: Diagnostic[], io: CliIo): number {
  const stream = diagnostics.length && format === "text" ? io.stderr : io.stdout;
  stream.write(validationReport(format, file, diagnostics));
  return diagnostics.length ? 1 : 0;
}
