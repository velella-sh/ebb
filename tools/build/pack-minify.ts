import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import type { RegistryV2 } from "../../src/registry.js";
import { compactNpmRegistry, packRegistry } from "./pack-registry.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

export interface PackFile {
  path: string;
  size: number;
}

export interface PackResult {
  name: string;
  version: string;
  size: number;
  unpackedSize: number;
  filename: string;
  files: PackFile[];
  entryCount: number;
}

function pack(cwd: string, args: string[]): PackResult {
  const stdout = execFileSync(npm, ["pack", "--ignore-scripts", "--json", ...args], { cwd, encoding: "utf8" });
  const result = (JSON.parse(stdout) as PackResult[])[0];
  if (!result) throw new Error("npm pack did not return a package");
  return result;
}

function compactJson(raw: Buffer): Buffer {
  return Buffer.from(JSON.stringify(JSON.parse(raw.toString("utf8"))));
}

export function packRegistryJson(path: string, root: string): Buffer {
  const raw = readFileSync(join(root, path));
  // The signed dataset's prediction table also ships in npm. Preserve its published hash.
  if (path === "registry/tables/predictions.json") return raw;
  return compactJson(raw);
}

export function packRelease(
  options: {
    root?: string;
    destination?: string;
    report?: (message: string) => void;
    compact?: boolean;
    registries?: ReadonlyMap<string, RegistryV2>;
  } = {},
): PackResult {
  const root = resolve(options.root ?? ".");
  const contents = pack(root, ["--dry-run"]);
  const compact = options.compact ?? compactNpmRegistry;
  const hasNodeBuild = contents.files.some(({ path }) => path === "dist/src/data-source.js");
  const stage = mkdtempSync(join(tmpdir(), "ebb-pack-"));
  try {
    for (const { path, size } of contents.files) {
      const source = join(root, path);
      const target = join(stage, path);
      mkdirSync(dirname(target), { recursive: true });

      const ecosystem = BUNDLED_ECOSYSTEMS.find((name) => path === `registry/${name}.json`);
      if (ecosystem && hasNodeBuild) {
        const document = options.registries?.get(ecosystem) ?? (JSON.parse(readFileSync(source, "utf8")) as RegistryV2);
        const { json, index } = packRegistry(document, compact);
        const indexPath = join(stage, "dist/src/registry-index", `${ecosystem}.json`);
        mkdirSync(dirname(indexPath), { recursive: true });
        writeFileSync(target, json);
        writeFileSync(indexPath, index);
      } else if (/^registry\/(?:tables\/)?[^/]+\.json$/u.test(path)) {
        const content = packRegistryJson(path, root);
        writeFileSync(target, content);
        if (content.length < size) options.report?.(`${path}: ${size - content.length} bytes saved`);
      } else if (
        /^schemas\/[^/]+\.schema\.json$/u.test(path) ||
        /^conformance\/(?:[^/]+\.schema|vectors\/[^/]+)\.json$/u.test(path)
      ) {
        // Compact unsigned npm copies. The standalone conformance archive uses the original source bytes.
        const content = compactJson(readFileSync(source));
        writeFileSync(target, content);
        if (content.length < size) options.report?.(`${path}: ${size - content.length} bytes saved`);
      } else if (/^dist\/src\/.+\.m?js$/u.test(path)) {
        // Keep the regular build readable. Compact only the staged JavaScript.
        let content = readFileSync(source, "utf8");
        const typesDirective = content.match(/^\/\* @ts-self-types="[^"]+" \*\//u)?.[0] ?? "";
        if (compact && /^dist\/src\/data\/ecosystems\/(?!index\.)[^/]+\.js$/u.test(path)) {
          const clone = "structuredClone(registry)";
          if (!content.includes(clone)) throw new Error(`Missing generated registry loader in ${path}`);
          content = `import { decodeRegistry } from "../../../packed/compact-registry.js";\n${content.replace(clone, "structuredClone(decodeRegistry(registry))")}`;
        }
        // JSR reuses the packed build and needs its declaration references.
        const { code } = transformSync(content, {
          banner: typesDirective,
          charset: "utf8",
          legalComments: "inline",
          minify: true,
          keepNames: true,
        });
        writeFileSync(target, code, { mode: statSync(source).mode & 0o777 });
      } else {
        copyFileSync(source, target);
      }
    }

    return pack(stage, options.destination ? ["--pack-destination", resolve(options.destination)] : ["--dry-run"]);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const destination = process.argv[2] ?? ".";
  const result = packRelease({ destination, report: (message) => console.error(message) });
  console.log(result.filename);
}
