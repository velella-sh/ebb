import { readFileSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { name: string; version: string };
const jsr = JSON.parse(readFileSync("jsr.json", "utf8")) as { version: string };
const server = JSON.parse(readFileSync("server.json", "utf8")) as {
  version: string;
  packages: { registryType: string; identifier: string; version: string }[];
};
const serverPackage = server.packages.find(
  ({ registryType, identifier }) => registryType === "npm" && identifier === pkg.name,
);
const source = readFileSync("src/version.ts", "utf8");
const declaration = /^export const VERSION = "[^"\n]+";$/mu;

if (!serverPackage || !declaration.test(source) || !/^\d+\.\d+\.\d+$/u.test(pkg.version)) {
  throw new Error("Cannot synchronize npm, MCP, JSR and runtime release versions.");
}

jsr.version = pkg.version;
server.version = pkg.version;
serverPackage.version = pkg.version;
writeFileSync("jsr.json", `${JSON.stringify(jsr, null, 2)}\n`);
writeFileSync("server.json", `${JSON.stringify(server, null, 2)}\n`);
writeFileSync("src/version.ts", source.replace(declaration, `export const VERSION = "${pkg.version}";`));
