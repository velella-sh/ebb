import { supportedVersions } from "../../src/pick-version.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { releaseHistoryFor } from "../../src/release-history.js";
import type { ComponentRecord } from "./components.js";

export function versionPickerPage(
  product: Pick<ComponentRecord, "name" | "slug" | "purl">,
  rules: readonly RegistryV2Rule[],
  dataVersion: string,
  asOf: string,
) {
  const { purl, name, slug } = product;
  const { lines, recommendation, reason, notes, complete } = supportedVersions(purl, { rules, asOf });
  // An unknown deadline is not evidence of remaining support. Keep a null pick
  // when several lines remain but all deadlines are within the picker window.
  const choices = lines.filter((line) => line.status === "ending" && line.id !== "*");
  if (choices.length < 2) return;

  const { history } = releaseHistoryFor(purl, asOf);
  const latest = new Map(history?.lines.map((line) => [line.id, line.latest]));
  const options = choices.map(({ id, endDate, lts }) => ({ id, endDate, lts, latest: latest.get(id) }));
  const pick = recommendation?.lineId;
  const table = [
    "| Release line | Choice | Latest recorded release | Vendor LTS | End date |",
    "| --- | --- | --- | --- | --- |",
    ...options.map(
      ({ id, endDate, lts, latest }) =>
        `| ${id} | ${id === pick ? "Recommended" : "Alternative"} | ${latest ?? "Unknown"} | ${lts ? "Yes" : "Unconfirmed"} | ${endDate} |`,
    ),
  ].join("\n");

  return {
    id: slug,
    title: `Version choices for ${purl.slice(4)}`,
    summary: `${pick ? `Ebb recommends ${name} ${pick} as of ${asOf}.` : "No line recommended."} ${reason}`,
    purl,
    asOf,
    dataVersion,
    recommendation,
    reason,
    complete,
    options,
    table,
    coverage: notes.join(" "),
    command: `ebb versions '${purl}' --as-of ${asOf} --format json`,
  };
}
