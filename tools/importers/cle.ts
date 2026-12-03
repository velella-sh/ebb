import { readFile } from "node:fs/promises";
import { readCleFeed, type CleFeed } from "./cle-parse.js";
import type { Importer } from "./types.js";

const feeds = JSON.parse(await readFile("tools/importers/cle-feeds.json", "utf8")) as CleFeed[];

export const cleImporter: Importer = {
  id: "cle",
  ecosystem: "java",
  description: "Official Apache project lifecycle documents from the Apache Release Catalog.",
  provenanceMethod: "upstream",
  sources: feeds.map(({ owner, url }) => ({ title: `${owner} CLE`, url })),
  async import(context) {
    const outputs = await Promise.all(feeds.map((feed) => readCleFeed(feed, this.ecosystem, context)));
    return { rules: outputs.flatMap(({ rules }) => rules), notes: outputs.flatMap(({ notes }) => notes) };
  },
};
