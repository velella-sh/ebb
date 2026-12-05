import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../src/registry.js";
import { runValidate } from "../../src/validate/cli.js";
import {
  declarationSchemaId,
  manifestComponent,
  type Declaration,
  DeclarationError,
} from "../../src/validate/declaration.js";

type Registry = "npm" | "pypi";
type Line = NonNullable<Declaration["lines"]>[number];

const endFields = new Map<string, "endOfActiveSupport" | "endOfSupport" | "endOfExtendedSupport" | "endOfLife">([
  ["active ends", "endOfActiveSupport"],
  ["end of active support", "endOfActiveSupport"],
  ["end of mainstream support", "endOfActiveSupport"],
  ["end of support", "endOfSupport"],
  ["support ends", "endOfSupport"],
  ["lts ends", "endOfSupport"],
  ["support end date", "endOfSupport"],
  ["end of lts date", "endOfSupport"],
  ["end of extended support", "endOfExtendedSupport"],
  ["extended support ends", "endOfExtendedSupport"],
  ["end of life", "endOfLife"],
  ["eol", "endOfLife"],
  ["eol start", "endOfLife"],
]);

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/u, "")
    .replace(/\|$/u, "")
    .split("|")
    .map((cell) => cell.trim().replaceAll("**", "").replaceAll("`", ""));
}

const isVersionHeading = (heading: string) =>
  /^(?:[a-z0-9.-]+ )?version(?: series| line)?$|^release(?: series| line)?$/u.test(heading);

export function supportTable(markdown: string): { headings: string[]; rows: string[][] } | undefined {
  const lines = markdown.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    if (!line.includes("|")) continue;
    const headings = cells(line).map((cell) => cell.toLowerCase());
    const separator = cells(lines[index + 1] ?? "");
    if (
      headings.length < 2 ||
      separator.length !== headings.length ||
      !separator.every((cell) => /^:?-{3,}:?$/u.test(cell))
    )
      continue;
    if (!headings.some(isVersionHeading)) continue;
    if (!headings.some((h) => endFields.has(h) || /^(?:(?:security )?support(?: status|ed)?|status)$/u.test(h)))
      continue;
    const rows: string[][] = [];
    for (const row of lines.slice(index + 2)) {
      if (!row.includes("|")) break;
      rows.push(cells(row));
    }
    if (rows.length) return { headings, rows };
  }
}

function versionRange(value: string, registry: Registry, versionHeading: string): string | undefined {
  const wildcard = /^v?(\d+)(?:\.(\d+))?\.[xX*]$/u.exec(value);
  const releaseLine = / (series|line)$/u.test(versionHeading) ? /^v?(\d+)(?:\.(\d+))?$/u.exec(value) : undefined;
  const line = wildcard ?? releaseLine;
  if (line) {
    const major = Number(line[1]);
    const minor = line[2] === undefined ? undefined : Number(line[2]);
    if (!Number.isSafeInteger(major + 1) || (minor !== undefined && !Number.isSafeInteger(minor + 1))) return undefined;
    const from = minor === undefined ? `${major}.0` : `${major}.${minor}`;
    const to = minor === undefined ? `${major + 1}.0` : `${major}.${minor + 1}`;
    return registry === "npm" ? `vers:npm/>=${from}.0|<${to}.0-0` : `vers:pypi/>=${from}|<${to}`;
  }
  const interval = /^v?(\d+\.\d+\.\d+)\s*[-–]\s*v?(\d+\.\d+\.\d+)$/u.exec(value);
  if (interval) return `vers:${registry}/>=${interval[1]}|<=${interval[2]}`;
  const exact = /^v?(\d+\.\d+\.\d+)$/u.exec(value)?.[1];
  return exact === undefined ? undefined : `vers:${registry}/${exact}`;
}

function exactDate(value: string): string | undefined {
  if (isIsoDate(value)) return value;
  const english =
    /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/iu.exec(
      value,
    );
  if (!english) return undefined;
  const months = "january february march april may june july august september october november december".split(" ");
  const month = String(months.indexOf(english[1]!.toLowerCase()) + 1).padStart(2, "0");
  const date = `${english[3]!}-${month}-${english[2]!.padStart(2, "0")}`;
  return isIsoDate(date) ? date : undefined;
}

export function draftDeclaration(registry: Registry, name: string, markdown: string, policy: string) {
  let component: string;
  try {
    component = manifestComponent(registry, name);
  } catch (error) {
    if (!(error instanceof DeclarationError)) throw error;
    return { reason: "invalid package name" };
  }
  const table = supportTable(markdown);
  if (!table) return { reason: "no readable version and support table" };
  const versionIndex = table.headings.findIndex(isVersionHeading);
  if (!table.headings.some((heading) => endFields.has(heading)))
    return { reason: "the support table publishes status without dates" };
  const lines: Line[] = [];
  const omissions: string[] = [];
  for (const row of table.rows) {
    const version = row[versionIndex] ?? "";
    const versions = versionRange(version, registry, table.headings[versionIndex]!);
    if (!versions || row.length !== table.headings.length) {
      omissions.push(`unreadable range or row: ${version}`);
      continue;
    }
    const line: Line = { versions };
    for (const [index, heading] of table.headings.entries()) {
      const field = endFields.get(heading);
      if (!field) continue;
      const cell = row[index] ?? "";
      if (/^(?:|—|-|n\/a|tbd)$/iu.test(cell)) continue;
      const day = exactDate(cell);
      if (day) line[field] = day;
      else omissions.push(`no exact UTC calendar day for ${version} (${heading}): ${cell}`);
    }
    if (Object.keys(line).length === 1) omissions.push(`no exact dates stated for ${version}`);
    else lines.push(line);
  }
  if (!lines.length) return { reason: omissions.join("; ") };
  return { declaration: { $schema: declarationSchemaId, component, policy, lines }, omissions };
}

async function main(args: string[]) {
  const [registry, name, table, policy] = args;
  if ((registry !== "npm" && registry !== "pypi") || !name || !table || !policy || args.length !== 4) {
    throw new Error("Usage: draft <npm|pypi> <package> <support-table.md> <evidence URL>");
  }
  const result = draftDeclaration(registry, name, await readFile(table, "utf8"), policy);
  if (!result.declaration) {
    process.stdout.write(`no draft: ${result.reason}\n`);
    return 1;
  }
  const output = `${JSON.stringify(result.declaration, null, 2)}\n`;
  const temporary = await mkdtemp(join(tmpdir(), "ebb-declaration-draft-"));
  try {
    const path = join(temporary, "lifecycle.json");
    await writeFile(path, output);
    const code = await runValidate([path, "--kind", "declaration"], {
      stdout: process.stderr,
      stderr: process.stderr,
    });
    if (code !== 0) {
      process.stdout.write("no draft: the declaration did not pass ebb validate\n");
      return code;
    }
    for (const reason of result.omissions) process.stderr.write(`no draft for ${reason}\n`);
    for (const { versions, ...dates } of result.declaration.lines) {
      for (const [milestone, date] of Object.entries(dates)) {
        process.stderr.write(`${versions} ${milestone} ${date}: ${policy}\n`);
      }
    }
    process.stdout.write(output);
    return 0;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = 2;
    });
}
