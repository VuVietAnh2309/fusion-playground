// node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Graph } from "../src/engine.js";

// tiny number pipeline: src → add → mul, with a call counter per node type
function setup(extra = {}) {
  const calls = { src: 0, add: 0, mul: 0, slow: 0 };
  const types = {
    src: { inputs: [], outputs: [{ name: "v", type: "num" }], params: [{ key: "v", value: 1 }], run: (_, p) => (calls.src++, { v: p.v }) },
    add: { inputs: [{ name: "a", type: "num" }, { name: "b", type: "num" }], outputs: [{ name: "v", type: "num" }], params: [],
           run: i => (calls.add++, { v: i.a + i.b }) },
    mul: { inputs: [{ name: "a", type: "num" }], outputs: [{ name: "v", type: "num" }], params: [{ key: "k", value: 10 }],
           run: (i, p) => (calls.mul++, { v: i.a * p.k }) },
    slow: { inputs: [{ name: "a", type: "num" }], outputs: [{ name: "v", type: "num" }], params: [], debounce: 20,
            run: async i => { calls.slow++; await new Promise(r => setTimeout(r, 30)); return { v: -i.a }; } },
    txt: { inputs: [], outputs: [{ name: "s", type: "text" }], params: [], run: () => ({ s: "x" }) },
    ...extra,
  };
  const g = new Graph(types);
  const x = g.add("src", { v: 2 }), y = g.add("src", { v: 3 }), s = g.add("add"), m = g.add("mul");
  g.connect(x.id, "v", s.id, "a"); g.connect(y.id, "v", s.id, "b"); g.connect(s.id, "v", m.id, "a");
  return { g, calls, x, y, s, m };
}
const settle = g => g.schedule().then(() => new Promise(r => setTimeout(r, 0)));

test("runs in topological order and caches outputs", async () => {
  const { g, s, m } = setup();
  await settle(g);
  assert.equal(g.cache.get(s.id).v, 5);
  assert.equal(g.cache.get(m.id).v, 50);
  assert.deepEqual(g.order().slice(-2), [s.id, m.id]);
});

test("a param change reruns only that node and what is downstream", async () => {
  const { g, calls, m } = setup();
  await settle(g);
  const before = { ...calls };
  g.setParam(m.id, "k", 100);
  await settle(g);
  assert.equal(g.cache.get(m.id).v, 500);
  assert.equal(calls.src, before.src); assert.equal(calls.add, before.add);   // upstream untouched
  assert.equal(calls.mul, before.mul + 1);
});

test("changing an upstream source reruns the chain once", async () => {
  const { g, calls, x, m } = setup();
  await settle(g);
  const before = { ...calls };
  g.setParam(x.id, "v", 7); g.setParam(x.id, "v", 8);                      // two changes in one tick → one run
  await settle(g);
  assert.equal(g.cache.get(m.id).v, 110);
  assert.equal(calls.add, before.add + 1);
});

test("missing input leaves the node idle; connecting it runs it", async () => {
  const { g, m } = setup();
  const lone = g.add("mul");
  const events = [];
  g.on((ev, id, msg) => { if (id === lone.id) events.push([ev, msg]); });
  await settle(g);
  assert.equal(g.cache.get(lone.id), null);
  assert.match(events.find(e => e[0] === "idle")[1], /waiting for a/);
  g.connect(m.id, "v", lone.id, "a");
  await settle(g);
  assert.equal(g.cache.get(lone.id).v, 500);
});

test("rejects cycles, type mismatches and replaces a second wire into one input", async () => {
  const { g, x, y, s, m } = setup();
  assert.throws(() => g.connect(m.id, "v", s.id, "a"), /cycle/);
  const t = g.add("txt");
  assert.throws(() => g.connect(t.id, "s", m.id, "a"), /type mismatch/);
  g.connect(x.id, "v", s.id, "b");                                          // b was wired to y
  assert.equal(g.edges.filter(e => e.to === s.id && e.in === "b").length, 1);
  assert.equal(g.edges.find(e => e.to === s.id && e.in === "b").from, x.id);
  await settle(g);
  assert.equal(g.cache.get(s.id).v, 4);
  assert.ok(y);
});

test("removing a node clears its wires and re-evaluates downstream", async () => {
  const { g, x, s, m } = setup();
  await settle(g);
  g.remove(x.id);
  await settle(g);
  assert.equal(g.edges.some(e => e.from === x.id), false);
  assert.equal(g.cache.get(s.id), null);                                   // now missing input a
  assert.equal(g.cache.get(m.id), null);
});

test("a debounced slow node only runs for the latest value", async () => {
  const { g, calls, m } = setup();
  const sl = g.add("slow");
  g.connect(m.id, "v", sl.id, "a");
  await settle(g);
  for (const k of [1, 2, 3, 4]) { g.setParam(m.id, "k", k); await new Promise(r => setTimeout(r, 2)); }
  await new Promise(r => setTimeout(r, 120));
  assert.equal(g.cache.get(sl.id).v, -20);                                  // 5 * 4
  assert.ok(calls.slow <= 2, `slow ran ${calls.slow} times`);
});

test("toJSON / load round-trips a graph", async () => {
  const { g, m } = setup();
  await settle(g);
  const json = JSON.parse(JSON.stringify(g.toJSON()));
  const { g: h } = setup();
  h.load(json);
  await settle(h);
  assert.equal(h.cache.get(m.id).v, 50);
  assert.equal(h.edges.length, 3);
});
