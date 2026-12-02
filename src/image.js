// Grayscale image planes {w, h, px: Uint8Array} — the same luminance fusion-metrics scores — plus I/O and samples.
export const MAX_SIDE = 512;
export const plane = (w, h, px = new Uint8Array(w * h)) => ({ w, h, px });

export function toGray(imgData) {                  // MATLAB rgb2gray weights, rounded like im2uint8
  const { width: w, height: h, data } = imgData, p = plane(w, h);
  for (let i = 0, j = 0; i < p.px.length; i++, j += 4)
    p.px[i] = Math.round(0.298936021293775 * data[j] + 0.587043074451121 * data[j + 1] + 0.114020904255103 * data[j + 2]);
  return p;
}

export function fromSource(src, w, h) {            // any drawable → gray plane of size w×h
  const c = new OffscreenCanvas(w, h), ctx = c.getContext("2d");
  ctx.drawImage(src, 0, 0, w, h);
  return toGray(ctx.getImageData(0, 0, w, h));
}

export const fit = (w, h, max = MAX_SIDE) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };

export async function fromBlob(blob) {
  const bmp = await createImageBitmap(blob), [w, h] = fit(bmp.width, bmp.height);
  return fromSource(bmp, w, h);
}

export function toImageData(p) {
  const img = new ImageData(p.w, p.h);
  for (let i = 0, j = 0; i < p.px.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = p.px[i]; img.data[j + 3] = 255; }
  return img;
}

export function drawTo(canvas, p) {
  canvas.width = p.w; canvas.height = p.h;
  canvas.getContext("2d").putImageData(toImageData(p), 0, 0);
}

export function resizeTo(p, w, h) {                 // bilinear via canvas; no-op when already that size
  if (p.w === w && p.h === h) return p;
  const c = new OffscreenCanvas(p.w, p.h);
  c.getContext("2d").putImageData(toImageData(p), 0, 0);
  return fromSource(c, w, h);
}

export function boxBlur(p, r) {                    // 3 box passes ≈ Gaussian; separable, O(1) per pixel
  let a = Float32Array.from(p.px), b = new Float32Array(a.length);
  const { w, h } = p, pass = (src, dst, horiz) => {
    const n = horiz ? w : h, m = horiz ? h : w, step = horiz ? 1 : w, line = horiz ? w : 1;
    for (let l = 0; l < m; l++) {
      const o = l * line; let acc = 0;
      for (let k = -r; k <= r; k++) acc += src[o + Math.min(n - 1, Math.max(0, k)) * step];
      for (let i = 0; i < n; i++) {
        dst[o + i * step] = acc / (2 * r + 1);
        acc += src[o + Math.min(n - 1, i + r + 1) * step] - src[o + Math.max(0, i - r) * step];
      }
    }
  };
  for (let t = 0; t < 3; t++) { pass(a, b, true); pass(b, a, false); }
  return plane(w, h, Uint8Array.from(a, v => Math.round(v)));
}

// ---------- built-in samples (drawn here, no external images) ----------
function scene(n = 384) {
  const c = new OffscreenCanvas(n, n), g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, n, n); grad.addColorStop(0, "#2b3440"); grad.addColorStop(1, "#c9d3dc");
  g.fillStyle = grad; g.fillRect(0, 0, n, n);
  g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1;
  for (let i = 16; i < n; i += 24) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, n); g.moveTo(0, i); g.lineTo(n, i); g.stroke(); }
  for (const [col, x, y, r] of [["#f3c969", 90, 110, 52], ["#d97757", 280, 120, 40], ["#6ee7b7", 120, 280, 34], ["#7dd3fc", 290, 285, 58]]) {
    g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = "#111"; g.fillRect(x - r / 2, y - 3, r, 6);
  }
  g.fillStyle = "#0b0d12"; g.font = "bold 44px system-ui, sans-serif"; g.textAlign = "center"; g.fillText("FUSION", n / 2, n / 2 + 14);
  g.font = "13px ui-monospace, monospace"; g.fillText("the quick brown fox · 0123456789", n / 2, n / 2 + 44);
  return fromSource(c, n, n);
}

let cache = null;
export function samples() {
  if (cache) return cache;
  const base = scene(), soft = boxBlur(base, 4), blurry = boxBlur(base, 7), half = base.w / 2;
  const focusA = plane(base.w, base.h), focusB = plane(base.w, base.h), scanB = plane(base.w, base.h);
  for (let y = 0; y < base.h; y++) for (let x = 0; x < base.w; x++) {
    const i = y * base.w + x, left = x < half;
    focusA.px[i] = left ? base.px[i] : soft.px[i];
    focusB.px[i] = left ? soft.px[i] : base.px[i];
  }
  for (let i = 0; i < scanB.px.length; i++) scanB.px[i] = Math.round(255 * (blurry.px[i] / 255) ** 2.2);
  return (cache = {
    "focus-left": { label: "Multi-focus · sharp left", plane: focusA },
    "focus-right": { label: "Multi-focus · sharp right", plane: focusB },
    "scan-sharp": { label: "Scan pair · sharp structure", plane: base },
    "scan-blurry": { label: "Scan pair · blurry hot spots", plane: scanB },
  });
}
