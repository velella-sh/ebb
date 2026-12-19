import { commandOptions, outputDefaults } from "../../src/cli/context.js";
import * as cliDispatch from "../../src/cli/contract.js";

export function cliContract(
  options: Readonly<Record<string, unknown>> = commandOptions,
  dispatch: typeof cliDispatch = cliDispatch,
  defaults = outputDefaults,
) {
  const main = Object.entries(dispatch.commands).flatMap(([name, { aliases, verdict, json, subcommands }]) =>
    [name, ...(aliases ?? [])].map((alias) => [
      alias,
      {
        parser: "main",
        ...(alias !== name && { deprecated: dispatch.findCommand(alias)?.deprecated }),
        exitCodes: verdict ? [0, 1, 2] : [0, 2],
        ...(json && { json }),
        ...(subcommands && { subcommands }),
      },
    ]),
  );
  const standalone = Object.entries(dispatch.standaloneCommands).map(([name, { load: _load, ...contract }]) => [
    name,
    contract,
  ]);
  return {
    options,
    outputDefaults: defaults,
    jsonError: "cli-output.v1#/$defs/error",
    commands: Object.fromEntries([
      ...main,
      ...standalone,
      ["help", { parser: "main", exitCodes: [0, 2] }],
      ["version", { parser: "main", exitCodes: [0, 2] }],
    ]),
  };
}
