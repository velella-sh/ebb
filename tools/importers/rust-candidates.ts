/**
 * Crates the `rust-2` importer checks for yanked versions. crates.io has no list of yanked versions across crates,
 * so the importer reads each candidate's index entry. Add a crate by name in a pull request, sorted; adding one
 * also adds its index response to the recording (`tests/importers/recordings/rust-2.json`), which stays small
 * because each response is the crate's whole version list.
 */
export const RUST_CRATE_CANDIDATES: readonly string[] = [
  "bytes",
  "memchr",
  "once_cell",
  "smallvec",
  "tempfile",
  "tower",
];

export const RUSTSEC_COMMIT = "94bf588e60c2b4779286058de56a44d65725d6ec";

export interface RustSecCandidate {
  id: string;
  name: string;
  replacement?: string;
}

/** Read the narrow RustSec front matter and explicit crates.io replacement links. */
export function rustSecCandidate(markdown: string): RustSecCandidate | undefined {
  const match = /^```toml\r?\n([\s\S]*?)\r?\n```\r?\n([\s\S]*)$/u.exec(markdown);
  if (!match) return;
  const front = match[1]!.split(/^\[versions\]/mu, 1)[0]!;
  if (!/^informational\s*=\s*"unmaintained"\s*$/mu.test(front) || /^withdrawn\s*=/mu.test(front)) return;
  const id = /^id\s*=\s*"(RUSTSEC-\d{4}-\d{4,})"\s*$/mu.exec(front)?.[1];
  const name = /^package\s*=\s*"([a-zA-Z0-9_-]+)"\s*$/mu.exec(front)?.[1];
  if (!id || !name) return;
  const body = match[2]!;
  const replacements = [
    ...body.matchAll(
      /(?:recommend(?:s|ed)?\s+(?:using|switching to)|(?:use|switch to|migrate to))\s+(?:the\s+(?:maintained\s+)?)?\[`?([a-zA-Z0-9_-]+)`?\](?:\(https:\/\/crates\.io\/crates\/([a-zA-Z0-9_-]+)\))?/giu,
    ),
  ].flatMap(([, label, linked]) => {
    const reference = [
      ...body.matchAll(/^\[`?([a-zA-Z0-9_-]+)`?\]:\s*https:\/\/crates\.io\/crates\/([a-zA-Z0-9_-]+)\/?\s*$/gmu),
    ].find(([, key]) => key === label)?.[2];
    const target = linked ?? reference;
    return target && target !== name ? [target] : [];
  });
  const targets = [...new Set(replacements)];
  return { id, name, ...(targets.length === 1 && { replacement: targets[0]! }) };
}
