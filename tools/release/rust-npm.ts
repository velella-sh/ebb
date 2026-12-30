// The Rust build as npm packages: one per platform, and a launcher that lists them as optional dependencies.
// `pack <version> <binaries> <out>` reads <binaries>/<target>/ebb[.exe]. `smoke <version> <out>` installs the packed
// npm packages and the packed crate on this machine and runs both.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { check, isMain, run } from "../process/exec.ts";

export const platforms = [
  { target: "x86_64-unknown-linux-gnu", os: "linux", cpu: "x64", libc: "glibc" },
  { target: "aarch64-unknown-linux-gnu", os: "linux", cpu: "arm64", libc: "glibc" },
  { target: "x86_64-unknown-linux-musl", os: "linux", cpu: "x64", libc: "musl" },
  { target: "aarch64-unknown-linux-musl", os: "linux", cpu: "arm64", libc: "musl" },
  { target: "aarch64-apple-darwin", os: "darwin", cpu: "arm64" },
  { target: "x86_64-apple-darwin", os: "darwin", cpu: "x64" },
  { target: "x86_64-pc-windows-msvc", os: "win32", cpu: "x64" },
];

export const platformName = ({ os, cpu, libc }: { os: string; cpu: string; libc?: string }) =>
  `@velella/ebb-${os}-${cpu}${libc === "musl" ? "-musl" : ""}`;

const licences = ["LICENSE", "LICENSE-DATA", "ATTRIBUTION.md"];

const launcher = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const musl = process.platform === "linux" && !process.report.getReport().header.glibcVersionRuntime;
const name = \`@velella/ebb-\${process.platform}-\${process.arch}\${musl ? "-musl" : ""}\`;
let binary;
try {
  binary = createRequire(import.meta.url).resolve(\`\${name}/ebb\${process.platform === "win32" ? ".exe" : ""}\`);
} catch {
  console.error(\`ebb: \${name} is not installed. Reinstall @velella/ebb with optional dependencies enabled.\`);
  process.exit(2);
}
const result = spawnSync(binary, process.argv.slice(2), { stdio: "inherit" });
if (result.error) throw result.error;
if (result.signal) process.kill(process.pid, result.signal);
else process.exit(result.status);
`;

export function manifests(version: string) {
  const root = JSON.parse(readFileSync("package.json", "utf8"));
  const shared = {
    version,
    license: root.license,
    homepage: root.homepage,
    repository: root.repository,
    publishConfig: root.publishConfig,
  };
  return {
    launcher: {
      name: root.name,
      description: root.description,
      ...shared,
      mcpName: root.mcpName,
      type: "module",
      bin: { ebb: "bin/ebb.js" },
      engines: root.engines,
      optionalDependencies: Object.fromEntries(platforms.map((platform) => [platformName(platform), version])),
      files: ["bin", ...licences],
    },
    platforms: platforms.map((platform) => {
      const binary = platform.os === "win32" ? "ebb.exe" : "ebb";
      return {
        target: platform.target,
        binary,
        manifest: {
          name: platformName(platform),
          description: `The ebb binary for ${platform.target}.`,
          ...shared,
          os: [platform.os],
          cpu: [platform.cpu],
          ...(platform.libc && { libc: [platform.libc] }),
          files: [binary, ...licences],
        },
      };
    }),
  };
}

// npm is a .cmd file on Windows, which needs a shell; every argument here is a plain file name or flag.
const shell = process.platform === "win32";

function packOne(directory: string, manifest: object, out: string) {
  writeFileSync(join(directory, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const file of licences) copyFileSync(file, join(directory, file));
  run("npm", ["pack", "--pack-destination", out], { cwd: directory, shell });
}

export function pack(version: string, binaries: string, out: string) {
  mkdirSync(out, { recursive: true });
  const destination = resolve(out);
  const all = manifests(version);
  for (const { target, binary, manifest } of all.platforms) {
    const directory = mkdtempSync(join(tmpdir(), "ebb-npm-"));
    copyFileSync(join(binaries, target, binary), join(directory, binary));
    chmodSync(join(directory, binary), 0o755);
    packOne(directory, manifest, destination);
  }
  const directory = mkdtempSync(join(tmpdir(), "ebb-npm-"));
  mkdirSync(join(directory, "bin"));
  writeFileSync(join(directory, "bin", "ebb.js"), launcher, { mode: 0o755 });
  packOne(directory, all.launcher, destination);
}

// The stub binary exits 2 until package E6, so the version in the output is the check.
function reportsVersion(version: string, command: string, args: string[], cwd: string, useShell = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell: useShell });
  const output = `${result.stdout}${result.stderr}`;
  process.stdout.write(output);
  check(output.includes(`ebb ${version}`), `${command} ${args.join(" ")} did not report ebb ${version}.`);
}

export function smoke(version: string, out: string) {
  const musl = process.platform === "linux" && !(process.report.getReport() as any).header.glibcVersionRuntime;
  const host = platforms.find(
    (p) => p.os === process.platform && p.cpu === process.arch && (!p.libc || (p.libc === "musl") === musl),
  );
  check(host, `No package for ${process.platform}-${process.arch}.`);
  const consumer = mkdtempSync(join(tmpdir(), "ebb-consumer-"));
  // Locked to the packed bytes, as tools/ci-pins/install-ebb.ts does.
  const root = { dependencies: {} as Record<string, string> };
  const lock = { lockfileVersion: 3, packages: { "": root } as Record<string, object> };
  for (const name of [platformName(host), "@velella/ebb"]) {
    const file = `${name.slice(1).replace("/", "-")}-${version}.tgz`;
    copyFileSync(join(out, file), join(consumer, file));
    const resolved = `file:${file}`;
    const integrity = `sha512-${createHash("sha512")
      .update(readFileSync(join(consumer, file)))
      .digest("base64")}`;
    const bin = name === "@velella/ebb" ? { ebb: "bin/ebb.js" } : undefined;
    root.dependencies[name] = resolved;
    lock.packages[`node_modules/${name}`] = { version, resolved, integrity, bin };
  }
  writeFileSync(join(consumer, "package.json"), JSON.stringify(root));
  writeFileSync(join(consumer, "package-lock.json"), JSON.stringify(lock));
  run("npm", ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: consumer, shell });
  reportsVersion(version, "npm", ["exec", "--offline", "--", "ebb", "--version"], consumer, shell);

  const crate = `velella-ebb-${version}`;
  copyFileSync(join(out, `${crate}.crate`), join(consumer, `${crate}.crate`));
  run("tar", ["-xzf", `${crate}.crate`], { cwd: consumer });
  const installed = join(consumer, "cargo");
  // From the repository, so that rust-toolchain.toml picks the compiler.
  run("cargo", ["install", "--locked", "--path", join(consumer, crate), "--root", installed]);
  reportsVersion(version, join(installed, "bin", "ebb"), ["--version"], consumer);
}

if (isMain(import.meta.url)) {
  const [command, version, ...paths] = process.argv.slice(2);
  if (command === "pack" && version && paths.length === 2) pack(version, paths[0]!, paths[1]!);
  else if (command === "smoke" && version && paths.length === 1) smoke(version, paths[0]!);
  else throw new Error("Usage: rust-npm.ts pack <version> <binaries> <out> | smoke <version> <out>");
}
