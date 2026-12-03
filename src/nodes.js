// Node types. Wire types: "image" (gray plane) and "scores" (metric → value).
// Each type also carries UI metadata: icon (inline SVG), color, desc (node picker), subtitle(params) (under the node).
import { fromBlob, plane, resizeTo, samples } from "./image.js";
import { score } from "./scorer.js";
import { laplacian, haar, gff, pca } from "./fusion.js";

const pair = (a, b) => [a, resizeTo(b, a.w, a.h)];          // fusion rules need equal sizes: B follows A
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
// node icons: filled, multi-colour (shown large on the node face)
const fill = d => `<svg viewBox="0 0 48 48">${d}</svg>`;
export const ICONS = {
  image: fill(`<rect x="5" y="9" width="38" height="30" rx="5" fill="#3b82f6"/><rect x="8" y="12" width="32" height="24" rx="3" fill="#0f1b33"/>
    <circle cx="18" cy="19" r="3.6" fill="#fbbf24"/><path d="M8 33.5 18.5 24l6 5.5 5.5-4.5L40 33v.5a2.5 2.5 0 0 1-2.5 2.5h-27A2.5 2.5 0 0 1 8 33.5z" fill="#34d399"/>`),
  average: fill(`<circle cx="18.5" cy="24" r="12" fill="#22d3ee" fill-opacity=".9"/><circle cx="29.5" cy="24" r="12" fill="#e879f9" fill-opacity=".9"/>
    <path d="M24 13.6a12 12 0 0 1 0 20.8 12 12 0 0 1 0-20.8z" fill="#f8fafc"/>`),
  max: fill(`<rect x="8" y="27" width="7" height="12" rx="1.5" fill="#64748b"/><rect x="20.5" y="15" width="7" height="24" rx="1.5" fill="#f59e0b"/>
    <rect x="33" y="22" width="7" height="17" rx="1.5" fill="#64748b"/><path d="m24 6 5 6h-10z" fill="#f59e0b"/>`),
  laplacian: fill(`<rect x="6" y="33" width="36" height="7" rx="1.5" fill="#38bdf8"/><rect x="11" y="24" width="26" height="7" rx="1.5" fill="#818cf8"/>
    <rect x="16" y="15" width="16" height="7" rx="1.5" fill="#c084fc"/><rect x="21" y="7" width="6" height="6" rx="1.5" fill="#f472b6"/>`),
  haar: fill(`<rect x="6" y="6" width="17" height="17" rx="2" fill="#fbbf24"/><rect x="25" y="6" width="17" height="17" rx="2" fill="#34d399" fill-opacity=".85"/>
    <rect x="6" y="25" width="17" height="17" rx="2" fill="#60a5fa" fill-opacity=".85"/><rect x="25" y="25" width="8" height="8" rx="1.5" fill="#f472b6"/>
    <rect x="34" y="25" width="8" height="8" rx="1.5" fill="#a78bfa"/><rect x="25" y="34" width="8" height="8" rx="1.5" fill="#a78bfa"/><rect x="34" y="34" width="8" height="8" rx="1.5" fill="#f472b6"/>`),
  gff: fill(`<path d="M6 9h36L28 26v12l-8 4V26z" fill="#2dd4bf"/><path d="M6 9h36l-4 5H10z" fill="#99f6e4"/><circle cx="37" cy="36" r="6" fill="#fbbf24"/>`),
  pca: fill(`<path d="M8 40V8M8 40h32" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="16" cy="32" r="2.6" fill="#60a5fa"/><circle cx="21" cy="26" r="2.6" fill="#60a5fa"/><circle cx="26" cy="27" r="2.6" fill="#60a5fa"/>
    <circle cx="29" cy="20" r="2.6" fill="#60a5fa"/><circle cx="34" cy="16" r="2.6" fill="#60a5fa"/><path d="M12 36 39 11" stroke="#f59e0b" stroke-width="3" stroke-linecap="round"/><path d="m40 10-7 1.5 5.5 5z" fill="#f59e0b"/>`),
  metrics: fill(`<rect x="7" y="25" width="7" height="14" rx="1.5" fill="#a78bfa"/><rect x="17.5" y="17" width="7" height="22" rx="1.5" fill="#2dd4bf"/>
    <rect x="28" y="21" width="7" height="18" rx="1.5" fill="#f472b6"/><rect x="38.5" y="11" width="3.5" height="28" rx="1.5" fill="#fbbf24"/><path d="M6 41.5h36" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>`),
};
// UI icons (same stroke style)
export const UI = {
  plus: svg('<path d="M12 5v14M5 12h14"/>'), gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), zin: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M11 8.5v5M8.5 11h5"/>'),
  zout: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2M8.5 11h5"/>'), tidy: svg('<rect x="3.5" y="4" width="6" height="5" rx="1"/><rect x="3.5" y="15" width="6" height="5" rx="1"/><rect x="14.5" y="9.5" width="6" height="5" rx="1"/><path d="M9.5 6.5h2a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-2M13 12h1.5"/>'),
  back: svg('<path d="M19 12H5M11 18l-6-6 6-6"/>'), close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3 1.5 21h21z"/><path d="M12 10v5M12 17.6v.1" stroke="#1a1a1a" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  logo: svg('<rect x="3.5" y="3.5" width="11" height="11" rx="2"/><rect x="9.5" y="9.5" width="11" height="11" rx="2"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
};

export const TYPES = {
  image: {
    title: "Image", group: "Input", color: "#6ea8fe", icon: ICONS.image,
    desc: "A source image: a built-in sample, a file you drop, or a URL. Converted to grayscale like MATLAB's rgb2gray.",
    inputs: [], outputs: [{ name: "image", type: "image" }],
    params: [{ key: "source", label: "Source", value: "focus-left", kind: "select",
               options: () => [...Object.entries(samples()).map(([k, v]) => [k, v.label]), ["file", "Your file"], ["url", "From URL"]] },
             { key: "url", label: "URL", value: "", kind: "text", when: p => p.source === "url", placeholder: "https://… or local/…" }],
    subtitle: (p, node) => p.source === "file" ? (node?.data?.fileName ?? "your file") : p.source === "url" ? (p.url.split("/").pop() || "URL") : samples()[p.source]?.label.split(" · ").pop(),
    async run(_, p, node) {
      if (p.source === "file") { if (!node.data.plane) throw new Error("Drop an image here or pick a file"); return { image: node.data.plane }; }
      if (p.source === "url") {
        if (!p.url) throw new Error("Enter a URL");
        if (node.data.url !== p.url) {
          const r = await fetch(p.url);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          node.data.urlPlane = await fromBlob(await r.blob()); node.data.url = p.url;
        }
        return { image: node.data.urlPlane };
      }
      return { image: samples()[p.source].plane };
    },
  },

  average: {
    title: "Weighted average", group: "Fusion", color: "#5eead4", icon: ICONS.average,
    desc: "F = w·A + (1−w)·B per pixel. The simplest baseline: keeps both sources but lowers contrast.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [{ key: "w", label: "Weight of A", value: 0.5, kind: "range", min: 0, max: 1, step: 0.01, hint: "0 = only B, 1 = only A" }],
    subtitle: p => `w = ${(+p.w).toFixed(2)}`,
    run({ A, B }, { w }) {
      const [a, b] = pair(A, B), F = plane(a.w, a.h);
      for (let i = 0; i < F.px.length; i++) F.px[i] = Math.round(w * a.px[i] + (1 - w) * b.px[i]);
      return { fused: F };
    },
  },

  max: {
    title: "Maximum", group: "Fusion", color: "#5eead4", icon: ICONS.max,
    desc: "F = max(A, B) per pixel. Keeps the brighter source everywhere: bright structures survive, dark detail is lost.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [],
    subtitle: () => "max(A, B)",
    run({ A, B }) {
      const [a, b] = pair(A, B), F = plane(a.w, a.h);
      for (let i = 0; i < F.px.length; i++) F.px[i] = a.px[i] > b.px[i] ? a.px[i] : b.px[i];
      return { fused: F };
    },
  },

  laplacian: {
    title: "Laplacian pyramid", group: "Fusion", color: "#5eead4", icon: ICONS.laplacian,
    desc: "Burt & Adelson: split each image into band-pass levels, keep the stronger detail at every pixel and level, average the coarse base. Good default for multi-focus.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [{ key: "levels", label: "Levels", value: 4, kind: "range", min: 1, max: 6, step: 1, hint: "more levels = coarser base, larger structures chosen by detail" }],
    subtitle: p => `${p.levels} levels`,
    run({ A, B }, { levels }) { const [a, b] = pair(A, B); return { fused: laplacian(a, b, { levels: +levels }) }; },
  },

  haar: {
    title: "Haar wavelet", group: "Fusion", color: "#5eead4", icon: ICONS.haar,
    desc: "2-D Haar DWT: average the approximation band, keep the larger-magnitude detail coefficient. Fast, but blocky near edges compared with the pyramid.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [{ key: "levels", label: "Levels", value: 3, kind: "range", min: 1, max: 6, step: 1 }],
    subtitle: p => `${p.levels} levels`,
    run({ A, B }, { levels }) { const [a, b] = pair(A, B); return { fused: haar(a, b, { levels: +levels }) }; },
  },

  gff: {
    title: "Guided filter (GFF)", group: "Fusion", color: "#5eead4", icon: ICONS.gff,
    desc: "Li, Kang & Hu (2013): base/detail split, saliency from |Laplacian|, weight maps refined by a guided filter so they follow the image edges. Defaults are the paper's.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [{ key: "r1", label: "Base radius r₁", value: 45, kind: "range", min: 5, max: 60, step: 1 },
             { key: "eps1", label: "Base ε₁", value: 0.3, kind: "range", min: 0.01, max: 1, step: 0.01 },
             { key: "r2", label: "Detail radius r₂", value: 7, kind: "range", min: 1, max: 20, step: 1 }],
    subtitle: p => `r₁ ${p.r1} · ε₁ ${(+p.eps1).toFixed(2)} · r₂ ${p.r2}`,
    run({ A, B }, { r1, eps1, r2 }) { const [a, b] = pair(A, B); return { fused: gff(a, b, { r1: +r1, eps1: +eps1, r2: +r2 }) }; },
  },

  pca: {
    title: "PCA weights", group: "Fusion", color: "#5eead4", icon: ICONS.pca,
    desc: "Weights from the first principal component of the two images: the source with more variance gets more weight. A global weighted average, no spatial adaptivity.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }], outputs: [{ name: "fused", type: "image" }],
    params: [],
    subtitle: (p, node) => node?.data?.weights ? `wA ${node.data.weights[0].toFixed(2)} · wB ${node.data.weights[1].toFixed(2)}` : "weights from PCA",
    run({ A, B }, _, node) { const [a, b] = pair(A, B), r = pca(a, b); node.data.weights = r.weights; return { fused: r.fused }; },
  },

  metrics: {
    title: "Metrics", group: "Evaluate", color: "#c4a5fb", icon: ICONS.metrics, debounce: 400,
    desc: "Scores the fused image against both sources with fusion-metrics (36 metrics, verified against reference MATLAB code), in your browser.",
    inputs: [{ name: "A", type: "image" }, { name: "B", type: "image" }, { name: "fused", type: "image" }],
    outputs: [{ name: "scores", type: "scores" }],
    params: [{ key: "preset", label: "Metrics", value: "ivif", kind: "select",
               options: () => [["ivif", "8 common (ivif) · ~0.5 s"], ["all", "All 36 · ~5 s"]] }],
    subtitle: (p, node) => node?.data?.headline ?? (p.preset === "all" ? "all 36 metrics" : "8 common metrics"),
    async run({ A, B, fused }, { preset }) {
      const [a, b] = pair(A, B), f = resizeTo(fused, a.w, a.h);
      return { scores: await score(a, b, f, preset) };
    },
  },
};

// starting graphs (positions on a 20 px grid; nodes are 120 px squares, columns 280 px apart); ?a=…&b=… turn the two Image nodes into URL sources
export function template(name, urls = {}) {
  const img = (id, source, y, url) => ({ id, type: "image", params: url ? { source: "url", url } : { source }, pos: { x: 60, y } });
  const T = {
    compare: {
      nodes: [img("n1", "focus-left", 60, urls.a), img("n2", "focus-right", 300, urls.b),
        { id: "n3", type: "average", params: {}, pos: { x: 340, y: 60 } },
        { id: "n4", type: "max", params: {}, pos: { x: 340, y: 300 } },
        { id: "n5", type: "metrics", params: {}, pos: { x: 620, y: 60 } },
        { id: "n6", type: "metrics", params: {}, pos: { x: 620, y: 300 } }],
      edges: [["n1", "image", "n3", "A"], ["n2", "image", "n3", "B"], ["n1", "image", "n4", "A"], ["n2", "image", "n4", "B"],
              ["n1", "image", "n5", "A"], ["n2", "image", "n5", "B"], ["n3", "fused", "n5", "fused"],
              ["n1", "image", "n6", "A"], ["n2", "image", "n6", "B"], ["n4", "fused", "n6", "fused"]],
    },
    classic: {
      nodes: [img("n1", "focus-left", 180, urls.a), img("n2", "focus-right", 460, urls.b),
        ...["laplacian", "haar", "gff", "pca"].map((type, k) => ({ id: `n${3 + k}`, type, params: {}, pos: { x: 340, y: 20 + 200 * k } })),
        ...[0, 1, 2, 3].map(k => ({ id: `n${7 + k}`, type: "metrics", params: {}, pos: { x: 620, y: 20 + 200 * k } }))],
      edges: [3, 4, 5, 6].flatMap(k => [["n1", "image", `n${k}`, "A"], ["n2", "image", `n${k}`, "B"],
              ["n1", "image", `n${k + 4}`, "A"], ["n2", "image", `n${k + 4}`, "B"], [`n${k}`, "fused", `n${k + 4}`, "fused"]]),
    },
    average: {
      nodes: [img("n1", "focus-left", 60, urls.a), img("n2", "focus-right", 300, urls.b),
        { id: "n3", type: "average", params: {}, pos: { x: 340, y: 180 } }, { id: "n4", type: "metrics", params: {}, pos: { x: 620, y: 180 } }],
      edges: [["n1", "image", "n3", "A"], ["n2", "image", "n3", "B"],
              ["n1", "image", "n4", "A"], ["n2", "image", "n4", "B"], ["n3", "fused", "n4", "fused"]],
    },
  };
  const t = T[name];
  return { nodes: t.nodes, edges: t.edges.map(([from, out, to, inp]) => ({ from, out, to, in: inp })) };
}
export const TEMPLATES = [["compare", "Compare average vs maximum"], ["classic", "Four classic methods"], ["average", "Weighted average"]];
