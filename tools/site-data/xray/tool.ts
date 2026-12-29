/* The dependency X-ray's tool module: an npm package name in, its dependency tree with old lines marked
 * out. It runs in the reader's browser and reads only the data file the page declares. */

import type { XrayData } from "./data.js";

/** Old means superseded by a higher line. Quiet is counted apart, and neither is end of life. */
const LABELS = [
  { label: "Current line", tone: "ok" },
  { label: "Quiet line (not end of life)", tone: "info" },
  { label: "Old line (not end of life)", tone: "warning" },
] as const;

const failed = (status: "error" | "no-data", message: string) => ({ status, message, records: [] });

export function xray(text: string, data: XrayData) {
  const name = text
    .trim()
    .replace(/^pkg:npm\//u, "")
    .replace(/^%40/iu, "@")
    .toLowerCase();
  if (!name) return failed("error", "Enter an npm package name, such as react-scripts.");
  const id = data.names.indexOf(name);
  const top = data.roots.find((release) => data.releases[release]![0] === id);
  if (top === undefined)
    return failed("no-data", `No data for ${name}. The page covers the most downloaded npm packages.`);

  // Breadth first, so each release is listed once, at its shallowest depth, and the root comes first.
  const found = new Map([[top, { record: 0, depth: 0 }]]);
  for (const [release, { depth }] of found)
    for (const child of data.releases[release]!.slice(4) as number[])
      if (!found.has(child)) found.set(child, { record: found.size, depth: depth + 1 });

  let old = 0;
  let quiet = 0;
  let unknown = 0;
  const records = [...found].map(([release, { depth }]) => {
    const [nameId, version, state, missing, ...children] = data.releases[release]!;
    const { label, tone } = LABELS[state]!;
    if (depth > 0 && state === 1) quiet++;
    if (depth > 0 && state === 2) old++;
    if (missing) unknown++;
    return {
      Package: data.names[nameId]!,
      Version: version,
      Depth: depth,
      State: label,
      "Direct dependencies": missing ? "Unknown" : children.length,
      tree: {
        label: `${data.names[nameId]} ${version}`,
        note: missing ? `${label}. Dependencies unknown` : label,
        tone,
        children: children.map((child) => found.get(child)!.record),
      },
    };
  });
  const total = records.length - 1;
  const share = total ? Math.round((old / total) * 100) : 0;
  const gaps = unknown ? ` ${unknown} releases have unknown dependencies, so the tree may be incomplete.` : "";
  return {
    status: "ok" as const,
    message: `${name} ${records[0]!.Version}: ${total} dependencies, ${share}% on old lines and ${quiet} on quiet lines, in npm data of ${data.asOf}.${gaps}`,
    summary: [
      { label: "Dependencies", value: total },
      { label: "On old lines", value: old },
      { label: "Share on old lines (%)", value: share },
      { label: "On quiet lines", value: quiet },
    ],
    records,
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
