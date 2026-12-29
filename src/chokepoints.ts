import type { TreeAtDateNode } from "./dependency-tree.js";
import { releaseLineOf, type ReleaseLineState } from "./line-states.js";

/** One occurrence of a release on a dependency path. */
export interface DependencyPathStep {
  /** Canonical versionless package URL. */
  purl: string;
  /** Registry version. */
  version: string;
}

/** A release on an old line, with the path that brings it into the tree. */
export interface OldLineDependency extends DependencyPathStep {
  /** Release line of the version. */
  line: string;
  /** The line had no release for a year; `superseded` also has a higher stable line. Neither means end of life. */
  state: "quiet" | "superseded";
  /** UTC day of the newest release in the line. */
  date: string;
  /** Registry page of that release. */
  url: string;
  /** Shortest path in the tree, from the root to this release. */
  path: DependencyPathStep[];
}

/** A package line whose releases depend directly on releases of old lines. */
export interface OldLineIntroducer {
  /** Canonical versionless package URL. */
  purl: string;
  /** Release line, such as `7`, or `0.minor` below 1.0. */
  line: string;
  /** Old releases it brings in, one entry per release, ordered by package URL and version. */
  introduces: OldLineDependency[];
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Attribute the old lines of one dependency tree to the direct parents that bring them in.
 * The root has no parent, so its own line is never listed.
 * @param root - A tree from {@link resolveTreeAtDate}.
 * @param lines - Line states observed on the day of the tree, such as from a line index.
 * @returns Introducers, those with the most old releases first.
 */
export function oldLineIntroducers(root: TreeAtDateNode, lines: readonly ReleaseLineState[]): OldLineIntroducer[] {
  const states = new Map(lines.map((row) => [`${row.purl}\t${row.line}`, row]));
  const introducers = new Map<string, { purl: string; line: string; found: Map<string, OldLineDependency> }>();
  // A repeated release has its dependencies at one occurrence only.
  const dependencies = new Map<string, TreeAtDateNode[]>();
  const release = ({ purl, version }: DependencyPathStep) => `${purl}\t${version}`;
  const index = [root];
  for (const node of index) {
    if (node.dependencies.length > (dependencies.get(release(node))?.length ?? 0))
      dependencies.set(release(node), node.dependencies);
    index.push(...node.dependencies);
  }
  // Following repeats can lead back to a release, so each one is followed at most once.
  const walked = new Set<string>();
  // Breadth first, so the first path to a release is a shortest one.
  const queue = [{ node: root, path: [{ purl: root.purl, version: root.version }] }];
  for (const { node, path } of queue) {
    if (node.repeated && walked.has(release(node))) continue;
    walked.add(release(node));
    const parentLine = releaseLineOf(node.version);
    for (const child of node.repeated ? (dependencies.get(release(node)) ?? []) : node.dependencies) {
      const childPath = [...path, { purl: child.purl, version: child.version }];
      queue.push({ node: child, path: childPath });
      const line = releaseLineOf(child.version);
      const row = states.get(`${child.purl}\t${line}`);
      if (parentLine === undefined || line === undefined || !row || row.state === "active") continue;
      const key = `${node.purl}\t${parentLine}`;
      const introducer = introducers.get(key) ?? { purl: node.purl, line: parentLine, found: new Map() };
      introducers.set(key, introducer);
      if (!introducer.found.has(release(child)))
        introducer.found.set(release(child), {
          purl: child.purl,
          version: child.version,
          line,
          state: row.state,
          date: row.date,
          url: row.url,
          path: childPath,
        });
    }
  }
  return [...introducers.values()]
    .map(({ purl, line, found }) => ({
      purl,
      line,
      introduces: [...found.entries()].sort(([a], [b]) => byText(a, b)).map(([, entry]) => entry),
    }))
    .sort((a, b) => b.introduces.length - a.introduces.length || byText(a.purl, b.purl) || byText(a.line, b.line));
}
