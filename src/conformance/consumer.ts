import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";

export interface Vector {
  id: string;
  expected: unknown;
  schemes?: string[];
  profiles?: string[];
}

interface Result {
  id: string;
  status: "pass" | "fail" | "skipped";
  reason?: string;
}

export async function runConsumer(
  command: readonly [string, ...string[]],
  vectors: readonly Vector[],
  options: { timeoutMs?: number; schemes?: readonly string[]; profiles?: readonly string[] } = {},
): Promise<Result[]> {
  const results: Result[] = [];
  const child = spawn(command[0], command.slice(1), { stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let fatal: Error | undefined;
  let receive: ((line: string | Error) => void) | undefined;
  const fail = (error: Error) => {
    fatal ??= error;
    receive?.(fatal);
  };
  child.on("error", fail);
  child.stdin.on("error", fail);
  lines.on("line", (line) => {
    if (receive) receive(line);
    else fail(new Error("consumer emitted an unsolicited line"));
  });
  child.on("close", (code, signal) => fail(new Error(`consumer exited before replying (${signal ?? code})`)));
  try {
    for (const vector of vectors) {
      const unsupported =
        vector.schemes?.find((scheme) => options.schemes && !options.schemes.includes(scheme)) ??
        vector.profiles?.find((profile) => options.profiles && !options.profiles.includes(profile));
      if (unsupported !== undefined) {
        results.push({ id: vector.id, status: "skipped", reason: `unavailable: ${unsupported}` });
        continue;
      }
      if (!fatal) {
        const answer = await new Promise<string | Error>((resolve) => {
          const timer = setTimeout(
            () => fail(new Error(`no reply within ${options.timeoutMs ?? 5000} ms`)),
            options.timeoutMs ?? 5000,
          );
          receive = (response) => {
            clearTimeout(timer);
            receive = undefined;
            resolve(response);
          };
          const { expected: _expected, ...request } = vector;
          child.stdin.write(`${JSON.stringify(request)}\n`);
        });
        if (typeof answer === "string") {
          try {
            if (isDeepStrictEqual(JSON.parse(answer), vector.expected)) results.push({ id: vector.id, status: "pass" });
            else
              results.push({
                id: vector.id,
                status: "fail",
                reason: `expected ${JSON.stringify(vector.expected)}, got ${answer}`,
              });
          } catch {
            results.push({ id: vector.id, status: "fail", reason: "consumer returned invalid JSON" });
          }
          continue;
        }
      }
      results.push({ id: vector.id, status: "fail", reason: fatal?.message ?? "consumer failed" });
    }
  } finally {
    lines.close();
    child.stdin.destroy();
    child.kill("SIGKILL");
  }
  return results;
}
