import { readFileSync, writeFileSync } from "node:fs";
import { cliContract } from "./cli.js";
import { mcpContract } from "./mcp.js";
import { subpathsContract } from "./subpaths.js";

export const generators = { cli: cliContract, mcp: mcpContract, subpaths: subpathsContract };
export const snapshotPath = (name: keyof typeof generators) => `api/${name}.contract.json`;

export function snapshotText(value: unknown): string {
  return `${JSON.stringify(
    value,
    (_key, child: unknown) => {
      if (!child || typeof child !== "object" || Array.isArray(child)) return child;
      return Object.fromEntries(Object.entries(child).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    },
    2,
  )}\n`;
}

export function readSnapshot(name: keyof typeof generators): unknown {
  return JSON.parse(readFileSync(snapshotPath(name), "utf8"));
}

if (process.argv[2] === "--write") {
  for (const name of Object.keys(generators) as (keyof typeof generators)[]) {
    writeFileSync(snapshotPath(name), snapshotText(await generators[name]()));
  }
}
