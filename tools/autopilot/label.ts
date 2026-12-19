const areas: [RegExp, string][] = [
  [/^(registry|cases|schemas|data|tools\/importers)\//, "data"],
  [/^(src|tests)\/(purl|vers|spec)\b|^conformance\//, "standards"],
  [/^(src|tests)\/(mcp|agent)\b|^skills\//, "agent"],
  [/^(src|tests)\//, "core"],
  [/^docs\/|\.md$/i, "docs"],
  [/^(action|integrations|examples)\//, "integration"],
  [/^(\.github\/|tools\/release\/|package(-lock)?\.json$)/, "release"],
];

export function pathLabels(paths: string[]) {
  return [
    ...new Set(
      paths.flatMap((path) => {
        const area = areas.find(([pattern]) => pattern.test(path))?.[1];
        return area ? [`area:${area}`] : [];
      }),
    ),
  ];
}

export function formLabels(body: string, labels: string[]) {
  const has = (heading: string) => body.split(/\r?\n/).includes("### " + heading);
  if (has("Registry ecosystem") && has("Package URL (purl)")) {
    return labels.includes("new-product") || has("Single source reason")
      ? ["new-product", "area:data"]
      : ["area:data", "type:task"];
  }
  if (has("Package registry") && has("Declaration path")) return ["area:data"];
  if (has("Affected specification requirement") && has("Change class")) return ["spec", "area:standards"];
  if (has("Goal") && has("Tasks")) return ["type:epic"];
  if (has("Goal") && has("Done When")) return ["type:task"];
  return [];
}

export function protectedItem(labels: string[]) {
  return labels.some((label) => /^(lane:\s*maintainer|priority:\s*P0)$/i.test(label));
}
