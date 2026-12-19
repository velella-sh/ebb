// Compare only explicitly named fields. Ambiguous or repeated fields are unusable.
export function keys(body: string) {
  const fields = new Map<string, string>();
  const lines = body.split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const match =
      /^(?:### )?(Rule ID|Package URL \(purl\)|PURL|Event|Failing workflow signature|Workflow signature)(?::\s*(.*))?$/i.exec(
        line,
      );
    if (!match) continue;
    const name = match[1]!.toLowerCase().replace("package url (purl)", "purl").replace("failing ", "");
    const value = (match[2] ?? (lines[i + 1]?.trim() || lines[i + 2] || "")).trim().replace(/^`([^`]+)`$/, "$1");
    fields.set(name, fields.has(name) ? "" : value);
  }
  const result: string[] = [];
  const rule = fields.get("rule id") ?? "";
  if (/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/.test(rule)) result.push("rule:" + rule);
  const signature = fields.get("workflow signature") ?? "";
  if (signature && !/^(_No response_|none|unknown|n\/a|-)$/i.test(signature)) result.push("workflow:" + signature);
  const purl = fields.get("purl") ?? "";
  const event = fields.get("event") ?? "";
  if (
    /^pkg:[a-z][a-z0-9.+-]*\/\S+$/.test(purl) &&
    /^(deprecated|removed|scheduled-end-of-life|end-of-(life|support|active-support|extended-support))$/.test(event)
  )
    result.push(event + ":" + purl);
  return result;
}

export function duplicate(
  number: number,
  body: string,
  issues: { number: number; body: string | null; pull_request?: unknown }[],
) {
  const signals = keys(body);
  return issues
    .filter((i) => !i.pull_request && i.number < number && keys(i.body ?? "").some((k) => signals.includes(k)))
    .sort((a, b) => a.number - b.number)[0]?.number;
}
