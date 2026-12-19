/** Guide that explains the deprecated CI entry points and their replacements. */
export const CI_MIGRATION_GUIDE = "https://velella.sh/ebb/ci-surface-migration/";

const notices = {
  "pre-commit-hook": {
    text: "The ebb-sbom and ebb-purls pre-commit hooks are deprecated and will be removed in 0.4.0. Run ebb check-all from your own hook.",
    anchor: "pre-commit-hooks",
  },
  "xeol-json": {
    text: "The xeol scanner replacement workflow (--format xeol-json) is deprecated and will be removed in 0.4.0. Use ebb check-all --format json.",
    anchor: "xeol-replacement-workflow",
  },
} as const;

export type CiNoticeSurface = keyof typeof notices;

/** One-line stderr notice. Verdicts, exit codes and stdout stay unchanged. */
export function ciNotice(surface: CiNoticeSurface): string {
  const { text, anchor } = notices[surface];
  return `Notice: ${text} Migration guide: ${CI_MIGRATION_GUIDE}#${anchor}\n`;
}
