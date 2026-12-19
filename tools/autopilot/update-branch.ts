export interface Pull {
  base: { ref: string; repo: { id: number } };
  head: { sha: string; repo: { id: number } | null };
  auto_merge: unknown;
  draft: boolean;
  maintainer_can_modify: boolean;
  mergeable: boolean | null;
  state: string;
}
export function eligible(pr: Pull) {
  return (
    pr.state === "open" &&
    pr.base.ref === "main" &&
    !pr.draft &&
    !!pr.auto_merge &&
    pr.mergeable === true &&
    !!pr.head.repo &&
    (pr.head.repo.id === pr.base.repo.id || pr.maintainer_can_modify)
  );
}
export async function updateBranch(pr: Pull, behind: number, rollup: string, update: (sha: string) => Promise<void>) {
  if (eligible(pr) && behind > 0 && rollup === "SUCCESS") {
    await update(pr.head.sha);
    return true;
  }
  return false;
}
