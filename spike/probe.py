# Same test triple in the browser (Pyodide) and natively: deterministic patterns, no RNG.
import time, json, numpy as np
import fusion_metrics as fm

def triple(n=256):
    y, x = np.mgrid[0:n, 0:n].astype(float)
    A = 127.5 + 100 * np.sin(x / 9.0) * np.cos(y / 13.0)                      # fine texture
    B = 127.5 + 110 * np.exp(-((x - 0.6 * n) ** 2 + (y - 0.4 * n) ** 2) / (2 * (n / 6) ** 2)) - 40 * (x > 0.7 * n)
    A, B = np.round(A).clip(0, 255), np.round(B).clip(0, 255)
    return A, B, np.round((A + B) / 2)

def run():
    A, B, F = triple()
    out = {"version": fm.__version__, "n_metrics": len(fm.METRICS)}
    t = time.perf_counter(); ivif = fm.evaluate(A, B, F, "ivif"); out["ivif_s"] = time.perf_counter() - t
    t = time.perf_counter(); allm = fm.evaluate(A, B, F, "all"); out["all_s"] = time.perf_counter() - t
    out["ivif"] = {k: float(v) for k, v in ivif.items()}
    out["all"] = {k: float(v) for k, v in allm.items()}
    return out

if __name__ == "__main__":
    print(json.dumps(run()))
