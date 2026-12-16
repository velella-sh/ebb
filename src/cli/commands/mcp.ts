import { EbbError } from "../../errors.js";
import type { CommandContext } from "../context.js";

export async function runMcp({ values, io, fail }: Pick<CommandContext, "values" | "io" | "fail">): Promise<number> {
  if (typeof values["print-config"] === "string") {
    const { printMcpConfig } = await import("../mcp-config.js");
    try {
      io.stdout.write(printMcpConfig(values["print-config"]));
      return 0;
    } catch (err) {
      return fail(err, 2);
    }
  }

  if (values["self-test"]) {
    const { runMcpSelfTest } = await import("../../mcp/self-test.js");
    const result = await runMcpSelfTest();
    if (result.ok) {
      io.stdout.write(`${result.line}\n`);
      return 0;
    }
    return fail(new EbbError("data-unavailable", result.error ?? "MCP self-test failed."), 1);
  }

  const { McpServer, listenStdio } = await import("../../mcp/index.js");
  // serverInfo.version comes from the installed package.json inside McpServer.
  const server = new McpServer();
  listenStdio(server, {
    input: process.stdin,
    output: process.stdout,
    exitOnClose: true,
  });
  return 0;
}
