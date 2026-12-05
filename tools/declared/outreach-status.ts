import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type State = "open" | "closed" | "merged";

export interface OutreachRequest {
  project: string;
  link: string;
  date: string;
  state: State;
  declarationPullRequest?: string;
}

interface RemoteState {
  state: "open" | "closed";
  merged?: boolean;
  base?: { repo?: { full_name?: string } };
}

function requestPath(project: string, link: string) {
  const match =
    /^https:\/\/github\.com\/([a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9_.-]*)\/(issues|pull)\/([1-9]\d*)$/iu.exec(link);
  if (!match || match[1]!.toLowerCase() !== project.toLowerCase()) {
    throw new Error(`Invalid outreach link for ${project}.`);
  }
  return `repos/${match[1]!}/${match[2] === "issues" ? "issues" : "pulls"}/${match[3]!}`;
}

export async function refreshRequests(
  requests: readonly OutreachRequest[],
  read: (path: string) => Promise<RemoteState>,
) {
  const seen = new Set<string>();
  const updated: OutreachRequest[] = [];
  for (const request of requests) {
    const key = request.project.toLowerCase();
    if (seen.has(key)) throw new Error(`Repeated outreach to ${request.project}.`);
    seen.add(key);
    const path = requestPath(request.project, request.link);
    const linked = request.declarationPullRequest;
    const linkedPath = linked === undefined ? undefined : requestPath(request.project, linked);
    if (linkedPath && !linkedPath.includes("/pulls/"))
      throw new Error(`Expected a declaration PR for ${request.project}.`);
    const status = await read(path);
    const declaration = linkedPath ? await read(linkedPath) : path.includes("/pulls/") ? status : undefined;
    if (status.state !== "open" && status.state !== "closed")
      throw new Error(`Unknown request state for ${request.project}.`);
    if (declaration?.merged) {
      if (declaration.base?.repo?.full_name?.toLowerCase() !== key) {
        throw new Error(`Declaration PR targets an unexpected repository for ${request.project}.`);
      }
      updated.push({ ...request, state: "merged" });
    } else {
      updated.push({ ...request, state: status.state });
    }
  }
  return updated;
}

async function main(path: string) {
  const { requests } = JSON.parse(await readFile(path, "utf8")) as { requests: OutreachRequest[] };
  const updated = await refreshRequests(
    requests,
    async (endpoint) => JSON.parse(execFileSync("gh", ["api", endpoint], { encoding: "utf8" })) as RemoteState,
  );
  await writeFile(path, `${JSON.stringify({ requests: updated }, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2] ?? "metrics/declare-outreach.json").catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
