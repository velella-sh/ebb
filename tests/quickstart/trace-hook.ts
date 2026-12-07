import fs from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";

const { readFileSync, appendFileSync } = fs;
function trace(kind: string, path: unknown): void {
  const name = path instanceof URL ? fileURLToPath(path) : path;
  if (typeof name === "string")
    appendFileSync(process.env["EBB_QUICKSTART_TRACE"] as string, `${kind} ${name.replaceAll("\\", "/")}\n`);
}

fs.readFileSync = function (...args: Parameters<typeof readFileSync>) {
  trace("read", args[0]);
  return Reflect.apply(readFileSync, fs, args);
} as typeof readFileSync;
syncBuiltinESMExports();
registerHooks({
  load(url, context, next) {
    if (url.startsWith("file:")) trace("load", fileURLToPath(url));
    return next(url, context);
  },
});
