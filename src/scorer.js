// Talks to the Pyodide worker: one request at a time per call, matched by id.
const listeners = new Set();
let worker = null, seq = 0, ready = false;
const waiting = new Map();
export const scorerState = { text: "Loading Python + fusion-metrics…", ok: false };
// per metric: which value is better ("higher" | "lower" | "zero" | null) and which are experimental, from fusion-metrics itself
export const scorerMeta = { direction: {}, experimental: [] };

function start() {
  worker = new Worker(new URL("../worker.js?v=5", import.meta.url));
  worker.onmessage = ({ data }) => {
    if (data.type === "progress") set(data.text, false);
    else if (data.type === "ready") { ready = true; Object.assign(scorerMeta, data.meta || {}); set(`fusion-metrics ${data.version} ready (${(data.ms / 1000).toFixed(1)} s)`, true); }
    else if (data.type === "scores" || data.type === "error") {
      const w = waiting.get(data.id); waiting.delete(data.id);
      if (!w) return;
      data.type === "scores" ? w.resolve(data.scores) : w.reject(new Error(data.text));
    }
  };
}
function set(text, ok) { scorerState.text = text; scorerState.ok = ok; for (const fn of listeners) fn(scorerState); }
export const onScorer = fn => (listeners.add(fn), fn(scorerState));
export const scorerReady = () => ready;

export function score(A, B, F, preset) {
  if (!worker) start();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ type: "score", id, w: A.w, h: A.h, A: A.px, B: B.px, F: F.px, preset });
  });
}
export const warmUp = () => { if (!worker) start(); };
