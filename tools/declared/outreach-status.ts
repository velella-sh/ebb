import { metric, metricItems } from "../metrics/header.ts";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

type State = "open" | "closed" | "merged";

interface Request {
  project: string;
  url: string;
  date: string;
  state: State;
}

const requestPath =
  /^https:\/\/github\.com\/([a-zA-Z\d][a-zA-Z\d-]*\/(?!\.{1,2}\/)[\w.-]+)\/(issues|pull)\/([1-9]\d*)$/u;

export function refreshOutreach(raw: unknown, read: (endpoint: string) => unknown): Request[] {
  if (!Array.isArray(raw)) throw new Error("The outreach ledger must contain an array.");
  const projects = new Set<string>();
  const entries = raw.map((entry) => {
    const { project, url, date, state } = (entry ?? {}) as Partial<Request>;
    const match = typeof url === "string" ? requestPath.exec(url) : null;
    if (
      typeof project !== "string" ||
      !match ||
      typeof url !== "string" ||
      project.toLowerCase() !== match[1]!.toLowerCase() ||
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(date) ||
      !["open", "closed", "merged"].includes(state ?? "") ||
      (state === "merged" && match[2] !== "pull")
    ) {
      throw new Error("Invalid declaration outreach ledger entry.");
    }
    const key = project.toLowerCase();
    if (projects.has(key)) throw new Error(`The outreach ledger lists ${project} more than once.`);
    projects.add(key);
    return { project, url, date, state: state as State, match };
  });
  return entries.map(({ project, url, date, state, match }) => {
    if (state === "merged") return { project, url, date, state };
    const pull = match[2] === "pull";
    const reply = read(`repos/${match[1]}/${pull ? "pulls" : "issues"}/${match[3]}`) as {
      state?: unknown;
      merged?: unknown;
    } | null;
    if (
      !reply ||
      (reply.state !== "open" && reply.state !== "closed") ||
      (pull && typeof reply.merged !== "boolean") ||
      (reply.merged === true && (!pull || reply.state !== "closed"))
    ) {
      throw new Error(`Unexpected GitHub state for ${url}.`);
    }
    return { project, url, date, state: reply.merged === true ? "merged" : reply.state };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ledger = "metrics/declared/outreach.json";
  const updated = refreshOutreach(metricItems(await readFile(ledger, "utf8")), (endpoint) =>
    JSON.parse(execFileSync("gh", ["api", "--method", "GET", endpoint], { encoding: "utf8", timeout: 20_000 })),
  );
  await writeFile(ledger, `${JSON.stringify(metric(updated), null, 2)}\n`);
}
