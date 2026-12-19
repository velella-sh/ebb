import { metric } from "../metrics/header.ts";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { formLabels, pathLabels, protectedItem } from "./label.ts";
import { duplicate, keys } from "./duplicates.ts";
import { marker, reply } from "./reply.ts";
import { stale, warning, waiting, day } from "./stale.ts";
import { eligible, updateBranch, type Pull } from "./update-branch.ts";
import { counts, weekly, type Counts } from "./report.ts";

const repo = "velella-sh/ebb";
const totals = counts();
interface Item {
  id: number;
  number: number;
  body: string | null;
  user: { login: string; type: string };
  author_association: string;
  labels: { name: string }[];
  state: string;
  pull_request?: unknown;
  updated_at: string;
  milestone: { state: string } | null;
}
interface Comment {
  id: number;
  user: { login: string };
  body: string;
  created_at: string;
}
async function api<T>(path: string, method = "GET", body?: unknown, token = process.env.GH_TOKEN): Promise<T> {
  const res = await fetch("https://api.github.com/" + (path === "graphql" ? path : "repos/" + repo + "/" + path), {
    method,
    headers: { Authorization: "Bearer " + token, "User-Agent": "ebb-autopilot", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw Error(`${method} ${path} failed (${res.status})`);
  return JSON.parse((await res.text()) || "null");
}
async function list<T>(path: string) {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const items = await api<T[]>(path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page);
    all.push(...items);
    if (items.length < 100) return all;
  }
}
function comments(path: string) {
  return list<Comment>(path + "/comments");
}
function own(c: Comment) {
  return c.user.login === "github-actions[bot]";
}
function maintainer(i: Item) {
  return ["MEMBER", "OWNER", "COLLABORATOR"].includes(i.author_association);
}
// Only link a successful outside action once per release checklist.
async function recordEvidence(kind: "reply" | "duplicate", item: Item, commentId: number) {
  if (maintainer(item) || item.pull_request || item.user.type !== "User") return;
  const tag = "<!-- ebb-autopilot:2338-" + kind + " -->";
  for (const n of [2338, 2370]) {
    const path = "issues/" + n;
    const check = await api<Item>(path);
    if (check.state !== "open" || !check.body?.includes("ebb-roadmap:0.2.6:")) continue;
    if ((await comments(path)).some((c) => own(c) && c.body.startsWith(tag))) continue;
    const label = kind === "reply" ? "Labeled issue and first reply" : "Closed duplicate";
    await api(path + "/comments", "POST", {
      body:
        tag +
        "\n#2338 · " +
        label +
        " on https://github.com/" +
        repo +
        "/issues/" +
        item.number +
        "#issuecomment-" +
        commentId,
    });
  }
}
async function triage(n: number) {
  const path = "issues/" + n;
  const i = await api<Item>(path);
  if (i.state !== "open") return;
  const labels = i.labels.map((l) => l.name);
  const body = i.body ?? "";
  const files = i.pull_request ? await list<{ filename: string }>(`pulls/${n}/files`) : undefined;
  const paths = files?.map((f) => f.filename);
  const missing = (paths ? pathLabels(paths) : formLabels(body, labels)).filter((l) => !labels.includes(l));
  if (missing.length) {
    await api(path + "/labels", "POST", { labels: missing });
    totals.labels += missing.length;
    labels.push(...missing);
  }
  if (i.user.type !== "User" || (paths && maintainer(i))) return;
  const history = await comments(path);
  if (!paths && !maintainer(i) && !protectedItem(labels) && keys(body).length) {
    const older = duplicate(n, body, await list<Item>("issues?state=open"));
    if (older) {
      const fresh = await api<Item>(path);
      if (fresh.state !== "open" || protectedItem(fresh.labels.map((l) => l.name)) || fresh.body !== body) return;
      const original = await api<Item>("issues/" + older);
      if (original.state !== "open" || !duplicate(n, body, [original])) return;
      const message = "Duplicate of #" + older + ". Please follow that issue for updates.";
      let link = history.find((c) => own(c) && c.body === message);
      if (!link) {
        link = await api<Comment>(path + "/comments", "POST", { body: message });
        totals.replies++;
      }
      await api(path, "PATCH", { state: "closed", state_reason: "duplicate", duplicate_issue_id: original.id });
      totals.duplicates++;
      await recordEvidence("duplicate", i, link.id);
      return;
    }
  }
  if (!history.some((c) => own(c) && c.body.startsWith(marker))) {
    const comment = await api<Comment>(path + "/comments", "POST", { body: marker + "\n" + reply(labels, paths) });
    totals.replies++;
    if (missing.length) await recordEvidence("reply", i, comment.id);
  }
}

async function checkWaiting(n: number) {
  const path = "issues/" + n;
  const item = await api<Item>(path);
  const labels = item.labels.map((l) => l.name);
  if (item.state !== "open" || maintainer(item) || !labels.includes(waiting)) return;
  const events = await list<{ event: string; label?: { name: string }; created_at: string }>(path + "/events");
  const since = events.reverse().find((e) => e.event === "labeled" && e.label?.name === waiting)?.created_at;
  if (!since) return;
  const history = await comments(path);
  if (history.some((c) => c.user.login === item.user.login && c.created_at >= since)) {
    await api(path + "/labels/" + waiting, "DELETE");
    return;
  }
  const notice = history.reverse().find((c) => own(c) && c.body.startsWith(warning) && c.created_at >= since);
  const action = stale(
    labels,
    item.milestone?.state === "open",
    Date.parse(item.updated_at),
    notice ? Date.parse(notice.created_at) : undefined,
    Date.now(),
  );
  if (action === "warn") {
    await api(path + "/comments", "POST", {
      body: warning + "\nWe’re waiting for information from the author. Please reply within 7 days to keep this open.",
    });
    totals.warnings++;
  } else if (action === "close") {
    const fresh = await api<Item>(path);
    if (
      fresh.updated_at !== item.updated_at ||
      fresh.milestone?.state === "open" ||
      protectedItem(fresh.labels.map((l) => l.name))
    )
      return;
    if (item.pull_request) await api("pulls/" + n, "PATCH", { state: "closed" });
    else await api(path, "PATCH", { state: "closed", state_reason: "not_planned" });
    totals.staleClosed++;
  }
}

async function refresh(n: number) {
  const path = "pulls/" + n;
  const pr = await api<Pull>(path);
  if (!eligible(pr)) return;
  const comparison = await api<{ behind_by: number }>("compare/main..." + pr.head.sha);
  if (!comparison.behind_by) return;
  const result = await api<{
    data: { repository: { object: { statusCheckRollup: { state: string } | null } } };
    errors?: unknown;
  }>("graphql", "POST", {
    query:
      'query($sha: GitObjectID!) { repository(owner:"velella-sh",name:"ebb") { object(oid:$sha) { ... on Commit { statusCheckRollup { state } } } } }',
    variables: { sha: pr.head.sha },
  });
  if (result.errors) throw Error("Check rollup unavailable");
  const state = result.data.repository.object.statusCheckRollup?.state ?? "";
  if (
    await updateBranch(pr, comparison.behind_by, state, async (sha) => {
      // Use the existing automation credential so the new commit triggers CI.
      await api(path + "/update-branch", "PUT", { expected_head_sha: sha }, process.env.UPDATE_TOKEN);
    })
  )
    totals.branchesUpdated++;
}

async function report() {
  const end = new Date();
  end.setUTCHours(0, 0, 0, 0);
  end.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const week = new Date(+end - 7 * day).toISOString().slice(0, 10);
  const until = new Date(+end - day).toISOString().slice(0, 10);
  const runs: Counts[] = [];
  for (let page = 1; ; page++) {
    const { workflow_runs: batch } = await api<{
      workflow_runs: { id: number; run_attempt: number; conclusion: string }[];
    }>(`actions/workflows/autopilot.yml/runs?created=${week}..${until}&per_page=100&page=${page}`);
    for (const run of batch) {
      if (run.conclusion === "skipped") continue;
      for (let a = 1; a <= run.run_attempt; a++) {
        const dir = `run-${run.id}-${a}`;
        execFileSync("gh", ["run", "download", String(run.id), "--repo", repo, "--name", "counts-" + a, "--dir", dir]);
        runs.push(JSON.parse(readFileSync(dir + "/counts.json", "utf8")));
      }
    }
    if (batch.length < 100) break;
    if (page === 10) throw Error("Weekly run query reached GitHub limit");
  }
  const json = JSON.stringify(metric(weekly(week, runs)), null, 2);
  writeFileSync("weekly.json", json + "\n");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY!, json + "\n");
}

async function sweep(numbers: number[], action: (n: number) => Promise<void>) {
  for (const n of numbers) {
    try {
      await action(n);
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  }
}
try {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
  if (event.issue || event.pull_request) await triage(event.issue?.number ?? event.pull_request.number);
  else {
    if (process.env.GITHUB_EVENT_NAME !== "push") {
      const items = await list<Item>("issues?state=open&labels=" + waiting);
      await sweep(
        items.map((i) => i.number),
        checkWaiting,
      );
    }
    const pulls = await list<Pull & { number: number }>("pulls?state=open&base=main");
    await sweep(
      pulls.filter((p) => p.auto_merge).map((p) => p.number),
      refresh,
    );
    if (event.schedule === "17 4 * * 1") await report();
  }
} finally {
  writeFileSync("counts.json", JSON.stringify(totals));
}
