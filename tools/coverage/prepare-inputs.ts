// Retrieve GitHub inputs. The generator only reads the resulting local files.
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { capture, check, succeeds } from "../process/exec.ts";

const [inputs, flag] = process.argv.slice(2);
check(inputs, "Supply the input directory.");
mkdirSync(inputs, { recursive: true });
const { GH_TOKEN, GITHUB_REPOSITORY: repository } = process.env;

const pages = (path: string) => JSON.parse(capture("gh", ["api", "--paginate", "--slurp", path]));

function readRequests() {
  try {
    const issues = pages(`repos/${repository}/issues?state=open&labels=new-product&per_page=100`).flat();
    const requests = issues
      .filter((issue: { pull_request?: unknown }) => !issue.pull_request)
      .map(({ number, title, body }: Record<string, unknown>) => ({ number, title, body }));
    writeFileSync(join(inputs!, "requests.json"), `${JSON.stringify(requests, null, 2)}\n`);
  } catch {
    console.log("Open product requests could not be read.");
  }
}

/** Select the newest actual archive, even if a more recent workflow run was a dated preview. */
function readHistory(): boolean {
  let latest: number | undefined;
  try {
    const artifacts = pages(`repos/${repository}/actions/artifacts?name=ebb-coverage-history&per_page=100`)
      .flatMap((page: { artifacts: any[] }) => page.artifacts)
      .filter((item: any) => item.expired === false && item.workflow_run.head_branch === "main")
      .sort((a: { id: number }, b: { id: number }) => a.id - b.id);
    latest = artifacts.at(-1)?.workflow_run.id;
  } catch {
    return false;
  }
  if (!latest) return true;
  const prior = mkdtempSync(join(inputs!, "prior."));
  try {
    const args = ["run", "download", String(latest), "--repo", repository!, "--name", "ebb-coverage-history"];
    if (!succeeds("gh", [...args, "--dir", prior], { stdio: "inherit" })) return false;
    renameSync(prior, join(inputs!, "prior"));
    return true;
  } finally {
    rmSync(prior, { recursive: true, force: true });
  }
}

if (GH_TOKEN) {
  readRequests();
  if (!readHistory()) {
    if (flag === "--require-history") {
      console.error("Coverage archives could not be read. Retry before publishing weekly history.");
      process.exit(1);
    }
    console.log("Coverage archives could not be read. Use the checked-in history.");
  }
}
