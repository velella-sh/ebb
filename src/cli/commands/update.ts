import { EbbError } from "../../errors.js";
import { writeCliError } from "../errors.js";
import type { CommandContext } from "../context.js";

export async function runUpdate({
  positionals,
  values,
  io,
  json,
  format,
}: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format">): Promise<number> {
  const { rollback, update } = await import("../../data-update.js");
  const rollbackFlag = Boolean(values.rollback);
  const checkFlag = Boolean(values.check);
  const allowDowngrade = Boolean(values["allow-downgrade"]);
  const channel = (values.channel as "stable" | "next" | undefined) ?? "stable";
  const targetVersion = (values["data-version"] as string | undefined) ?? positionals[1];

  try {
    if (rollbackFlag) {
      const res = await rollback();
      if (format === "json") {
        io.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        io.stdout.write(
          `✓ Rolled back data successfully:\n  Active: ${res.to.version} (${res.to.source})\n  Previous: ${res.from.version} (${res.from.source})\n`,
        );
      }
      return 0;
    }

    const fromPath = values.from as string | undefined;
    const signaturePath = values.signature as string | undefined;
    const ifOlderThan = values["if-older-than"] as string | undefined;

    const updateOpts: Parameters<typeof update>[0] = {
      check: checkFlag,
      allowDowngrade,
      channel,
      from: fromPath,
      signature: signaturePath,
      offline: Boolean(values.offline),
      ifOlderThan,
    };
    if (values.delta) updateOpts.delta = values.delta as string;
    if (values.base) updateOpts.base = values.base as string;
    if (targetVersion) {
      updateOpts.version = targetVersion;
    }
    const res = await update(updateOpts);

    if (format === "json") {
      io.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else {
      if (res.skipped) {
        io.stdout.write(`Skipped update check: cached data is newer than ${ifOlderThan}.\n`);
      } else if (res.status === "up-to-date") {
        const checkPrefix = ifOlderThan ? "Checked for updates: " : "";
        io.stdout.write(`${checkPrefix}Data is already up to date (${res.to.version}, ${res.to.source}).\n`);
      } else if (res.status === "update-available") {
        io.stdout.write(
          `Data update available: ${res.from.version} → ${res.to.version}.\nRun "ebb update" to download and apply.\n`,
        );
      } else if (res.status === "downloaded") {
        io.stdout.write(`✓ Downloaded data version ${res.to.version} to cache (pinned).\n`);
      } else {
        const deltaStr = res.summary
          ? ` (${res.summary.delta >= 0 ? `+${res.summary.delta}` : res.summary.delta} rules)`
          : "";
        const updatePrefix = ifOlderThan ? "✓ Checked and updated data successfully:" : "✓ Updated data successfully:";
        io.stdout.write(
          `${updatePrefix}\n  Active: ${res.to.version} (${res.to.source})${deltaStr}\n  Previous: ${res.from.version} (${res.from.source})\n  Digest: ${res.contentDigest ?? "n/a"}\n  Signer: ${res.signer?.identity ?? "n/a"}\n`,
        );
      }
    }
    return 0;
  } catch (err) {
    const legacyJson = json && !(err instanceof EbbError && err.code === "offline");
    return writeCliError(legacyJson ? io.stdout : io.stderr, err, {
      json,
      exit: 1,
      ...(legacyJson && { legacyFields: {} }),
    });
  }
}
