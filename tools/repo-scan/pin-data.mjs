import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const pinnedVersion = process.env.EBB_SCAN_DATA_VERSION;
if (!pinnedVersion) throw new Error("A repository scan requires a pinned Ebb data version");

const resolve = createRequire(realpathSync(process.argv[1])).resolve;
const { configureActiveData } = await import(pathToFileURL(resolve("@velella/ebb/data-source")));
configureActiveData({ pinnedVersion });
