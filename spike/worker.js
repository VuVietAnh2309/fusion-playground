// Phase-0 spike: load Pyodide + fusion-metrics in a worker, time every step, score a fixed test triple.
importScripts("https://cdn.jsdelivr.net/pyodide/v0.27.2/full/pyodide.js");
const T0 = performance.now(), lap = () => Math.round(performance.now() - T0);
(async () => {
  const steps = {};
  try {
    const py = await loadPyodide(); steps.pyodide_ms = lap();
    await py.loadPackage(["numpy", "scipy", "opencv-python", "micropip"]); steps.packages_ms = lap();
    await py.pyimport("micropip").install("fusion-metrics==1.4.1", { deps: false }); steps.fusion_metrics_ms = lap();
    const probe = await (await fetch("probe.py")).text();
    py.FS.writeFile("probe.py", probe);
    // SPIKE ONLY: wasm32 has 32-bit intp, and np.bincount refuses int64 input there. Shim it to find any further issues.
    if (new URLSearchParams(location.search).has("shim")) py.runPython(`
import numpy as np
_bc = np.bincount
np.bincount = lambda x, weights=None, minlength=0: _bc(np.asarray(x).astype(np.intp), weights, minlength)`);
    const out = JSON.parse(py.runPython("import sys; sys.path.insert(0, '.'); import probe, json; json.dumps(probe.run())"));
    steps.scored_ms = lap();
    postMessage({ ok: true, steps, out });
  } catch (e) { postMessage({ ok: false, steps, error: String(e) }); }
})();
