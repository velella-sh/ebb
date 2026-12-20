import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
export type Verdict = "agree" | "disagree" | "unverified";
export type Read = (url: string) => Promise<string>;
type Flag = { version: string; successor?: string | undefined; flag: boolean };

function versions(rule: Rule, rows: Flag[]): Verdict {
  if (!rows.length) return "unverified";
  const selected = rows.filter((row) => versContains(rule.vers, row.version));
  if (!selected.length) return "disagree";
  return rule.event === "deprecated" &&
    selected.every((row) => row.flag) &&
    (!rule.replacement || selected.every((row) => row.successor === rule.replacement))
    ? "agree"
    : "disagree";
}

export async function verifyRegistry(rule: Rule, read: Read): Promise<Verdict | undefined> {
  // Select an independent verifier without changing the sampling cohort.
  const type = rule.purl.slice(4).split("/")[0]!;
  const byType: Record<string, string> = {
    npm: "npm-deprecated",
    golang: "go-2",
    cargo: "rust-2",
    nuget: "dotnet-2",
    composer: "php-2",
    pypi: "pypi-status",
    maven: "java-2",
  };
  const owner = rule.provenance.importer === "contrib" ? byType[type] : rule.provenance.importer;
  const name = decodeURIComponent(rule.purl.replace(/^pkg:[^/]+\//, ""));
  const source = rule.sources[0]!.url;
  const compare = (range: string, successor?: string, event = "deprecated"): Verdict =>
    rule.event === event && rule.vers === range && rule.replacement === successor ? "agree" : "disagree";
  switch (owner) {
    case "security-md-lines": {
      // Independent transcription of the reviewed rows, separate from the importer parser.
      const sample = new Map<string, readonly [string, string, string, string]>([
        [
          "https://raw.githubusercontent.com/protobufjs/protobuf.js/798b4c942cca81a7ae0a2694f28ecd2985d386c9/SECURITY.md",
          ["protobufjs", "< 7", "❌", "vers:npm/<7.0.0"],
        ],
        [
          "https://raw.githubusercontent.com/socketio/socket.io/c239eb5d8945cee40a696a26e4aca00016f9565f/SECURITY.md",
          ["socket.io", "< 2.4.0", ":x:", "vers:npm/<2.4.0"],
        ],
      ] as const);
      const expected = sample.get(source);
      if (!expected) return "unverified";
      const [pkg, label, marker, vers] = expected;
      const section = (await read(source)).split("## Supported Versions")[1]?.split("\n## ")[0];
      if (!section) return "unverified";
      const found = section.split("\n").some(
        (line) =>
          line
            .split("|")
            .map((cell) => cell.trim())
            .join("|") ===
          "|" + label + "|" + marker + "|",
      );
      return found && rule.purl === "pkg:npm/" + pkg && !rule.deadline
        ? compare(vers, undefined, "end-of-support")
        : "disagree";
    }
    case "npm-deprecated":
    case "npm-deprecated-versions": {
      const data = JSON.parse(await read("https://registry.yarnpkg.com/" + name.replaceAll("/", "%2f")));
      if (data.name !== name) return "unverified";
      const rows = Object.entries<{ deprecated?: string }>(data.versions).map(([version, { deprecated }]) => {
        const message = deprecated?.trim() ?? "";
        const successor = message.match(
          /(?:use|moved to|renamed to|replaced by)\s+[`'"]?((?:@[\w.-]+\/)?[\w-]+(?:\.[\w-]+)*)/i,
        )?.[1];
        return {
          version,
          flag: !!message,
          successor:
            owner === "npm-deprecated" && successor && !/^(the|a|an|this|instead|version)$/i.test(successor)
              ? successor
              : undefined,
        };
      });
      if (rule.replacement && rows.every((r) => !r.successor)) return "unverified";
      return versions(rule, rows);
    }
    case "php-2": {
      const data = JSON.parse(await read("https://packagist.org/packages/" + name + ".json")).package;
      if (data.name !== name) return "unverified";
      return !data.abandoned
        ? "disagree"
        : compare("vers:composer/*", data.abandoned === true ? undefined : data.abandoned);
    }
    case "pypi-status":
    case "pypi-inactive": {
      const page = await read("https://pypi.org/project/" + name + "/");
      if (/This project (?:has been|is) archived|project has been archived by/i.test(page))
        return compare("vers:pypi/*", undefined, "end-of-life");
      if (owner === "pypi-status" && !/This project (?:has been|is) deprecated/i.test(page)) return "unverified";
      if (/This project (?:has been|is) deprecated|7 - Inactive/i.test(page)) return compare("vers:pypi/*");
      return "unverified";
    }
    case "dotnet-2": {
      const base = "https://www.nuget.org/packages/" + encodeURIComponent(name);
      const page = await read(base);
      const rows: Flag[] = [];
      for (const [, flag, version] of page.matchAll(
        /<tr[^>]*class="[^"]*version-row[^"]*"[^>]*data-deprecated="(true|false)"[^>]*>\s*<td>\s*<a[^>]*title="([^"]+)"/gi,
      )) {
        if (!versContains(rule.vers, version!)) continue;
        rows.push({ version: version!, flag: flag === "true" });
      }
      if (!rows.length) return "unverified";
      if (rule.replacement) {
        const detail = await read(base + "/" + encodeURIComponent(rows[0]!.version));
        const successor = detail.match(/Suggested Alternatives<\/b>\s*<p><a href="\/packages\/([^/"]+)/i)?.[1];
        if (!successor) return "unverified";
        for (const row of rows) row.successor = successor;
      }
      return versions(rule, rows);
    }
    case "go-2": {
      if (!source.startsWith("https://proxy.golang.org/")) return "unverified";
      const mod = (await read(source.replace("proxy.golang.org", "goproxy.io"))).replace(/\/\/.*$/gm, (s) =>
        s.startsWith("// Deprecated:") ? s : "",
      );
      if (!mod.includes("module " + name)) return "unverified";
      if (rule.vers === "vers:golang/*") {
        const line = mod.match(/^\/\/ Deprecated:(.*)$/m)?.[1];
        if (!line) return "disagree";
        return compare("vers:golang/*", line.match(/[\w.-]+\.\w+\/[\w./-]+/)?.[0]?.replace(/\.$/, ""));
      }
      const ranges = [...mod.matchAll(/^retract\s+(?:\(([^)]*)\)|([^\n]+))/gm)]
        .flatMap((m) => (m[1] ?? m[2]!).trim().split(/\n/))
        .map((s) => s.trim());
      if (ranges.some((r) => r.startsWith("["))) return "unverified";
      return rule.event === "deprecated" &&
        !rule.replacement &&
        rule.vers
          .slice("vers:golang/".length)
          .split("|")
          .every((v) => ranges.includes(decodeURIComponent(v)))
        ? "agree"
        : "disagree";
    }
    case "rust-2": {
      const id = source.match(/RUSTSEC-\d+-\d+/)?.[0];
      if (!id) return "unverified";
      const page = await read("https://rustsec.org/advisories/" + id + ".html");
      if (!page.includes(name) || !page.match(/unmaintained/i)) return "unverified";
      if (rule.replacement && !page.includes(rule.replacement)) return "disagree";
      return compare("vers:cargo/*", rule.replacement);
    }
    case "java-2": {
      if (!source.startsWith("https://repo1.maven.org/")) return "unverified";
      const root = source.replace("repo1.maven.org", "repo.maven.apache.org").replace(/[^/]+\/[^/]+$/, "");
      const metadata = await read(root + "maven-metadata.xml");
      const list = [...metadata.matchAll(/<version>([^<]+)<\/version>/g)];
      const rows: Flag[] = [];
      const [group, artifact] = name.split("/");
      for (const [, version] of list) {
        if (!versContains(rule.vers, version!)) continue;
        const pom = await read(root + version + "/" + artifact + "-" + version + ".pom");
        const relocation = pom.match(/<relocation>([\s\S]*?)<\/relocation>/)?.[1];
        const nextGroup = relocation?.match(/<groupId>([^<]+)/)?.[1] ?? group;
        const nextId = relocation?.match(/<artifactId>([^<]+)/)?.[1] ?? artifact;
        rows.push({ version: version!, flag: !!relocation, successor: nextGroup + ":" + nextId });
      }
      return versions(rule, rows);
    }
  }
}
