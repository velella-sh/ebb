import { managedRecordingContext, readCalendars } from "./managed-calendars.js";
import { managedImporter } from "./managed-draft.js";
import { liveContext, runImporter } from "./run.js";
import { ImporterError } from "./types.js";

const [vendor, registry, mode, ...extra] = process.argv.slice(2);
if (
  (vendor !== "aws" && vendor !== "google" && vendor !== "azure" && vendor !== "heroku") ||
  (registry !== "kubernetes" && registry !== "database") ||
  (mode !== undefined && mode !== "--live") ||
  (vendor === "heroku" && registry !== "database") ||
  extra.length
)
  throw new ImporterError("Usage: managed <aws|google|azure|heroku> <kubernetes|database> [--live]");

const [context, calendars] = await Promise.all([
  mode === "--live" ? liveContext() : managedRecordingContext(vendor),
  readCalendars(),
]);
const output = await runImporter(managedImporter(vendor, registry, calendars), context);
process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
