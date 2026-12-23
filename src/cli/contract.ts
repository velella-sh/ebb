import { validateOptions, conformanceOptions, sbomOptions, type CliIo, type CommandContext } from "./context.js";

export const standaloneCommands = {
  validate: {
    options: validateOptions,
    exitCodes: [0, 1, 2],
    jsonFormat: "cli-output.v1#/$defs/validate",
    load: async () => (await import("../validate/cli.js")).runValidate,
  },
  conformance: {
    options: { help: { type: "boolean", short: "h" } },
    exitCodes: [0, 1, 2],
    subcommands: { producer: {}, consumer: { options: conformanceOptions } },
    load: async () => (await import("../conformance/cli.js")).runConformance,
  },
  sbom: {
    options: sbomOptions,
    exitCodes: [0, 2],
    subcommands: { enrich: {} },
    load: async () => (await import("./commands/sbom.js")).runSbom,
  },
} satisfies Record<
  string,
  { load: () => Promise<(args: string[], io: CliIo) => Promise<number>> } & Record<string, unknown>
>;

type Handler = (context: CommandContext) => number | Promise<number>;

interface Command {
  load: () => Promise<Handler>;
  aliases?: readonly string[];
  deprecated?: { replacement: string; announcedIn: string; removeIn: string };
  verdict?: true;
  json?: string;
  subcommands?: Readonly<Record<string, { json?: string; verdict?: true }>>;
}

export const commands: Readonly<Record<string, Command>> = {
  check: { load: async () => (await import("./commands/check.js")).runCheck, verdict: true, json: "result.v1" },
  "as-of": { load: async () => (await import("./commands/as-of.js")).runAsOf, verdict: true, json: "result.v1" },
  "check-all": {
    load: async () => (await import("./commands/check-all.js")).runCheckAll,
    verdict: true,
    json: "cli-output.v1#/$defs/check-all",
  },
  bridge: {
    load: async () => (await import("./commands/bridge.js")).runBridge,
    verdict: true,
    json: "cli-output.v1#/$defs/bridge",
  },
  replacement: {
    load: async () => (await import("./commands/replacement.js")).runReplacement,
    aliases: ["replace"],
    verdict: true,
    json: "cli-output.v1#/$defs/replacement",
  },
  versions: {
    load: async () => (await import("./commands/versions.js")).runVersions,
    json: "cli-output.v1#/$defs/versions",
  },
  rules: { load: async () => (await import("./commands/rules.js")).runRules, json: "cli-output.v1#/$defs/rules" },
  upcoming: {
    load: async () => (await import("./commands/upcoming.js")).runUpcoming,
    verdict: true,
    json: "cli-output.v1#/$defs/upcoming",
  },
  forecast: {
    load: async () => (await import("./commands/forecast.js")).runForecast,
    json: "cli-output.v1#/$defs/forecast",
  },
  recent: { load: async () => (await import("./commands/recent.js")).runRecent, json: "cli-output.v1#/$defs/recent" },
  timeline: {
    load: async () => (await import("./commands/timeline.js")).runTimeline,
    json: "lifecycle-consequences.v1",
  },
  stale: {
    load: async () => (await import("./commands/stale.js")).runStale,
    verdict: true,
    json: "cli-output.v1#/$defs/stale",
  },
  sources: {
    load: async () => (await import("./commands/sources.js")).runSources,
    aliases: ["sources-of"],
    json: "cli-output.v1#/$defs/sources",
  },
  verify: { load: async () => (await import("./commands/verify.js")).runVerify, json: "cli-output.v1#/$defs/verify" },
  update: {
    load: async () => (await import("./commands/update.js")).runUpdate,
    verdict: true,
    json: "cli-output.v1#/$defs/update",
  },
  diff: { load: async () => (await import("./commands/diff.js")).runDiff, json: "cli-output.v1#/$defs/diff" },
  "decision-diff": {
    load: async () => (await import("./commands/decision-diff.js")).runDecisionDiff,
    json: "decision-diff.v1",
  },
  "data-status": {
    load: async () => (await import("./commands/data-status.js")).runDataStatus,
    aliases: ["status", "freshness"],
    verdict: true,
    json: "cli-output.v1#/$defs/data-status",
  },
  cache: {
    load: async () => {
      const { runCache } = await import("./cache.js");
      return ({ positionals, format, io }) => runCache({ subcommand: positionals[1], format }, io);
    },
    json: "cli-output.v1#/$defs/cache-info",
    subcommands: { info: { json: "cli-output.v1#/$defs/cache-info" }, path: {}, clear: { verdict: true } },
  },
  "release-log": {
    load: async () => {
      const { runReleaseLog } = await import("./release-log.js");
      return ({ format, io }) => runReleaseLog({ format }, io);
    },
    verdict: true,
    json: "cli-output.v1#/$defs/release-log",
  },
  mcp: { load: async () => (await import("./commands/mcp.js")).runMcp, verdict: true },
};

const retiringAliases = new Set(["replace", "sources-of", "status", "freshness"]);
const dispatch = new Map(
  Object.entries(commands).flatMap(([name, command]) => [
    [name, command] as const,
    ...(command.aliases ?? []).map(
      (alias) =>
        [
          alias,
          !retiringAliases.has(alias)
            ? command
            : { ...command, deprecated: { replacement: name, announcedIn: "0.2.7", removeIn: "0.4.0" } },
        ] as const,
    ),
  ]),
);

export function findCommand(name: string): Command | undefined {
  if (name.toLowerCase().startsWith("pkg:") || name.includes("/")) return commands.check;
  return dispatch.get(name);
}
