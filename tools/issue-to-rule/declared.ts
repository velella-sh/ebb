import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { DeclaredCandidate } from "../importers/declared-candidates.js";
import type { DeclaredIndexEntry } from "../importers/declared-index.js";
import { manifestComponent } from "../../src/validate/declaration.js";
import { field, FormError } from "./parse.js";
import { api, comment, kind, type Issue } from "./reply.js";

export function candidate(body: string) {
  const get = field(body);
  const ecosystem = get("Package registry", /^(npm|PyPI)$/) === "npm" ? "npm" : "pypi";
  const name = get(
    "Package name",
    ecosystem === "npm"
      ? /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
      : /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?$/,
  );
  const repository = get("Public project repository", /^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/).slice(19);
  const path = get("Declaration path", /^(?:[\w-]+\/)*(?:[\w-]+\.json|pyproject\.toml)$/);
  if (path.endsWith(".toml") && ecosystem === "npm") throw new FormError("Use a JSON declaration for npm.");
  const project: DeclaredCandidate = {
    ecosystem,
    name,
    reason: "Requested via lifecycle form",
    ...(["package.json", "pyproject.toml"].includes(path) ? {} : { declarationPath: path }),
  };
  try {
    return { project, repository, path, component: manifestComponent(ecosystem, name) };
  } catch {
    throw new FormError("Check Package name.");
  }
}
export function validation(request: ReturnType<typeof candidate>, entries: DeclaredIndexEntry[]) {
  const entry = entries.find((e) => e.component === request.component && e.validation === "valid");
  const pin = entry && /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/[a-f0-9]{40}\/(.+)$/.exec(entry.source);
  return pin && pin[1]!.toLowerCase() === request.repository.toLowerCase() && pin[2] === request.path
    ? "The declaration passed ownership, release pin and schema checks. [Validated source](" + entry!.source + ")."
    : "No valid declaration at this path in the pinned release. Check package ownership, repository, release commit and declaration format, then edit the form.";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.env.EBB_ISSUE_CANDIDATES!;
  if (process.argv[2] === "collect") {
    const issues: Issue[] = [];
    for (let page = 1; ; page++) {
      const batch: Issue[] = api("issues?state=open&labels=area%3Adata&per_page=100&page=" + page);
      for (const issue of batch)
        if (kind(issue) === "declared") {
          try {
            candidate(issue.body);
            issues.push(issue);
          } catch (error) {
            if (!(error instanceof FormError)) throw error;
          }
        }
      if (batch.length < 100) break;
    }
    writeFileSync(path, JSON.stringify(issues.map((i) => candidate(i.body).project)));
    writeFileSync(path + ".issues", JSON.stringify(issues));
  } else {
    const entries = JSON.parse(readFileSync("drafts.json", "utf8")).declarationEntries ?? [];
    for (const issue of JSON.parse(readFileSync(path + ".issues", "utf8")) as Issue[]) {
      const current: Issue = api("issues/" + issue.number);
      if (kind(current) === "declared" && current.body === issue.body) {
        const body = validation(candidate(issue.body), entries);
        const comments = api("issues/" + issue.number + "/comments?per_page=100");
        if (
          !comments.some(
            (c: { body: string; user: { login: string } }) => c.user.login === "github-actions[bot]" && c.body === body,
          )
        )
          comment(issue.number, body);
      }
    }
  }
}
