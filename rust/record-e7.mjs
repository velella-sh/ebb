// Records a stdio session with the TypeScript MCP server, for crates/ebb/tests/e7_session.rs to replay.
//   npm run build && node rust/record-e7.mjs          rewrites the committed session and definitions.json
//   node rust/record-e7.mjs --full --out /tmp/e7.jsonl   the same requests over the bundled data, compared exactly:
//                                                        EBB_E7_CASES=/tmp/e7.jsonl cargo test --test e7_session
// The committed session runs over its own rules, recorded in the first line, so a data change cannot break it.
// What still follows the clock or a release is replaced by the replay on both sides.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    out: { type: "string", default: "crates/ebb/tests/fixtures/e7.jsonl" },
    full: { type: "boolean", default: false },
    // With --full: this many random bundled rules, asked through every tool that takes one.
    fuzz: { type: "string", default: "0" },
    seed: { type: "string", default: "1" },
  },
});
const root = resolve(import.meta.dirname, "..");
const out = resolve(options.out);
const dist = (path) => import(join(root, "dist/src", path));

const { setDataLoader } = await dist("data/load.js");
const { BUNDLED_ECOSYSTEMS } = await dist("data/ecosystems.js");
const { loadDataFileSync } = await dist("data-source.js");
const { McpServer } = await dist("mcp/server.js");
const { listenStdio } = await dist("mcp/transport.js");

// The rules the committed session judges, one of each shape the tools format.
const wanted = [
  "npm.package.request.deprecated",
  "npm.package.node-sass.deprecated",
  "python.package.django-1.11.eol",
  "nodejs.runtime.eol-18",
  "serverless.aws-lambda.python2.7",
];
const fixtures = {};
if (!options.full) {
  const found = new Set();
  for (const ecosystem of BUNDLED_ECOSYSTEMS) {
    const path = `registry/${ecosystem}.json`;
    const { rules, supportContext: _context, unmaintained: _rows, runtimeSupport: _runtime, ...header } =
      loadDataFileSync(path);
    const kept = rules.filter((rule) => wanted.includes(rule.id));
    for (const rule of kept) found.add(rule.id);
    fixtures[path] = { ...header, rules: kept };
  }
  const missing = wanted.filter((id) => !found.has(id));
  if (missing.length > 0) throw new Error(`No rule ${missing.join(", ")}`);
  setDataLoader({
    read: async (path) => fixtures[path],
    readSync: (path) => fixtures[path],
  });
}

// The files the session names, relative to its working directory.
const files = {
  "not-a-graph.idx": "no",
  "old.json": JSON.stringify({ rules: [] }),
};
const work = mkdtempSync(join(tmpdir(), "ebb-e7-"));
for (const [name, text] of Object.entries(files)) writeFileSync(join(work, name), text);

// A two release history: `root` depends on `old` at 1.0.0 and drops it at 2.0.0.
const { buildDependencyGraph } = await import(join(root, "dist/tools/release/build-dependency-graph.js"));
const history = (name, resolution) => ({
  registry: "npm",
  record: {
    name,
    checked: "2025-01-01",
    versions: Object.keys(resolution).map((version) => [version, "2024-01-01"]),
    lines: Object.fromEntries(
      Object.keys(resolution).map((version) => [version.split(".")[0], { version, dependencies: {} }]),
    ),
    resolution,
  },
});
async function* records() {
  yield history("root", { "1.0.0": { requirements: { old: "^1" } }, "2.0.0": { requirements: {} } });
  yield history("old", { "1.0.0": { requirements: {} } });
}
const graph = (await buildDependencyGraph(records(), undefined, true)).bytes;
writeFileSync(join(work, "history.idx"), graph);
const binary = { "history.idx": graph.toString("hex") };
process.chdir(work);

let id = 0;
const message = (method, params) => JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
const call = (name, args) => message("tools/call", { name, arguments: args });
const read = (uri) => message("resources/read", { uri });
const day = "2026-12-01";

const requests = [
  // Protocol and bad input.
  message("initialize", { protocolVersion: "1999-01-01", capabilities: {} }),
  JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
  JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping" }),
  message("ping"),
  "not json",
  '{"jsonrpc":"2.0",',
  "5",
  "null",
  '"text"',
  "[]",
  "{}",
  '{"jsonrpc":"1.0","id":7,"method":"ping"}',
  '{"jsonrpc":"2.0","id":"seven"}',
  '{"jsonrpc":"2.0","id":true,"method":5}',
  '{"jsonrpc":"2.0","id":1.5e2,"method":"ping"}',
  '{"jsonrpc":"2.0","id":{"a":[1.0]},"method":"ping"}',
  '  {"jsonrpc":"2.0","id":"\\u00e9","method":"ping"}  ',
  `{"jsonrpc":"2.0","id":1,"method":"ping","x":"a\u2028b"}`,
  '{"jsonrpc":"2.0","id":2,"method":"ping"}\r{"jsonrpc":"2.0","id":3,"method":"ping"}\r',
  "",
  "   ",
  message("nope/nothing"),
  message("tools/call"),
  message("tools/call", 5),
  message("tools/call", []),
  message("tools/call", { name: 5 }),
  message("tools/call", { name: "nope" }),
  message("tools/call", { name: "check" }),
  message("tools/call", { name: "check", arguments: ["pkg:npm/request@2.88.2"] }),
  message("resources/read"),
  message("resources/read", "ebb://upcoming"),
  message("resources/read", { uri: 5 }),
  read("ebb://nothing"),
  message("tools/list"),
  message("resources/list"),

  call("check", { purl: "pkg:npm/request@2.88.2", as_of: day }),
  call("check", { purl: "pkg:npm/request@2.88.2" }),
  call("check", { purl: " pkg:npm/request@1.0.0 ", version: " 2.88.2 ", asOf: ` ${day} ` }),
  call("check", { purl: "node", version: "18.0.0", as_of: day }),
  call("check", { purl: "pkg:generic/nodejs@16.0.0", as_of: day }),
  call("check", { purl: "pkg:npm/request", version: "vers:npm/>=2.0.0|<3.0.0", as_of: day }),
  call("check", { purl: "pkg:npm/request", version: "vers:npm/>=2.0.0" }),
  call("check", { purl: "pkg:npm/left-pad@1.0.0", as_of: day }),
  call("check", { purl: "pkg:pypi/django@0.1", as_of: day }),
  call("check", {}),
  call("check", { purl: 5 }),
  call("check", { purl: "pkg:npm/request" }),
  call("check", { purl: "pkg:npm/request@" }),
  call("check", { purl: "pkg:npm/request@2.88.2", as_of: "2026-13-01" }),
  call("check", { purl: "pkg:npm/request@2.88.2", as_of: "" }),
  call("check", { purl: "pkg:npm/request@2.88.2", as_of: 5 }),
  call("check", { purl: "pkg:", version: "1" }),
  call("check", { purl: "pkg:npm/request", version: "vers:nope/1" }),

  call("check_all", {
    items: ["pkg:npm/request@2.88.2", { purl: "node", version: "18.0.0" }, "pkg:npm/request", 5, null, [], {}],
    as_of: day,
  }),
  call("check_all", { purls: ["pkg:npm/node-sass@7.0.0", "pkg:npm/node-sass@7.0.0"] }),
  call("check_all", { items: [] }),
  call("check_all", { items: "pkg:npm/request@2.88.2" }),
  call("check_all", { items: [], as_of: "yesterday" }),

  call("check_install", { command: "npm install request@2.88.2 node-sass @types/node@18 -D", as_of: day }),
  call("check_install", { command: "sudo pip3 install 'django[bcrypt]==1.11' \"flask>=2\" -r reqs.txt", asOf: day }),
  call("check_install", { command: "cargo add serde --version 1.0.0 tokio@1 --features full -F x --version=2", as_of: day }),
  call("check_install", { command: "go get golang.org/x/net@v0.1.0 example.com/m", as_of: day }),
  call("check_install", { command: "npx pnpm add @scope @a/b@ request@", as_of: day }),
  call("check_install", { command: "yarn add request" }),
  call("check_install", { command: "bun i request" }),
  ...["", "   ", "sudo", "sudo npx", "apt install x", "npm", "npm run x", "pnpm x", "yarn x", "bun x", "pip x", "pip3",
    "cargo x", "go x", "npm install -g", "''"].map((command) => call("check_install", { command })),
  call("check_install", { command: "npm i request", as_of: "no" }),
  call("check_install", {}),

  call("diff", {}),
  call("diff", { from: "bundled", to: "bundled", format: "JSON" }),
  call("diff", { from: "old.json", to: "bundled", ecosystem: "npm", format: "json" }),
  call("diff", { from: "missing.json" }),
  call("diff", { since: "nope" }),
  call("diff", { from: "2026-01-01", to: "2026-02-01", ecosystem: "nope" }),

  ...["text", "json", "yaml"].map((format) =>
    call("decision_diff", {
      purl: "pkg:npm/request",
      version: "2.88.2",
      from: "2019-01-01",
      to: day,
      fromData: "bundled",
      toData: "bundled",
      format,
    }),
  ),
  call("decision_diff", { purl: "pkg:npm/request@2.88.2", from: day, to: day, fromData: "old.json", toData: "bundled" }),
  call("decision_diff", { purl: "pkg:npm/request", version: "1", from: "x", to: day, fromData: "bundled", toData: "bundled" }),
  call("decision_diff", { purl: "pkg:npm/request", version: "1", from: day, to: day }),
  call("decision_diff", { purl: "pkg:npm/request", from: day, to: day, fromData: "bundled", toData: "bundled" }),
  call("decision_diff", {}),

  call("replacement_for", { purl: "pkg:npm/request", version: "2.88.2" }),
  call("replacement_for", { purl: "pkg:npm/node-sass@7.0.0" }),
  call("replacement_for", { purl: "pkg:npm/left-pad@1.0.0" }),
  call("replacement_for", { purl: "pkg:npm/request" }),
  call("replacement_for", {}),

  call("runtime_support", { purl: "pkg:pypi/django", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" }),
  call("runtime_support", { purl: "pkg:pypi/django", version: "5.2", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" }),
  call("runtime_support", { purl: "pkg:pypi/nothing", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" }),
  call("runtime_support", { purl: "nope", runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" }),
  call("runtime_support", { purl: "pkg:pypi/django", version: null, runtimePurl: "pkg:generic/python", runtimeVersion: "3.13" }),
  call("runtime_support", {}),

  call("sources_of", { ruleId: "npm.package.request.deprecated" }),
  call("sources_of", { ruleId: " serverless.aws-lambda.python2.7 ", as_of: day }),
  call("sources_of", { ruleId: "npm.package.request.deprecated", as_of: "2000-01-01" }),
  call("sources_of", { ruleId: "nope.rule" }),
  call("sources_of", { ruleId: "x", as_of: "no" }),
  call("sources_of", {}),

  call("pick_version", { purl: "node", as_of: day }),
  call("pick_version", { purl: "node", as_of: day, lts_only: true }),
  call("pick_version", { purl: "pkg:pypi/django" }),
  call("pick_version", { purl: "pkg:npm/left-pad", as_of: day }),
  call("pick_version", { purl: "node", as_of: null }),
  call("pick_version", { purl: "node", as_of: "no" }),
  call("pick_version", { purl: "node", lts_only: 1 }),
  call("pick_version", { purl: "no-such-product", as_of: day }),
  call("pick_version", {}),

  call("predict_eol", { purl: "pkg:generic/golang", version: "1.26.0" }),
  call("predict_eol", { purl: "pkg:generic/nodejs", version: " 26.0.0 " }),
  call("predict_eol", { purl: "pkg:npm/left-pad", version: "1.0.0" }),
  call("predict_eol", { purl: "pkg:", version: "1" }),
  call("predict_eol", { purl: "pkg:generic/golang" }),
  call("predict_eol", {}),

  call("upcoming", { within: "10y", as_of: day }),
  call("upcoming", { within: "60d", ecosystem: "runtime", as_of: "2022-01-01" }),
  call("upcoming", { purl: "pkg:generic/nodejs", within: "10y", asOf: "2022-01-01", ecosystem: "" }),
  call("upcoming", {}),
  call("upcoming", { within: "", purl: "", ecosystem: "nope", as_of: day }),
  call("upcoming", { within: "soon" }),
  call("upcoming", { purl: "pkg:" }),
  call("upcoming", { as_of: "no" }),

  call("timeline", { purl: "pkg:generic/nodejs", version: "18.0.0", as_of: day }),
  call("timeline", { purl: "node", version: "16.0.0", asOf: day }),
  call("timeline", { purl: "pkg:npm/request", version: "2.88.2" }),
  call("timeline", { purl: "pkg:", version: "1" }),
  call("timeline", { purl: "node" }),
  call("timeline", { version: "1", as_of: "no" }),
  call("timeline", { purl: "node", version: "1", as_of: "no" }),

  call("first_clean_version", {}),
  call("first_clean_version", { purl: "pkg:npm/express" }),
  call("first_clean_version", { purl: "pkg:npm/express", dependency: "pkg:npm/qs" }),
  call("first_clean_version", { purl: "pkg:npm/express", dependency: "pkg:npm/qs", graph: "missing.idx" }),
  call("first_clean_version", { purl: "pkg:npm/express", dependency: "pkg:npm/qs", graph: "not-a-graph.idx" }),

  ...[{ as_of: "2026-01-01" }, { asOf: " 2024-01-01 " }, {}, { as_of: "2020-01-01" }, { as_of: "no" }].map((when) =>
    call("first_clean_version", { purl: "pkg:npm/root", dependency: "pkg:npm/old", graph: "history.idx", ...when }),
  ),
  call("first_clean_version", {
    purl: " pkg:npm/root ",
    dependency: "pkg:npm/never",
    graph: "history.idx",
    pythonEnvironment: { python_version: "3.13", extra: 1 },
  }),

  read("ebb://upcoming?asOf=2022-01-01"),
  read("ebb://upcoming?asOf=2022-01-01&within=1y&ecosystem=runtime#part"),
  read("ebb://upcoming?asOf=2022%2D01%2D01&within=&within=5d&ecosystem=a+b"),
  read("ebb://upcoming"),
  read("ebb://upcoming?asOf=no"),
  read("ebb://upcoming?within=soon"),
  read("ebb://upcoming#part"),
  ...[...(await resourceUris())].filter((uri) => uri.startsWith("ebb://cutoff/")).flatMap((uri) => [read(uri), read(`${uri}?x=1`)]),
];

async function resourceUris() {
  const reply = await new McpServer().handleMessage({ jsonrpc: "2.0", id: 1, method: "resources/list" });
  return reply.result.resources.map(({ uri }) => uri);
}

let state = Number(options.seed);
const random = (count) => (state = (state * 48271) % 2147483647) % count;
if (options.full && Number(options.fuzz) > 0) {
  const rules = BUNDLED_ECOSYSTEMS.flatMap((ecosystem) => loadDataFileSync(`registry/${ecosystem}.json`).rules);
  for (let i = 0; i < Number(options.fuzz); i++) {
    const rule = rules[random(rules.length)];
    const version = /\d+(\.\d+)*/.exec(rule.vers.split("/")[1] ?? "")?.[0] ?? "1.0.0";
    const target = { purl: rule.purl, version };
    const when = { as_of: `20${19 + random(10)}-0${1 + random(9)}-15` };
    requests.push(
      call("check", { ...target, ...when }),
      call("check", target),
      call("check_all", { items: [target], ...when }),
      call("replacement_for", target),
      call("sources_of", { ruleId: rule.id }),
      call("timeline", { ...target, ...when }),
      call("pick_version", { purl: rule.purl, ...when }),
      call("predict_eol", target),
      call("upcoming", { purl: rule.purl, within: "5y", ...when }),
    );
  }
}

const input = new PassThrough();
const output = new PassThrough().setEncoding("utf8");
const server = new McpServer();
// The first tool call loads its modules, so a reply can come well after its line.
let pending = [];
const handle = server.handleMessage.bind(server);
server.handleMessage = (parsed) => {
  const reply = handle(parsed);
  pending.push(reply);
  return reply;
};
listenStdio(server, { input, output });
const turn = () => new Promise((done) => setImmediate(done));

// Each line is written alone and answered before the next, so the order is the order of the requests.
const session = [];
for (const request of requests) {
  pending = [];
  input.write(`${request}\n`);
  await turn();
  await Promise.all(pending);
  await turn();
  session.push([request, (output.read() ?? "").split("\n").filter(Boolean)]);
}

// The replay masks this date where the replies state the run date.
const header = options.full ? {} : { recordedOn: new Date().toISOString().slice(0, 10), fixtures };
const lines = [{ ...header, files, binary }, ...session].map((entry) => JSON.stringify(entry));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${lines.join("\n")}\n`);

if (!options.full) {
  const listing = new McpServer();
  const ask = async (method) => (await listing.handleMessage({ jsonrpc: "2.0", id: 1, method })).result;
  const definitions = { ...(await ask("tools/list")), ...(await ask("resources/list")) };
  writeFileSync(join(root, "crates/ebb/src/mcp/definitions.json"), `${JSON.stringify(definitions)}\n`);
}
console.log(`${session.length} requests in ${out}`);
