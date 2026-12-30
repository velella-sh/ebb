// Thin glue over ebb.wasm: JSON in, JSON out.
let wasm;

/** Instantiates from a compiled module or its bytes, without awaiting. Workers import a `.wasm` as a module. */
export function initSync(source) {
  const module = source instanceof WebAssembly.Module ? source : new WebAssembly.Module(source);
  wasm = new WebAssembly.Instance(module, {}).exports;
}

/** Instantiates from a URL or a `Response`, for pages, where large modules cannot compile synchronously. */
export async function init(source) {
  const response = source instanceof Response ? source : await fetch(source);
  if (!response.ok) throw new Error(`Could not load ebb.wasm: HTTP ${response.status}`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  wasm = instance.exports;
}

function call(fn, args) {
  if (!wasm) throw new Error("Ebb is not initialised: await init() or call initSync() first.");
  const request = new TextEncoder().encode(JSON.stringify({ fn, args }));
  const input = wasm.ebb_alloc(request.length);
  new Uint8Array(wasm.memory.buffer, input, request.length).set(request);
  const packed = wasm.ebb_call(input, request.length);
  const pointer = Number(packed >> 32n);
  const length = Number(packed & 0xffffffffn);
  const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, pointer, length)));
  wasm.ebb_free(pointer, length);
  if (answer.error) throw Object.assign(new Error(answer.error.message), { code: answer.error.code });
  return answer.ok;
}

export const check = (purlOrName, version, options) => call("check", [purlOrName, version, options]);
export const checkAll = (items, options) => call("checkAll", [Array.from(items), options]);
export const rulesFor = (purl, options) => call("rulesFor", [purl, options]);
