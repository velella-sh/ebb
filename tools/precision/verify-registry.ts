import type { RegistryV2Rule as Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
export type Verdict = "agree" | "disagree" | "unverified";
export type Read = (url: string) => Promise<string>;
type Flag = { version: string; successor?: string | undefined; flag: boolean; ended?: boolean };
type NugetEntry = {
  version: string;
  listed?: boolean;
  deprecation?: { message?: string; alternatePackage?: { id: string } };
};
type PypiInfo = { summary?: string; description?: string; classifiers?: string[] };

// NuGet has no successor field for "upgrade this package", so the publisher's message has to say it.
function upgrade(rule: Rule, name: string, entries: NugetEntry[]): Verdict {
  const target = rule.replacements?.find((r) => r.kind === "upgrade" && r.name === rule.replacement)?.vers;
  const selected = entries.filter((e) => versContains(rule.vers, e.version.split("+")[0]!));
  if (!target || !selected.length) return "unverified";
  if (rule.event !== "deprecated" || selected.some((e) => !e.deprecation)) return "disagree";
  const advice = new RegExp("\\b(?:upgrade|update|latest|most recent)\\b|" + name.replaceAll(".", "\\.") + " \\d", "i");
  if (!selected.every((e) => advice.test(e.deprecation!.message ?? ""))) return "unverified";
  const available = entries.some(
    (e) => e.listed !== false && !e.deprecation && versContains(target, e.version.split("+")[0]!),
  );
  return available ? "agree" : "disagree";
}

/** Whether a publisher's message directs the reader to the claimed replacement, by name or by the code it spells. */
function names(message: string, claim: string): boolean {
  // "require('node:util').x" and "Array#sort" are other spellings of "node:util.x" and "Array.prototype.sort".
  const text = message.replace(/require\(['"]([\w:/-]+)['"]\)/g, "$1").replace(/(\w)#(\w)/g, "$1.prototype.$2");
  if (/^(?:@[\w.-]+\/)?[\w.-]+$/.test(claim) && !claim.includes("(")) {
    const name = claim.replaceAll(".", "\\.");
    const cue = "(?:\\buse|\\btry|\\bupgrade to|\\bavailable at|\\bmoved to|\\bfrom|\\bnpm i(?:nstall)?)";
    if (new RegExp(cue + "\\s+[`'\"\\[]?" + name + "(?![\\w/-]|\\.\\w)", "i").test(text)) return true;
  }
  if (!/\b(?:use|instead|guarantees)\b/i.test(text)) return false;
  const code = claim.match(/\?\.|[A-Za-z]\w*(?:\.\w+)+(?:\(\))?|\w+\(\)/g);
  return code ? code.every((part) => text.includes(part)) : text.includes(claim);
}

/** A message that only links to a README's "Deprecated" section says what that section says. */
async function pointedAt(message: string, read: Read): Promise<string> {
  const repo = message.match(/^(?:See )?https:\/\/github\.com\/([\w.-]+\/[\w.-]+)#deprecated$/)?.[1];
  if (!repo) return message;
  const readme = await read("https://raw.githubusercontent.com/" + repo + "/HEAD/readme.md");
  return (
    readme.match(/(?:^|\n)(?:#+ )?Deprecated\n(?:=+\n)?([\s\S]*?)(?=\n[^\n]+\n(?:===|---)|\n#+ |$)/)?.[1] ?? message
  );
}

function versions(rule: Rule, rows: Flag[]): Verdict {
  if (!rows.length) return "unverified";
  const selected = rows.filter((row) => versContains(rule.vers, row.version));
  if (!selected.length) return "disagree";
  // A deprecation message that ends support also confirms an end-of-life claim.
  const event = rule.event === "deprecated" || (rule.event === "end-of-life" && selected.every((row) => row.ended));
  return event &&
    selected.every((row) => row.flag) &&
    (!rule.replacement || selected.every((row) => row.successor === rule.replacement))
    ? "agree"
    : "disagree";
}

function removed(rule: Rule, rows: { version: string; gone: boolean }[]): Verdict {
  const selected = rows.filter((row) => versContains(rule.vers, row.version));
  if (!selected.length || rule.replacement) return "unverified";
  return rule.event === "removed" && selected.every((row) => row.gone) ? "agree" : "disagree";
}

function modulePaths(line: string) {
  // Links are not modules, apart from the Go package index that wraps one.
  const text = line.replace(/https:\/\/pkg\.go\.dev\//g, "").replace(/https?:\/\/\S+/g, "");
  const paths = [...text.matchAll(/[\w.-]+\.\w+\/[\w./-]+/g)].map(([path]) => path.replace(/\.$/, "").toLowerCase());
  return { text: text.toLowerCase(), paths };
}

async function goSuccessor(rule: Rule, name: string, line: string, read: Read): Promise<Verdict> {
  const stated = modulePaths(line);
  // A notice often names its own module before the successor.
  const paths = stated.paths.filter((path) => path !== name.toLowerCase());
  const claimed = rule.replacement?.toLowerCase();
  if (!claimed) return paths.length ? "disagree" : "agree";
  const [first] = paths;
  if (first === claimed || paths.join(" or ") === claimed) return "agree";
  if (!first) {
    // "Use aws-sdk-go-v2" or "feature/s3/transfermanager" shortens the path it means.
    const short = stated.text.split(/\s+/).some((word) => {
      const tail = word.replace(/[.,]$/, "");
      return /[-/]/.test(tail) && claimed.endsWith("/" + tail);
    });
    return short ? "agree" : "unverified";
  }
  // A package inside the claimed module, but not its next major version.
  if (first.startsWith(claimed + "/") && !/^v\d+(\/|$)/.test(first.slice(claimed.length + 1))) return "agree";
  // The named module may itself have moved on: its own notice has to say where.
  const original = line.match(new RegExp(first.replaceAll(".", "\\."), "i"))![0];
  const moved = "https://goproxy.io/" + original.replace(/[A-Z]/g, (c) => "!" + c.toLowerCase());
  const { Version } = JSON.parse(await read(moved + "/@latest")) as { Version: string };
  const mod = await read(moved + "/@v/" + Version + ".mod");
  const next = mod.match(/^\/\/ Deprecated:(.*)$/m)?.[1];
  const renamed = mod.match(/^module\s+(\S+)/m)?.[1]?.toLowerCase();
  return renamed === claimed || (next && modulePaths(next).paths.includes(claimed)) ? "agree" : "disagree";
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
  // A registry flag says nothing about a hand-written claim that rests on a vendor's document.
  if (rule.provenance.importer === "contrib" && /^https:\/\/raw\.githubusercontent\.com\/.+\.md$/.test(source)) return;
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
    case "npm-deprecated-versions":
    case "npm-version-depth": {
      const data = JSON.parse(await read("https://registry.yarnpkg.com/" + name.replaceAll("/", "%2f")));
      if (data.name !== name) return "unverified";
      const rows = Object.entries<{ deprecated?: string }>(data.versions).map(([version, { deprecated }]) => {
        const message = deprecated?.trim() ?? "";
        // A types stub names the package that ships its own types.
        const successor = (message.match(/stub types definition\. (\S+) provides its own type definitions/i) ??
          message.match(
            /\b(?:use|moved to|renamed to|replaced by)\s+[`'"]?((?:@[\w.-]+\/)?[\w-]+(?:\.[\w-]+)*)/i,
          ))?.[1];
        return {
          version,
          message,
          flag: !!message,
          ended: /no longer (?:supported|maintained)/i.test(message),
          successor:
            owner !== "npm-deprecated" ||
            !successor ||
            /^(the|a|an|this|instead|version|it|your|import|require)$/i.test(successor)
              ? undefined
              : // "use X or similar" names X; a rule may quote the whole phrase.
                rule.replacement === successor + " or similar"
                ? rule.replacement
                : successor,
        };
      });
      if (rule.replacement && rows.every((r) => !r.successor)) {
        const selected = rows.filter((r) => versContains(rule.vers, r.version));
        const messages = await Promise.all(selected.map((r) => pointedAt(r.message, read)));
        const stated = messages.length && messages.every((m) => names(m, rule.replacement!));
        return stated && rule.event === "deprecated" ? "agree" : "unverified";
      }
      return versions(rule, rows);
    }
    case "php-2": {
      const data = JSON.parse(await read("https://packagist.org/packages/" + name + ".json")).package;
      if (data.name !== name) return "unverified";
      if (!data.abandoned) return "disagree";
      // A rule may quote the field as it stands, such as two alternatives or a link.
      if (rule.replacement === data.abandoned) return compare("vers:composer/*", rule.replacement);
      // Otherwise it is free text, and only a package name in it states a successor.
      const named = String(data.abandoned).match(/[a-z0-9_.-]+\/[a-z0-9_.-]+/i)?.[0];
      const successor = named === name ? undefined : named;
      if (!successor && rule.replacement) return "unverified";
      return compare("vers:composer/*", successor);
    }
    case "pypi-status":
    case "pypi-inactive": {
      // The project page answers bursts with a bot challenge; the simple index page carries the same status.
      const page = await read("https://pypi.org/simple/" + name + "/");
      const status = page.match(/name="pypi:project-status" content="(\w+)"/)?.[1];
      if (status === "archived") return compare("vers:pypi/*", undefined, "end-of-life");
      if (status === "deprecated") return compare("vers:pypi/*");
      if (owner !== "pypi-inactive") return "unverified";
      const { info } = JSON.parse(await read("https://pypi.org/pypi/" + name + "/json")) as { info: PypiInfo };
      // A metapackage can deprecate only the releases from one version onwards.
      const from = info.description?.match(/Starting with v?(\d+(?:\.\d+)*), this package is deprecated/i)?.[1];
      if (from) return compare("vers:pypi/>=" + from);
      const inactive = info.classifiers?.includes("Development Status :: 7 - Inactive");
      return inactive || /^\W*deprecated\b/i.test(info.summary ?? "") ? compare("vers:pypi/*") : "unverified";
    }
    case "dotnet-2": {
      // The package page lists only the newest 20 versions; the registration index lists all of them.
      type Page = { "@id": string; items?: { catalogEntry: NugetEntry }[] };
      const hive = "https://api.nuget.org/v3/registration5-gz-semver2/" + encodeURIComponent(name.toLowerCase());
      const index = JSON.parse(await read(hive + "/index.json")) as { items: Page[] };
      const rows: Flag[] = [];
      const entries: NugetEntry[] = [];
      for (const page of index.items) {
        const items = page.items ?? (JSON.parse(await read(page["@id"])) as Required<Page>).items;
        for (const { catalogEntry: entry } of items) {
          entries.push(entry);
          const version = entry.version.split("+")[0]!;
          // An unlisted version is withdrawn, so a missing notice on it says nothing.
          if (!versContains(rule.vers, version) || (entry.listed === false && !entry.deprecation)) continue;
          // NuGet ids are case-insensitive.
          const id = entry.deprecation?.alternatePackage?.id;
          const successor = id?.toLowerCase() === rule.replacement?.toLowerCase() ? rule.replacement : id;
          rows.push({ version, flag: !!entry.deprecation, successor });
        }
      }
      const self = rule.replacement?.toLowerCase() === name.toLowerCase();
      // "Upgrade within this package" and a later notice renaming the package name the rename.
      const renamed =
        !self &&
        rows.length &&
        rows.every((row) => row.flag && row.successor?.toLowerCase() === name.toLowerCase()) &&
        entries.some((e) => e.deprecation?.alternatePackage?.id.toLowerCase() === rule.replacement?.toLowerCase());
      if (renamed && rule.event === "deprecated") return "agree";
      // Some versions name the package itself and others nothing: the publisher's advice has to decide.
      if (self && rows.some((row) => !row.successor)) return upgrade(rule, name, entries);
      // A replacement the registry states but NuGet does not list cannot be checked here.
      if (rule.replacement && rows.every((row) => !row.successor)) return "unverified";
      return versions(rule, rows);
    }
    case "go-2": {
      if (!source.startsWith("https://proxy.golang.org/")) return "unverified";
      const mod = (await read(source.replace("proxy.golang.org", "goproxy.io"))).replace(/\/\/.*$/gm, (s) =>
        s.startsWith("// Deprecated:") ? s : "",
      );
      // Package URLs lowercase Go module paths; go.mod keeps their case.
      if (!mod.toLowerCase().includes("module " + name.toLowerCase())) return "unverified";
      if (rule.vers === "vers:golang/*") {
        const line = mod.match(/^\/\/ Deprecated:(.*)$/m)?.[1];
        if (!line) return "disagree";
        const verdict = await goSuccessor(rule, name, line, read);
        return rule.event === "deprecated" ? verdict : "disagree";
      }
      const retracted = [...mod.matchAll(/^retract\s+(?:\(([^)]*)\)|([^\n]+))/gm)]
        .flatMap((m) => (m[1] ?? m[2]!).trim().split(/\n/))
        .map((line) => line.match(/v[\w.+-]+/g))
        .filter((bounds) => bounds !== null)
        .map(([low, high]) => ({ low: low!, high: high ?? low! }));
      if (!retracted.length) return "disagree";
      // Compare membership on every published version and on every boundary of either side.
      const list = await read("https://goproxy.io/" + source.slice(25).split("/@v/")[0] + "/@v/list");
      const listed = list.split("\n").filter((line) => /^v\d/.test(line));
      const bounds = retracted.flatMap(({ low, high }) => [low, high]);
      const claimed = decodeURIComponent(rule.vers).match(/v\d[\w.+-]*/g) ?? [];
      const agrees = [...listed, ...bounds, ...claimed].every(
        (version) =>
          versContains(rule.vers, version) ===
          retracted.some(({ low, high }) =>
            versContains("vers:golang/" + (low === high ? low : `>=${low}|<=${high}`), version),
          ),
      );
      return agrees && rule.event === "deprecated" && !rule.replacement ? "agree" : "disagree";
    }
    case "rust-2": {
      if (source.startsWith("https://index.crates.io/")) {
        const rows = (await read(source))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as { name: string; vers: string; yanked: boolean })
          .filter((row) => row.name === name);
        return removed(
          rule,
          rows.map((row) => ({ version: row.vers, gone: row.yanked })),
        );
      }
      const id = source.match(/RUSTSEC-\d+-\d+/)?.[0];
      if (!id) return "unverified";
      const page = await read("https://rustsec.org/advisories/" + id + ".html");
      if (!page.includes(name) || !page.match(/unmaintained/i)) return "unverified";
      if (rule.replacement && !page.includes(rule.replacement)) return "disagree";
      return compare("vers:cargo/*", rule.replacement);
    }
    case "pypi-yanked": {
      const { releases } = JSON.parse(await read("https://pypi.org/pypi/" + name + "/json")) as {
        releases: Record<string, { yanked: boolean }[]>;
      };
      return removed(
        rule,
        Object.entries(releases)
          .filter(([, files]) => files.length)
          .map(([version, files]) => ({ version, gone: files.every((file) => file.yanked) })),
      );
    }
    case "hackage-deprecations": {
      // Version-level preferences live in another document; only whole-package claims are read here.
      if (rule.vers !== "vers:intdot/*") return "unverified";
      const list = JSON.parse(await read("https://hackage.haskell.org/packages/deprecated.json")) as {
        "deprecated-package": string;
        "in-favour-of": string[];
      }[];
      const entry = list.find((item) => item["deprecated-package"] === name);
      if (!entry) return "disagree";
      const successors = entry["in-favour-of"].map((other) => "pkg:hackage/" + other);
      // Several listed successors name no single one, so a rule that picks none is still right.
      const only = successors.length === 1 ? successors[0] : undefined;
      return compare("vers:intdot/*", successors.find((other) => other === rule.replacement) ?? only);
    }
    case "dotnet-1": {
      if (!source.endsWith("/releases-index.json")) return "unverified";
      const channel = rule.vers.match(/>=(\d+\.\d+)\.0\|/)?.[1];
      const rows = (JSON.parse(await read(source)) as { "releases-index": Record<string, string>[] })["releases-index"];
      const row = rows.find((item) => item["channel-version"] === channel);
      if (!row?.["eol-date"] || rule.event !== "end-of-support") return "unverified";
      // The advised line must still be a supported long-term one.
      const advised = rule.replacement?.match(/^\.NET (\d+) \(LTS\)/)?.[1];
      const next = rows.find((item) => item["channel-version"] === advised + ".0");
      if (rule.replacement && (next?.["release-type"] !== "lts" || next["support-phase"] !== "active"))
        return "unverified";
      return row["eol-date"] === rule.deadline ? "agree" : "disagree";
    }
    case "dart-1": {
      const data = JSON.parse(await read("https://pub.dev/api/packages/" + name));
      if (data.name !== name) return "unverified";
      return data.isDiscontinued === true ? compare("vers:semver/*", data.replacedBy) : "disagree";
    }
    case "osv": {
      // The claim is that no affected range of any cited advisory names a fix.
      const ids = rule.sources.map((s) => s.url.match(/^https:\/\/osv\.dev\/vulnerability\/([\w-]+)$/)?.[1]);
      if (ids.some((id) => !id)) return "unverified";
      for (const id of ids) {
        const advisory = JSON.parse(await read("https://api.osv.dev/v1/vulns/" + id)) as {
          withdrawn?: string;
          affected?: { package?: { name?: string }; ranges?: { events?: { fixed?: string }[] }[] }[];
        };
        const events = (advisory.affected ?? [])
          .filter((entry) => entry.package?.name === name)
          .flatMap((entry) => entry.ranges ?? [])
          .flatMap((range) => range.events ?? []);
        if (!events.length) return "unverified";
        if (advisory.withdrawn || events.some((event) => event.fixed)) return "disagree";
      }
      return compare(`vers:${type}/*`);
    }
    case "rust-1": {
      // Only the newest stable release is supported, so a line ends the day the next one ships.
      const next = rule.vers.match(/<(1\.\d+)\.0$/)?.[1];
      if (!next || rule.event !== "end-of-support") return "unverified";
      const policy = (await read("https://www.rust-lang.org/policies/security")).replace(/\s+/g, " ");
      if (!policy.includes("only provides support and security updates for the most recent stable release"))
        return "unverified";
      const notes = await read("https://raw.githubusercontent.com/rust-lang/rust/master/RELEASES.md");
      const shipped = notes.match(
        new RegExp(`^Version ${next.replace(".", "\\.")}\\.0 \\((\\d{4}-\\d\\d-\\d\\d)\\)`, "m"),
      )?.[1];
      return !shipped ? "unverified" : shipped === rule.deadline ? "agree" : "disagree";
    }
    case "maven-relocations":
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
