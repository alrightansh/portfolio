// Main-thread side of unpack-worker.js: one shared worker, a promise per request.
let worker = null, seq = 0;
const waiting = new Map();
function call(msg) {
  if (!worker) {
    worker = new Worker(new URL("./unpack-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const p = waiting.get(data.id); waiting.delete(data.id);
      if (data.error) p.reject(new Error(data.error)); else p.resolve(data.result);
    };
  }
  return new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); worker.postMessage({ id, ...msg }); });
}
export const unpackPoints = (url, n) => call({ url, kind: "points", n });
export const unpackDem = (url, w, h) => call({ url, kind: "dem", w, h });
