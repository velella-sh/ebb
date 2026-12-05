/**
 * Additional projects both PyPI importers watch alongside the committed download ranking.
 * The Simple API reports individual project statuses and has no list of inactive projects.
 *
 * Add the project name as published. Projects that are still active produce no rule, so the importer
 * lists them in its notes and they can be removed. Keep the list sorted.
 */
export const PYPI_CANDIDATES: readonly string[] = ["PIL", "argparse", "enum", "google-cloud", "pathlib", "typing"];
