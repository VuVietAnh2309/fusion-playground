// Scoring worker: runs the real fusion-metrics Python package in Pyodide, off the UI thread.
importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.2/full/pyodide.js");

const t0 = performance.now();
const ready = (async () => {
  postMessage({ type: "progress", text: "Loading Python (Pyodide)…" });
  const py = await loadPyodide();
  postMessage({ type: "progress", text: "Loading numpy, scipy, OpenCV (first time ~30 MB, then cached)…" });
  await py.loadPackage(["numpy", "scipy", "opencv-python", "micropip"]);
  postMessage({ type: "progress", text: "Installing fusion-metrics…" });
  // 1.4.2+: the histogram metrics run on 32-bit WebAssembly (np.intp fix); 1.5.0: WLC, DIRECTION
  await py.pyimport("micropip").install("fusion-metrics==1.5.0", { deps: false });
  py.runPython(`
import numpy as np
import fusion_metrics as fm
def score(a, b, f, w, h, preset):
    shape = (h, w)
    # uint8, exactly what fm.read_gray / the CLI hand over for PNG files: some metrics (e.g. Q_UIQI) follow
    # MATLAB's uint8 arithmetic and score differently on double inputs.
    A, B, F = (np.asarray(x.to_py(), dtype=np.uint8).reshape(shape) for x in (a, b, f))
    return {k: float(v) for k, v in fm.evaluate(A, B, F, preset).items()}
`);
  const meta = py.runPython("import json; json.dumps({'direction': fm.DIRECTION, 'experimental': sorted(fm.EXPERIMENTAL)})");
  postMessage({ type: "ready", version: py.runPython("fm.__version__"), meta: JSON.parse(meta), ms: performance.now() - t0 });
  return py;
})().catch(e => { postMessage({ type: "error", text: "Could not load fusion-metrics: " + e }); throw e; });

onmessage = async ({ data }) => {
  if (data.type !== "score") return;
  try {
    const py = await ready, t = performance.now();
    const res = py.globals.get("score")(data.A, data.B, data.F, data.w, data.h, data.preset);
    const scores = res.toJs({ dict_converter: Object.fromEntries }); res.destroy();
    postMessage({ type: "scores", id: data.id, scores, ms: performance.now() - t });
  } catch (e) { postMessage({ type: "error", id: data.id, text: "Scoring failed: " + e }); }
};
