// Orchestration helpers for release and CI scripts. Arguments are never passed through a shell.
import { type ExecFileSyncOptions, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const maxBuffer = 256 * 1024 * 1024;

/** Run a command with inherited output; a nonzero exit throws. */
export function run(command: string, args: readonly string[], options: ExecFileSyncOptions = {}) {
  execFileSync(command, args, { stdio: "inherit", ...options });
}

/** Standard output without its trailing newlines, like shell command substitution. */
export function capture(command: string, args: readonly string[], options: ExecFileSyncOptions = {}): string {
  const stdio: ExecFileSyncOptions["stdio"] = [options.input === undefined ? "ignore" : "pipe", "pipe", "inherit"];
  return String(execFileSync(command, args, { maxBuffer, stdio, ...options, encoding: "utf8" })).replace(/\n+$/u, "");
}

export function succeeds(command: string, args: readonly string[], options: ExecFileSyncOptions = {}) {
  return spawnSync(command, args, { stdio: "ignore", ...options }).status === 0;
}

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** A command prefix under which the operating system denies the network. */
export function networkless(): string[] {
  if (process.platform === "darwin") return ["sandbox-exec", "-p", "(version 1)(allow default)(deny network*)"];
  if (succeeds("unshare", ["--net", "true"])) return ["unshare", "--net"];
  const [uid, gid] = [String(process.getuid!()), String(process.getgid!())];
  return ["sudo", "-n", "unshare", "--net", "--setuid", uid, "--setgid", gid];
}

export const isMain = (url: string) => !!process.argv[1] && url === pathToFileURL(process.argv[1]).href;
