// Entry for pages and bundlers that copy ebb.wasm beside the script.
import { init } from "./ebb.js";

await init(new URL("./ebb.wasm", import.meta.url));

export { check, checkAll, rulesFor } from "./ebb.js";
