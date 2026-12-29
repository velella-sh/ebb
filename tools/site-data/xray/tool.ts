/* The dependency X-ray's tool module: an npm package name in, its dependency tree with old lines marked
 * out. It runs in the reader's browser and reads only the data file the page declares. */

import type { XrayData, XraySnapshot } from "./data.js";

/** Old means superseded by a higher line. Quiet is counted apart, and neither is end of life. */
const LABELS = [
  { label: "Current line", tone: "ok" },
  { label: "Quiet line (not end of life)", tone: "info" },
  { label: "Old line (not end of life)", tone: "warning" },
] as const;

/** A release's place in the trees of a day before it was part of them. */
const ABSENT = { label: "Not in the tree" };

/** The tree under `name` on one day, breadth first, so each release is listed once, at its shallowest depth. */
function treeOf({ releases, roots }: XraySnapshot, name: number) {
  const top = roots.find((release) => releases[release]![0] === name);
  const found = new Map<number, { record: number; depth: number }>();
  if (top === undefined) return found;
  found.set(top, { record: 0, depth: 0 });
  for (const [release, { depth }] of found)
    for (const child of releases[release]!.slice(4) as number[])
      if (!found.has(child)) found.set(child, { record: found.size, depth: depth + 1 });
  return found;
}

const failed = (status: "error" | "no-data", message: string) => ({ status, message, records: [] });

export function xray(text: string, data: XrayData) {
  const name = text
    .trim()
    .replace(/^pkg:npm\//u, "")
    .replace(/^%40/iu, "@")
    .toLowerCase();
  if (!name) return failed("error", "Enter an npm package name, such as react-scripts.");
  const id = data.names.indexOf(name);
  const found = treeOf(data, id);
  if (!found.size) return failed("no-data", `No data for ${name}. The page covers the most downloaded npm packages.`);

  // The same release has one row across the years, so the slider changes its state in place.
  const key = (row: XraySnapshot["releases"][number]) => `${row[0]} ${row[1]}`;
  const days = [...(data.past ?? []), data].map((snapshot) => {
    const tree = treeOf(snapshot, id);
    return {
      from: snapshot.asOf,
      rows: new Map(
        [...tree].map(([release, { depth }]) => {
          const row = snapshot.releases[release]!;
          return [key(row), { row, depth }];
        }),
      ),
    };
  });
  const timelineOf = (release: string) =>
    days.map(({ from, rows }) => {
      const then = rows.get(release);
      return { from, ...(then ? LABELS[then.row[2]]! : ABSENT) };
    });
  const listed = (row: XraySnapshot["releases"][number], depth: number) => {
    const [nameId, version, state, missing, ...children] = row;
    return {
      Package: data.names[nameId]!,
      Version: version,
      Depth: depth,
      ...(data.past ? { timeline: timelineOf(key(row)) } : { State: LABELS[state]!.label }),
      "Direct dependencies": missing ? "Unknown" : children.length,
    };
  };

  let old = 0;
  let quiet = 0;
  let unknown = 0;
  const records = [...found].map(([release, { depth }]) => {
    const row = data.releases[release]!;
    const [nameId, version, state, missing, ...children] = row;
    const { label, tone } = LABELS[state]!;
    if (depth > 0 && state === 1) quiet++;
    if (depth > 0 && state === 2) old++;
    if (missing) unknown++;
    return {
      ...listed(row, depth),
      tree: {
        label: `${data.names[nameId]} ${version}`,
        note: missing ? `${label}. Dependencies unknown` : label,
        tone,
        children: children.map((child) => found.get(child)!.record),
      },
    };
  });
  // Releases only an earlier year's tree held, newest year first. They are rows, not part of today's tree.
  const seen = new Set([...found.keys()].map((release) => key(data.releases[release]!)));
  const earlier: ReturnType<typeof listed>[] = [];
  for (const { rows } of [...days].reverse())
    for (const [release, { row, depth }] of rows)
      if (!seen.has(release)) {
        seen.add(release);
        earlier.push(listed(row, depth));
      }
  const total = records.length - 1;
  const share = total ? Math.round((old / total) * 100) : 0;
  const gaps = unknown ? ` ${unknown} releases have unknown dependencies, so the tree may be incomplete.` : "";
  const past = data.past
    ? ` The month slider shows the tree on 1 January of each year since ${data.past[0]!.asOf.slice(0, 4)}; the tree drawn here is the newest one.`
    : "";
  return {
    status: "ok" as const,
    message: `${name} ${records[0]!.Version}: ${total} dependencies, ${share}% on old lines and ${quiet} on quiet lines, in npm data of ${data.asOf}.${gaps}${past}`,
    summary: [
      { label: "Dependencies", value: total },
      { label: "On old lines", value: old },
      { label: "Share on old lines (%)", value: share },
      { label: "On quiet lines", value: quiet },
    ],
    records: [...records, ...earlier],
  };
}

async function read(bytes: Uint8Array): Promise<XrayData> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
  return (await new Response(stream).json()) as XrayData;
}

export default {
  contractVersion: 1,
  name: "ebb-xray",
  inputs: ["paste", "url"],
  maxInputBytes: 300,
  async run(
    input: { kind: "paste"; text: string } | { kind: "url"; value: string },
    context: { data(name: string): Promise<Uint8Array> },
  ) {
    const bytes = await context.data("_data/site-records/xray.bin");
    // The site publishes an empty file when no registry crawl was available.
    if (!bytes.length) return failed("no-data", "This build of the site has no npm dependency data.");
    return xray(input.kind === "paste" ? input.text : input.value, await read(bytes));
  },
};
