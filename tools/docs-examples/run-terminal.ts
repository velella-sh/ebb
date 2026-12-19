import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { type Outcome, runNode, skip } from "./consumer.js";
import type { Block } from "./inventory.js";

const ebbCommand = /(?:^|\|\s*)(?:ebb|npx\s+(?:-y\s+)?(?:@velella\/ebb|ebb)|bunx\s+@velella\/ebb)(?:\s+|$)/;
const fixtures: Record<string, string> = {
  "bom.json": "examples/cyclonedx/bom.json",
  "sbom.json": "examples/cyclonedx/bom.json",
  "sbom.syft.json": "tests/fixtures/grype/image-syft.json",
  "report.json": "tests/fixtures/trivy/image-report.json",
  "lifecycle.json": "examples/declaration/standalone/lifecycle.json",
  "registry.json": "registry/nodejs.json",
};

export function installTerminalFixtures(root: string, cwd: string): void {
  for (const [name, file] of Object.entries(fixtures)) {
    copyFileSync(join(root, file), join(cwd, name));
  }
  writeFileSync(
    join(cwd, "sbom.spdx.json"),
    JSON.stringify({
      spdxVersion: "SPDX-2.3",
      packages: [
        {
          name: "request",
          versionInfo: "2.88.2",
          externalRefs: [{ referenceType: "purl", referenceLocator: "pkg:npm/request@2.88.2" }],
        },
      ],
    }),
  );
  for (const name of ["dependencies.txt", "purls.txt"]) {
    writeFileSync(join(cwd, name), "pkg:npm/request@2.88.2\n");
  }
}

export interface Command {
  line: number;
  args: string[];
  exit: number;
  firstOutput?: string;
  stream?: "stdout" | "stderr";
  input?: string;
  prefix: string;
}

export function terminalCommands(block: Block): Command[] {
  const commands: Command[] = [];
  const lines = block.code.split("\n");
  const prompted = lines.some((line) => /^\s*\$ /.test(line));
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index]?.trim() ?? "";
    if (!raw || raw.startsWith("#") || (prompted && !raw.startsWith("$ "))) continue;
    const line = block.line + index + 1;
    let text = raw.replace(/^\$ /, "");
    while (text.endsWith("\\") && index < lines.length - 1) {
      text = `${text.slice(0, -1)} ${lines[++index]?.trim()}`;
    }
    const match = ebbCommand.exec(text);
    if (!match) continue;
    const prefix = text.slice(0, match.index + (match[0].startsWith("|") ? 1 : 0)).trim();
    const tail = text.slice(match.index + match[0].length);
    const exit = /(?:^|\s)#\s*exit(?:s)?(?:\s+code)?\s+(\d+)\s*$/i.exec(tail)?.[1];
    const tokens = tail.match(/"(?:[^"\\]|\\.)*"|'[^']*'|(?:\\.|[^\s"'])+/g) ?? [];
    const operator = tokens.findIndex((token) => token === "#" || token === ">" || token === ">>");
    const args = tokens
      .slice(0, operator < 0 ? undefined : operator)
      .map((token) => token.replace(/^(?:"(.*)"|'(.*)')$/, "$1$2").replace(/\\([:\s])/g, "$1"));
    const next = lines[index + 1]?.trim();
    const hint = /^# (Stdout|Stderr): (.+)$/i.exec(next ?? "");
    const firstOutput =
      hint?.[2] ?? (prompted && next && !/^(?:\$ |#)/.test(next) ? next.replaceAll("\\:", ":") : undefined);
    const input = /^cat ([\w.-]+)\s*\|?$/.exec(prefix)?.[1];

    commands.push({
      line,
      args,
      exit: Number(exit ?? (block.marker?.type === "exit" ? block.marker.detail : 0)),
      prefix,
      ...(input ? { input } : {}),
      ...(firstOutput ? { firstOutput } : {}),
      ...(hint?.[1] ? { stream: hint[1].toLowerCase() as "stdout" | "stderr" } : {}),
    });
  }
  return commands;
}

function checkCommand(block: Block, command: Command, cwd: string, cli: string): Outcome {
  const { args, exit, line, input, firstOutput, prefix, stream } = command;
  const fail = (detail: string): Outcome => ({ block, line, status: "failed", detail });
  const offline = args.includes("--offline") || /^export EBB_OFFLINE=1$/m.test(block.code);
  if (
    (!offline && args[0] === "update" && !args.includes("--from") && !args.includes("--rollback")) ||
    args.includes("--fetch")
  ) {
    return fail("Mark commands that require network access with an example: network comment");
  }
  if (prefix && !input) return fail(`Unsupported command prefix: ${prefix}`);
  if (args.some((arg) => /^<.*>$|^\.\.\.$/.test(arg))) return fail("Command contains a placeholder");

  try {
    const stdin = input ? readFileSync(join(cwd, input), "utf8") : undefined;
    const child = runNode(cwd, [cli, ...(offline && !args.includes("--offline") ? ["--offline"] : []), ...args], stdin);
    if (child.status !== exit) {
      return fail(
        `Expected exit ${exit}, got ${child.status ?? child.error?.message ?? child.signal}: ${(child.stderr || child.stdout).split("\n")[0]}`,
      );
    }
    if (firstOutput) {
      const output = stream ? child[stream] : child.stdout || child.stderr;
      const actual = output.split(/\r?\n/, 1)[0]?.trim();
      if (firstOutput !== actual) {
        return fail(`Expected first output line ${JSON.stringify(firstOutput)}, got ${JSON.stringify(actual)}`);
      }
    }
    return { block, line, status: "run" };
  } catch (error) {
    return fail(String(error));
  }
}

export function runTerminal(blocks: readonly Block[], cwd: string): Outcome[] {
  const pkg = join(cwd, "node_modules/@velella/ebb/package.json");
  const { bin } = JSON.parse(readFileSync(pkg, "utf8")) as { bin: { ebb: string } };
  const cli = resolve(dirname(pkg), bin.ebb);
  if (relative(dirname(pkg), cli).startsWith("..")) throw new Error("Package bin is outside the installed package");
  return blocks
    .filter((block) => block.kind === "shell command")
    .flatMap((block) => {
      const skipped = skip(block);
      if (skipped) return [skipped];
      return terminalCommands(block).map((command) => checkCommand(block, command, cwd, cli));
    });
}
