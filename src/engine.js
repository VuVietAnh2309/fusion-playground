// Dataflow engine: a DAG of typed nodes. Changing a node marks it and everything downstream dirty; a run walks the
// graph in topological order, recomputes only dirty nodes and caches every output. Pure logic — no DOM — so it can be
// tested under Node.
//
// A node type is { title, inputs: [{name, type}], outputs: [{name, type}], params: [{key, value, ...}],
//                  run(inputs, params, node) → outputs | Promise<outputs>, debounce?: ms }.

export class Graph {
  constructor(types) {
    this.types = types;
    this.nodes = new Map();          // id → { id, type, params, pos, data }
    this.edges = [];                 // { from, out, to, in }
    this.cache = new Map();          // id → outputs object (or null when it could not run)
    this.dirty = new Set();
    this.listeners = new Set();
    this.seq = 0;
    this.token = 0;                  // bumped on every run; a run that is no longer the latest drops its results
    this.pending = null;
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(event, ...args) { for (const fn of this.listeners) fn(event, ...args); }

  // ---------- structure ----------
  add(type, params = {}, pos = { x: 0, y: 0 }, id = null) {
    const t = this.types[type];
    if (!t) throw new Error(`unknown node type "${type}"`);
    id ??= `n${++this.seq}`;
    const n = +String(id).replace(/\D/g, "");
    if (n > this.seq) this.seq = n;
    const defaults = Object.fromEntries((t.params ?? []).map(p => [p.key, p.value]));
    const node = { id, type, params: { ...defaults, ...params }, pos: { ...pos }, data: {} };
    this.nodes.set(id, node);
    this.emit("add", node);
    this.touch(id);
    return node;
  }

  remove(id) {
    const downstream = this.edges.filter(e => e.from === id).map(e => e.to);
    this.edges = this.edges.filter(e => e.from !== id && e.to !== id);
    this.nodes.delete(id); this.cache.delete(id); this.dirty.delete(id);
    this.emit("remove", id);
    for (const d of downstream) this.touch(d);
  }

  connect(from, out, to, inp) {
    const a = this.nodes.get(from), b = this.nodes.get(to);
    if (!a || !b) throw new Error("no such node");
    const po = this.types[a.type].outputs.find(p => p.name === out), pi = this.types[b.type].inputs.find(p => p.name === inp);
    if (!po || !pi) throw new Error("no such port");
    if (po.type !== pi.type) throw new Error(`type mismatch: ${po.type} → ${pi.type}`);
    if (from === to || this.descendants(to).has(from)) throw new Error("that would create a cycle");
    this.edges = this.edges.filter(e => !(e.to === to && e.in === inp));    // an input takes one wire
    const edge = { from, out, to, in: inp };
    this.edges.push(edge);
    this.emit("connect", edge);
    this.touch(to);
    return edge;
  }

  disconnect(edge) {
    this.edges = this.edges.filter(e => e !== edge);
    this.emit("disconnect", edge);
    this.touch(edge.to);
  }

  setParam(id, key, value) {
    this.nodes.get(id).params[key] = value;
    this.emit("param", id, key, value);
    this.touch(id);
  }

  // ---------- queries ----------
  descendants(id) {                            // every node reachable downstream of id (depth-first)
    const seen = new Set(), stack = [id];
    while (stack.length) {
      const k = stack.pop();
      for (const e of this.edges) if (e.from === k && !seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
    }
    return seen;
  }

  order() {                                    // Kahn's algorithm
    const indeg = new Map([...this.nodes.keys()].map(k => [k, 0]));
    for (const e of this.edges) indeg.set(e.to, indeg.get(e.to) + 1);
    const queue = [...indeg].filter(([, d]) => d === 0).map(([k]) => k), out = [];
    while (queue.length) {
      const k = queue.shift(); out.push(k);
      for (const e of this.edges) if (e.from === k) { indeg.set(e.to, indeg.get(e.to) - 1); if (indeg.get(e.to) === 0) queue.push(e.to); }
    }
    return out;
  }

  inputsOf(id) {
    const ins = {};
    for (const e of this.edges) if (e.to === id) ins[e.in] = this.cache.get(e.from)?.[e.out];
    return ins;
  }

  // ---------- running ----------
  touch(id) {
    for (const d of [id, ...this.descendants(id)]) { this.dirty.add(d); this.cache.delete(d); this.emit("dirty", d); }
    this.schedule();
  }

  schedule() {                                  // coalesce many changes in one tick into one run
    if (!this.pending) this.pending = Promise.resolve().then(() => { this.pending = null; return this.run(); });
    return this.pending;
  }

  async run() {
    const token = ++this.token;
    for (const id of this.order()) {
      if (token !== this.token) return;                     // a newer run took over
      if (!this.dirty.has(id) || !this.nodes.has(id)) continue;
      const node = this.nodes.get(id), t = this.types[node.type], ins = this.inputsOf(id);
      const missing = t.inputs.filter(p => !p.optional && ins[p.name] == null).map(p => p.name);
      if (missing.length) {
        this.cache.set(id, null); this.dirty.delete(id);
        this.emit("idle", id, `waiting for ${missing.join(", ")}`);
        continue;
      }
      if (t.debounce) {
        this.emit("queued", id);
        await new Promise(r => setTimeout(r, t.debounce));
        if (token !== this.token) return;
      }
      this.emit("running", id);
      const t0 = Date.now();
      try {
        const out = await t.run(ins, { ...node.params }, node);
        if (token !== this.token || !this.nodes.has(id)) return;
        this.cache.set(id, out); this.dirty.delete(id);
        this.emit("result", id, out, Date.now() - t0);
      } catch (err) {
        if (token !== this.token) return;
        this.cache.set(id, null); this.dirty.delete(id);
        this.emit("error", id, err);
      }
    }
    this.emit("done", token);
  }

  // ---------- save / load ----------
  toJSON() {
    return { nodes: [...this.nodes.values()].map(({ id, type, params, pos }) => ({ id, type, params, pos })),
             edges: this.edges.map(e => ({ ...e })) };
  }
  load(json) {
    for (const id of [...this.nodes.keys()]) this.remove(id);
    this.seq = 0;
    for (const n of json.nodes) this.add(n.type, n.params, n.pos, n.id);
    for (const e of json.edges) this.connect(e.from, e.out, e.to, e.in);
  }
}
