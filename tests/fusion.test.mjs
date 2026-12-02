import { test } from "node:test";
import assert from "node:assert/strict";
import { laplacian, haar, gff, pca, pcaWeights, guidedFilter, boxMean, maxLevels } from "../src/fusion.js";

// deterministic textured plane, plus a blurred copy, to build a multi-focus pair without any canvas
function texture(w, h, seed = 1) {
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    px[y * w + x] = Math.max(0, Math.min(255, Math.round(128 + 70 * Math.sin(x / 3) * Math.cos(y / 4) + 40 * (rnd() - 0.5) + ((x >> 3) + (y >> 3)) % 2 * 30)));
  return { w, h, px };
}
const blur = p => ({ ...p, px: Uint8Array.from(boxMean(Float32Array.from(p.px), p.w, p.h, 3), Math.round) });
function focusPair(w = 96, h = 80) {
  const sharp = texture(w, h), soft = blur(sharp), A = { w, h, px: new Uint8Array(w * h) }, B = { w, h, px: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) { const left = i % w < w / 2; A.px[i] = left ? sharp.px[i] : soft.px[i]; B.px[i] = left ? soft.px[i] : sharp.px[i]; }
  return { sharp, A, B };
}
const maxDiff = (p, q) => p.px.reduce((m, v, i) => Math.max(m, Math.abs(v - q.px[i])), 0);
const mse = (p, q) => p.px.reduce((s, v, i) => s + (v - q.px[i]) ** 2, 0) / p.px.length;
const avg = (A, B) => ({ ...A, px: A.px.map((v, i) => Math.round((v + B.px[i]) / 2)) });

test("fusing an image with itself gives it back", () => {
  const P = texture(97, 61);                         // odd sizes on purpose
  assert.ok(maxDiff(laplacian(P, P, { levels: 4 }), P) <= 1);
  assert.ok(maxDiff(haar(P, P, { levels: 3 }), P) <= 1);
  assert.ok(maxDiff(gff(P, P), P) <= 1);
  assert.ok(maxDiff(pca(P, P).fused, P) <= 1);
});

test("output has the input size", () => {
  const { A, B } = focusPair(101, 67);
  for (const F of [laplacian(A, B), haar(A, B), gff(A, B), pca(A, B).fused]) assert.deepEqual([F.w, F.h, F.px.length], [101, 67, 101 * 67]);
});

test("multi-scale methods recover the all-in-focus image better than averaging", () => {
  const { sharp, A, B } = focusPair(), base = mse(avg(A, B), sharp);
  for (const [name, F] of [["laplacian", laplacian(A, B)], ["haar", haar(A, B)], ["gff", gff(A, B)]])
    assert.ok(mse(F, sharp) < 0.6 * base, `${name}: mse ${mse(F, sharp).toFixed(1)} vs average ${base.toFixed(1)}`);
});

test("levels are capped by the image size", () => {
  assert.equal(maxLevels(64, 64), 3);                // 64 → 32 → 16 → 8
  const { A, B } = focusPair(40, 40);
  assert.equal(laplacian(A, B, { levels: 9 }).w, 40);
  assert.equal(haar(A, B, { levels: 9 }).h, 40);
});

test("PCA weights", () => {
  const P = texture(50, 40), flat = { w: 50, h: 40, px: new Uint8Array(2000).fill(90) };
  assert.deepEqual(pcaWeights(P, P).map(v => +v.toFixed(6)), [0.5, 0.5]);
  assert.deepEqual(pcaWeights(P, flat), [1, 0]);     // no variance in B → all weight on A
  const [wa, wb] = pcaWeights(P, blur(P));
  assert.ok(wa > wb && Math.abs(wa + wb - 1) < 1e-9);
});

test("guided filter keeps a constant input and is edge-preserving", () => {
  const w = 40, h = 20, I = new Float32Array(w * h), p = new Float32Array(w * h).fill(0.7);
  for (let i = 0; i < I.length; i++) I[i] = i % w < 20 ? 0 : 1;
  assert.ok(guidedFilter(I, p, w, h, 4, 1e-3).every(v => Math.abs(v - 0.7) < 1e-4));
  const q = guidedFilter(I, I, w, h, 4, 1e-4);     // the guide is the step itself → the step survives
  assert.ok(q[5 * w + 18] < 0.05 && q[5 * w + 21] > 0.95);
});

test("size mismatch is an error", () => {
  assert.throws(() => laplacian(texture(10, 10), texture(12, 10)), /size mismatch/);
});
