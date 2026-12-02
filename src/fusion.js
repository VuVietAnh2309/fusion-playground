// Classic two-source fusion methods on gray planes {w, h, px: Uint8Array}. Pure numeric code (no DOM) so the tests can
// run them under Node. Internally everything is Float32Array in the 0..255 range; outputs are rounded and clamped.
//
//   laplacian(A, B, {levels})          Burt & Adelson pyramid: average the base, keep the larger |detail| per pixel
//   haar(A, B, {levels})               2-D Haar DWT: average the approximation, keep the larger |detail| coefficient
//   gff(A, B, {r1, eps1, r2, eps2})    Guided filtering fusion (Li, Kang & Hu, IEEE TIP 2013)
//   pca(A, B)                          weights from the first principal component of the two images

const f32 = p => Float32Array.from(p.px);
const toPlane = (w, h, a) => ({ w, h, px: Uint8Array.from(a, v => Math.max(0, Math.min(255, Math.round(v)))) });
const sameSize = (A, B) => { if (A.w !== B.w || A.h !== B.h) throw new Error(`size mismatch: ${A.w}×${A.h} vs ${B.w}×${B.h}`); };
const clampi = (i, n) => (i < 0 ? 0 : i >= n ? n - 1 : i);

// ---------------------------------------------------------------- shared filters
// separable 1-D kernel with replicated borders
function sepFilter(a, w, h, k) {
  const r = (k.length - 1) / 2, t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += k[j + r] * a[y * w + clampi(x + j, w)];
    t[y * w + x] = s;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += k[j + r] * t[clampi(y + j, h) * w + x];
    o[y * w + x] = s;
  }
  return o;
}

// mean over a (2r+1)² window clipped to the image (divides by the pixels actually inside, like He et al.'s boxfilter/N)
export function boxMean(a, w, h, r) {
  const W = w + 1, S = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += a[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + row; }
  }
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      o[y * w + x] = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
    }
  }
  return o;
}

// He, Sun & Tang guided filter: q = mean(a)·I + mean(b), a = cov(I,p)/(var(I)+eps), b = mean(p) − a·mean(I)
export function guidedFilter(I, p, w, h, r, eps) {
  const n = I.length, Ip = new Float32Array(n), II = new Float32Array(n);
  for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mI = boxMean(I, w, h, r), mp = boxMean(p, w, h, r), mIp = boxMean(Ip, w, h, r), mII = boxMean(II, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = (mIp[i] - mI[i] * mp[i]) / (mII[i] - mI[i] * mI[i] + eps);
    b[i] = mp[i] - a[i] * mI[i];
  }
  const ma = boxMean(a, w, h, r), mb = boxMean(b, w, h, r), q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}

const gaussKernel = (r, sigma) => { const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))); const s = k.reduce((x, y) => x + y); return k.map(v => v / s); };

// ---------------------------------------------------------------- Laplacian pyramid
const BURT = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16];

function reduce(g) {
  const b = sepFilter(g.a, g.w, g.h, BURT), w = Math.ceil(g.w / 2), h = Math.ceil(g.h / 2), a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = b[2 * y * g.w + 2 * x];
  return { w, h, a };
}

function expand(g, w, h) {                       // zero-insert, then the same kernel ×4 (×2 per axis)
  const z = new Float32Array(w * h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) z[2 * y * w + 2 * x] = 4 * g.a[y * g.w + x];
  return sepFilter(z, w, h, BURT);
}

export function maxLevels(w, h, min = 8) { let n = 0; while (Math.min(w, h) >> (n + 1) >= min) n++; return n; }

function pyramid(p, levels) {
  const G = [{ w: p.w, h: p.h, a: f32(p) }];
  for (let l = 0; l < levels; l++) G.push(reduce(G[l]));
  const L = G.slice(0, -1).map((g, l) => { const e = expand(G[l + 1], g.w, g.h); return { ...g, a: g.a.map((v, i) => v - e[i]) }; });
  return { L, base: G[levels] };
}

export function laplacian(A, B, { levels = 4 } = {}) {
  sameSize(A, B);
  levels = Math.max(1, Math.min(levels, maxLevels(A.w, A.h)));
  const pa = pyramid(A, levels), pb = pyramid(B, levels);
  let cur = { ...pa.base, a: pa.base.a.map((v, i) => (v + pb.base.a[i]) / 2) };
  for (let l = levels - 1; l >= 0; l--) {
    const la = pa.L[l], lb = pb.L[l], e = expand(cur, la.w, la.h);
    cur = { w: la.w, h: la.h, a: e.map((v, i) => v + (Math.abs(la.a[i]) >= Math.abs(lb.a[i]) ? la.a[i] : lb.a[i])) };
  }
  return toPlane(A.w, A.h, cur.a);
}

// ---------------------------------------------------------------- Haar wavelet
// One orthonormal 2-D Haar step on 2×2 blocks [a b; c d] → LL, LH, HL, HH. The 4×4 matrix is its own inverse.
const hadamard = (a, b, c, d) => [(a + b + c + d) / 2, (a - b + c - d) / 2, (a + b - c - d) / 2, (a - b - c + d) / 2];

function padTo(p, W, H) {                         // replicate the last row/column up to W×H
  const a = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = p.px[clampi(y, p.h) * p.w + clampi(x, p.w)];
  return a;
}

function dwt(a, w, h) {                           // → LL (w/2 × h/2) and the three detail bands
  const W = w / 2, H = h / 2, bands = [0, 1, 2, 3].map(() => new Float32Array(W * H));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = 2 * y * w + 2 * x, c = hadamard(a[i], a[i + 1], a[i + w], a[i + w + 1]);
    for (let k = 0; k < 4; k++) bands[k][y * W + x] = c[k];
  }
  return bands;
}

function idwt(bands, W, H) {
  const w = 2 * W, a = new Float32Array(w * 2 * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const j = y * W + x, [p, q, r, s] = hadamard(bands[0][j], bands[1][j], bands[2][j], bands[3][j]), i = 2 * y * w + 2 * x;
    a[i] = p; a[i + 1] = q; a[i + w] = r; a[i + w + 1] = s;
  }
  return a;
}

export function haar(A, B, { levels = 3 } = {}) {
  sameSize(A, B);
  levels = Math.max(1, Math.min(levels, maxLevels(A.w, A.h)));
  const m = 1 << levels, W = Math.ceil(A.w / m) * m, H = Math.ceil(A.h / m) * m;
  let a = padTo(A, W, H), b = padTo(B, W, H), w = W, h = H;
  const details = [];
  for (let l = 0; l < levels; l++) {
    const ba = dwt(a, w, h), bb = dwt(b, w, h);
    details.push([1, 2, 3].map(k => ba[k].map((v, i) => (Math.abs(v) >= Math.abs(bb[k][i]) ? v : bb[k][i]))));
    a = ba[0]; b = bb[0]; w /= 2; h /= 2;
  }
  let cur = a.map((v, i) => (v + b[i]) / 2);
  for (let l = levels - 1; l >= 0; l--) { cur = idwt([cur, ...details[l]], w, h); w *= 2; h *= 2; }
  const out = new Float32Array(A.w * A.h);
  for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) out[y * A.w + x] = cur[y * W + x];
  return toPlane(A.w, A.h, out);
}

// ---------------------------------------------------------------- Guided filtering fusion (GFF)
// Defaults from the paper: base = 31×31 mean, saliency = Gaussian(|Laplacian|, 11×11, σ=5),
// weight maps refined by guided filtering with (r1, ε1) = (45, 0.3) for the base and (r2, ε2) = (7, 1e-6) for the detail.
export function gff(A, B, { r1 = 45, eps1 = 0.3, r2 = 7, eps2 = 1e-6 } = {}) {
  sameSize(A, B);
  const { w, h } = A, n = w * h;
  const I = [A, B].map(p => Float32Array.from(p.px, v => v / 255));
  const base = I.map(a => boxMean(a, w, h, 15)), detail = I.map((a, k) => a.map((v, i) => v - base[k][i]));
  const G = gaussKernel(5, 5);
  const sal = I.map(a => {
    const l = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      l[y * w + x] = Math.abs(a[y * w + clampi(x - 1, w)] + a[y * w + clampi(x + 1, w)] + a[clampi(y - 1, h) * w + x] + a[clampi(y + 1, h) * w + x] - 4 * a[y * w + x]);
    return sepFilter(l, w, h, G);
  });
  const P = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) (sal[0][i] >= sal[1][i] ? P[0] : P[1])[i] = 1;
  const Wb = P.map((p, k) => guidedFilter(I[k], p, w, h, r1, eps1)), Wd = P.map((p, k) => guidedFilter(I[k], p, w, h, r2, eps2));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let b0 = Math.max(0, Wb[0][i]), b1 = Math.max(0, Wb[1][i]), d0 = Math.max(0, Wd[0][i]), d1 = Math.max(0, Wd[1][i]);
    const sb = b0 + b1 || 1, sd = d0 + d1 || 1;
    if (b0 + b1 === 0) b0 = b1 = 0.5; else { b0 /= sb; b1 /= sb; }
    if (d0 + d1 === 0) d0 = d1 = 0.5; else { d0 /= sd; d1 /= sd; }
    out[i] = 255 * (b0 * base[0][i] + b1 * base[1][i] + d0 * detail[0][i] + d1 * detail[1][i]);
  }
  return toPlane(w, h, out);
}

// ---------------------------------------------------------------- PCA
// Principal eigenvector of the 2×2 covariance of (A, B); the fused image is its normalized weighted sum.
export function pcaWeights(A, B) {
  sameSize(A, B);
  const n = A.px.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += A.px[i]; mb += B.px[i]; }
  ma /= n; mb /= n;
  let saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < n; i++) { const a = A.px[i] - ma, b = B.px[i] - mb; saa += a * a; sbb += b * b; sab += a * b; }
  // largest eigenvalue of [[saa, sab], [sab, sbb]] and its eigenvector
  const tr = saa + sbb, det = saa * sbb - sab * sab, lam = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det));
  let v = Math.abs(sab) > 1e-12 ? [sab, lam - saa] : saa >= sbb ? [1, 0] : [0, 1];
  v = v.map(Math.abs);
  const s = v[0] + v[1];
  return s ? [v[0] / s, v[1] / s] : [0.5, 0.5];
}

export function pca(A, B) {
  const [wa, wb] = pcaWeights(A, B), out = new Float32Array(A.px.length);
  for (let i = 0; i < out.length; i++) out[i] = wa * A.px[i] + wb * B.px[i];
  return { fused: toPlane(A.w, A.h, out), weights: [wa, wb] };
}
