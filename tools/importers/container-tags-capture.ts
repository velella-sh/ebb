import { writeFile } from "node:fs/promises";
import { collectImageTags, readContainerTagInputs } from "./container-tags.js";
import { liveContext } from "./run.js";

const output = process.argv[2];
if (!output) throw new Error("Usage: container-tags-capture <outfile>");
const { selection } = await readContainerTagInputs();
const snapshot = await collectImageTags(
  liveContext(new Date(`${selection.observedAt}T12:00:00Z`)),
  selection,
  selection.commit,
);
await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`);
