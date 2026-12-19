// Keep replayed snapshots deterministic. Unknown provenance stays explicit.
export function metric(value: object) {
  const data = (Array.isArray(value) ? { items: value } : value) as Record<string, unknown>;
  const date = data.date ?? data.fetchedAt ?? data.asOf ?? data.at;
  return {
    schemaVersion: "ebb.metrics.v1",
    measuredAt: typeof date === "string" && /^\d{4}-\d{2}-\d{2}/u.test(date) ? date : null,
    commit: null,
    ...data,
  };
}

// Historical revisions and external inputs can still contain a bare list.
export function metricItems(text: string) {
  const value = JSON.parse(text);
  const items = Array.isArray(value) ? value : value.items;
  if (!Array.isArray(items)) throw new Error("Expected a metric list");
  return items;
}
