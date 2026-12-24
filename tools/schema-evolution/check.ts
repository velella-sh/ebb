import { nextRelease } from "../release/prepare.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { git, readCommittedSchemas, readReleaseBaseline, readWorkingSchemas } from "./baseline.js";
import { type Catalog, type Change, compareCatalogs } from "./diff.js";
import { extensionRemoval, readRegister } from "./register.js";

function schemaLocation(change: Change) {
  return `${JSON.stringify(change.file)}#${change.pointer}`;
}

function readVersion(text: string): string {
  const { version } = JSON.parse(text) as { version?: unknown };
  if (typeof version !== "string" || !isValidStrictSemver(version)) {
    throw new Error("Schema evolution needs a semantic package version in package.json.");
  }
  return version;
}

export function hasPriorNotice(tags: readonly string[], announcedIn: string | null, version: string): boolean {
  return announcedIn !== null && tags.includes(`v${announcedIn}`) && compareStrictSemver(announcedIn, version) < 0;
}

function main() {
  const workspace = process.cwd();
  const release = readReleaseBaseline(workspace);
  const working = readWorkingSchemas(workspace);
  const register = readRegister(workspace);
  const current = readVersion(readFileSync(join(workspace, "package.json"), "utf8"));
  // Release preparation bumps the manifest only after the milestone closes.
  const version = release.tag === "v" + current ? nextRelease(current) : current;
  console.log("Schema target: " + version);
  const publishedRegisters = new Map<string, ReturnType<typeof readRegister>>();
  console.log(`Schema baseline: ${release.tag} (${release.commit})`);

  function review(change: Change): string | undefined {
    if (change.class === "unknown") return "Review the constraint and classify the change with a compatibility test.";
    if (change.class !== "breaking") return;
    if (
      register.waivers?.some((w) => w.file === change.file && w.pointer === change.pointer && w.version === version)
    ) {
      return;
    }
    const entry = register.entries.find((item) => item.schema === change.file && item.pointer === change.pointer);
    if (!entry) {
      return `Announce a deprecation for ${schemaLocation(change)} with its replacement and earliest removal version.`;
    }
    if (entry.pointer === "" && working.has(change.file)) {
      return "A whole-file retirement only covers removal of the schema.";
    }
    const tag = `v${entry.announcedIn}`;
    if (!hasPriorNotice(release.tags, entry.announcedIn, version)) {
      return `The deprecation must be in an earlier stable release (${tag}).`;
    }
    const commit = git(workspace, "rev-parse", `${tag}^{commit}`).trim();
    if (readVersion(git(workspace, "show", `${commit}:package.json`)) !== entry.announcedIn) {
      return `Package version at ${tag} does not match the announcement version.`;
    }
    const published = publishedRegisters.get(tag) ?? readRegister(workspace, commit);
    publishedRegisters.set(tag, published);
    if (!published.entries.some((item) => isDeepStrictEqual(item, entry))) {
      return `The matching deprecation entry was not published unchanged in ${tag}.`;
    }
    if (compareStrictSemver(version, entry.removeIn) < 0) return `Earliest announced removal is ${entry.removeIn}.`;
  }

  // The same rule shape is embedded in the registry.
  // Only exact, appended field prohibitions map to the canonical rule notice.
  function compare(before: Catalog, after: Catalog) {
    const changes: Change[] = [];
    const projected = new Map(after);
    for (const file of ["schemas/rule.v2.schema.json", "schemas/registry.v2.schema.json"]) {
      const previous = before.get(file);
      const current = structuredClone(after.get(file));
      if (!previous || !current || typeof previous === "boolean" || typeof current === "boolean") continue;
      function rule(schema: Record<string, unknown>) {
        return file === "schemas/registry.v2.schema.json"
          ? (schema.$defs as Record<string, Record<string, unknown>> | undefined)?.rule
          : schema;
      }
      const old = rule(previous);
      const next = rule(current);
      if (!old || !next || !Array.isArray(next.allOf)) continue;
      const prefix = old.allOf ?? [];
      if (!Array.isArray(prefix) || !isDeepStrictEqual(prefix, next.allOf.slice(0, prefix.length))) continue;
      const added = next.allOf.slice(prefix.length);
      const notices = added.map((clause) =>
        register.entries.find(
          (entry) =>
            entry.schema === "schemas/rule.v2.schema.json" &&
            isDeepStrictEqual(extensionRemoval(entry.pointer), clause),
        ),
      );
      if (!added.length || notices.some((entry) => !entry)) continue;
      for (const entry of notices)
        if (entry)
          changes.push({
            file: entry.schema,
            pointer: entry.pointer,
            class: "breaking",
            message: "Retired field in " + file,
          });
      if (old.allOf === undefined) delete next.allOf;
      else next.allOf = old.allOf;
      projected.set(file, current);
    }
    return [...changes, ...compareCatalogs(before, projected)];
  }

  let blocking = 0;
  function compareFrozen(commit: string, catalog: Catalog, isPrBase: boolean) {
    const previous = readRegister(workspace, commit);
    for (const scope of previous.frozen) {
      if (!register.frozen.includes(scope)) {
        console.log(`[frozen] ${scope}: Frozen scope removed from the register.`);
        ++blocking;
      }
    }
    const scopes = isPrBase ? [...new Set([...previous.frozen, ...register.frozen])] : previous.frozen;
    for (const file of new Set([...catalog.keys(), ...working.keys()])) {
      const includes = (scope: string) => (scope.endsWith("/") ? file.startsWith(scope) : file === scope);
      if (!scopes.some(includes)) continue;
      if (!catalog.has(file) && !previous.frozen.some(includes)) continue;
      const before = catalog.has(file) ? git(workspace, "show", `${commit}:${file}`) : undefined;
      const after = working.has(file) ? readFileSync(join(workspace, file), "utf8") : undefined;
      if (before !== after) {
        console.log(`[frozen] ${JSON.stringify(file)}#: Frozen schema bytes changed.`);
        ++blocking;
      }
    }
  }

  const prBase = process.env.EBB_SCHEMA_PR_BASE;
  let original: Change[] = [];
  let local: Change[] = [];
  compareFrozen(release.commit, release.schemas, prBase === undefined);
  if (prBase !== undefined) {
    if (!/^[a-f0-9]{40}$/u.test(prBase)) throw new Error("Expected a full PR base commit SHA.");
    git(workspace, "merge-base", "--is-ancestor", prBase, "HEAD");
    const base = readCommittedSchemas(workspace, prBase);
    console.log(`PR base: ${prBase}`);
    original = compare(release.schemas, base);
    local = compare(base, working);
    compareFrozen(prBase, base, true);
  }

  const releaseChanges = compare(release.schemas, working);
  const changes = [
    ...releaseChanges,
    ...local.filter((change) => !releaseChanges.some((other) => isDeepStrictEqual(change, other))),
  ];
  for (const change of changes) {
    const reason = review(change);
    const inherited =
      reason &&
      original.some((other) => isDeepStrictEqual(change, other)) &&
      !local.some(
        (other) => other.class === change.class && other.file === change.file && other.pointer === change.pointer,
      );
    console.log(
      `[${change.class}] ${schemaLocation(change)}: ${change.message}${inherited ? " (already on the PR base)" : ""}`,
    );
    if (reason && !inherited) {
      console.log(`  ${reason}`);
      ++blocking;
    }
  }
  console.log(`${changes.length} change(s), ${blocking} blocking findings.`);
  return blocking ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 2) throw new Error("Run npm run schema:evolution without arguments.");
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
