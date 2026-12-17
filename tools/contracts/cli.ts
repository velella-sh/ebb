import { commandOptions, outputDefaults } from "../../src/cli/context.js";
import { commands, standaloneCommands } from "../../src/cli/contract.js";

export function cliContract(options: Readonly<Record<string, unknown>> = commandOptions) {
  const main = Object.entries(commands).flatMap(([name, { aliases, verdict, json, subcommands }]) =>
    [name, ...(aliases ?? [])].map((alias) => [
      alias,
      {
        parser: "main",
        exitCodes: verdict ? [0, 1, 2] : [0, 2],
        ...(json && { json }),
        ...(subcommands && { subcommands }),
      },
    ]),
  );
  const standalone = Object.entries(standaloneCommands).map(([name, { load: _load, ...contract }]) => [name, contract]);
  return {
    options,
    outputDefaults,
    jsonError: "cli-output.v1#/$defs/error",
    commands: Object.fromEntries([
      ...main,
      ...standalone,
      ["help", { parser: "main", exitCodes: [0, 2] }],
      ["version", { parser: "main", exitCodes: [0, 2] }],
    ]),
  };
}
