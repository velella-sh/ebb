import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const pinnedVersion = process.env["EBB_SCAN_DATA_VERSION"];
if (!pinnedVersion) throw new Error("A repository scan requires a pinned Ebb data version");

const entry = process.argv[1];
if (!entry) throw new Error("A repository scan requires the Ebb entry point in process.argv");
const resolve = createRequire(realpathSync(entry)).resolve;
const { configureActiveData } = (await import(pathToFileURL(resolve("@velella/ebb/data-source")).href)) as {
  configureActiveData(options: { pinnedVersion: string }): void;
};
configureActiveData({ pinnedVersion });
