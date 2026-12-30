// Entry for Workers, where the bundler hands over a compiled module.
import module from "./ebb.wasm";
import { initSync } from "./ebb.js";

initSync(module);

export { check, checkAll, rulesFor } from "./ebb.js";
