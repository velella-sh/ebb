export const marker = "<!-- ebb-autopilot:first -->";
export function reply(labels: string[], paths?: string[]) {
  if (labels.some((l) => /^lane:\s*maintainer$/.test(l)))
    return "A project owner will review this and decide how to proceed.";
  if (paths) {
    if (paths.length && paths.every((p) => /^registry\/[^/]+\.json$/.test(p)))
      return "Automatic review will check eligibility and evidence. See [outside fork review](https://github.com/velella-sh/ebb/blob/main/CONTRIBUTING.md#automatic-review-for-outside-forks) for the requirements.";
    return "A project owner will review the changes. Please check the CI results and address any failures.";
  }
  if (labels.includes("new-product") || labels.includes("area:data"))
    return "Automatic review checks supported lifecycle forms for evidence. Please include the authoritative source and affected versions. A maintainer handles requests outside that flow.";
  if (labels.some((l) => /^type:\s*task$/.test(l)))
    return "To claim this task, comment with your proposed approach and check for an existing assignment before starting.";
  return "A project owner will review this and decide how to proceed.";
}
