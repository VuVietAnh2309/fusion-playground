# Fusion Playground

Build image-fusion pipelines from blocks in your browser, then score them with
[fusion-metrics](https://github.com/VuVietAnh2309/fusion-metrics). Nothing to install and nothing is uploaded: the
fusion runs in JavaScript and the 36 metrics run in Python compiled to WebAssembly
([Pyodide](https://pyodide.org)), both on your machine.

**Open it:** https://vuvietanh2309.github.io/fusion-playground/ ·
[four classic methods side by side](https://vuvietanh2309.github.io/fusion-playground/?t=classic)

![Four classic fusion methods scored side by side](docs/media/screenshot.png)

## What you can do

- **Wire a pipeline.** Drag nodes onto the canvas and connect them: images → a fusion method → Metrics. Change any
  parameter and only the affected part of the graph reruns.
- **Use your own images.** Drop a file on an Image node, or point it at a URL. Images are converted to grayscale with
  MATLAB's `rgb2gray` weights, the same luminance fusion-metrics scores.
- **Score in the browser.** The Metrics node runs fusion-metrics in a Web Worker: 8 common metrics in about 0.5 s, or
  all 36. Each score shows which way is better (↑ higher, ↓ lower, → 0 closest to zero), straight from
  `fm.DIRECTION`. The first load downloads Python, numpy, scipy and OpenCV (~30 MB); after that the browser caches them.

## Fusion methods

| Node | Method | Parameters |
|---|---|---|
| Weighted average | F = w·A + (1−w)·B | weight of A |
| Maximum | F = max(A, B) per pixel | — |
| Laplacian pyramid | Burt & Adelson pyramid; larger \|detail\| per level, averaged base | levels |
| Haar wavelet | 2-D Haar DWT; larger \|detail\| coefficient, averaged approximation | levels |
| Guided filter (GFF) | Li, Kang & Hu, *Image fusion with guided filtering*, IEEE TIP 2013 | r₁, ε₁, r₂ (paper defaults) |
| PCA weights | weights from the first principal component of the two images | — |

The built-in sample images are drawn in code (a multi-focus pair and a "scan" pair), so the page ships no third-party
or research data.

## Templates

| Link | Pipeline |
|---|---|
| [`?t=compare`](https://vuvietanh2309.github.io/fusion-playground/?t=compare) | average vs maximum |
| [`?t=classic`](https://vuvietanh2309.github.io/fusion-playground/?t=classic) | Laplacian, Haar, GFF and PCA, each scored |
| [`?t=average`](https://vuvietanh2309.github.io/fusion-playground/?t=average) | weighted average only |

`?a=<url>&b=<url>` loads two images of your own into the template (images must allow cross-origin requests).

## Run locally

```bash
python3 serve.py          # http://127.0.0.1:8790/  (no-cache static server)
npm test                  # engine + fusion method tests (Node ≥ 20, no dependencies)
```

Layout: `src/engine.js` (dataflow graph), `src/fusion.js` (fusion methods, DOM-free), `src/nodes.js` (node types and
templates), `src/editor.js` and `src/panels.js` (UI), `worker.js` (Pyodide + fusion-metrics).

## License

MIT
