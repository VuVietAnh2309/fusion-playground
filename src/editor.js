// Canvas editor in the style of workflow tools: compact nodes on an infinite pannable / zoomable canvas, wires with
// data labels, "+" handles on free outputs, drop-a-wire-on-empty-space to add a connected node, tidy-up layout.
// Parameters live in the node details view (panels.js), not on the canvas.
import { drawTo, fromBlob } from "./image.js";
import { UI } from "./nodes.js";

export const W = 120, H = 120, GRID = 20, OFF = 10000;   // node size (world px): square, label underneath
const NS = "http://www.w3.org/2000/svg";
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
export const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const fmt = x => (Number.isFinite(x) ? (Math.abs(x) >= 1000 ? x.toFixed(1) : x.toFixed(4)) : String(x));
const snap = v => Math.round(v / GRID) * GRID;
const portY = (i, n) => (H * (i + 1)) / (n + 1);   // ports spread evenly down the side

export class Canvas {
  constructor({ viewport, world, wires, graph, ui }) {
    Object.assign(this, { viewport, world, wires, graph, ui });
    this.view = { x: 0, y: 0, k: 1 };
    try { this.previews = localStorage.getItem("fusion-playground.previews") !== "0"; } catch { this.previews = true; }
    this.views = new Map();
    this.selected = null;
    this.ghost = null;
    graph.on((ev, ...a) => this.onGraph(ev, ...a));
    this.panZoom();
    addEventListener("keydown", e => this.keys(e));
  }

  // ---------- coordinates ----------
  apply() {
    const { x, y, k } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.viewport.style.backgroundSize = `${GRID * k}px ${GRID * k}px`;
    this.viewport.style.backgroundPosition = `${x}px ${y}px`;
    this.ui.onZoom?.(k);
  }
  toWorld(cx, cy) { const r = this.viewport.getBoundingClientRect(); return [(cx - r.left - this.view.x) / this.view.k, (cy - r.top - this.view.y) / this.view.k]; }
  portPoint(id, dir, name) {
    const n = this.graph.nodes.get(id), t = this.graph.types[n.type], list = dir === "in" ? t.inputs : t.outputs;
    const i = list.findIndex(p => p.name === name);
    return [n.pos.x + (dir === "in" ? 0 : W), n.pos.y + portY(i, list.length)];
  }

  zoomAt(k, cx, cy) {
    k = Math.min(2, Math.max(0.3, k));
    const r = this.viewport.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
    this.view.x = px - (px - this.view.x) * (k / this.view.k); this.view.y = py - (py - this.view.y) * (k / this.view.k); this.view.k = k;
    this.apply();
  }
  zoomBy(f) { const r = this.viewport.getBoundingClientRect(); this.zoomAt(this.view.k * f, r.left + r.width / 2, r.top + r.height / 2); }
  fit() {
    const ns = [...this.graph.nodes.values()]; if (!ns.length) { this.view = { x: 0, y: 0, k: 1 }; return this.apply(); }
    const x0 = Math.min(...ns.map(n => n.pos.x)) - 60, y0 = Math.min(...ns.map(n => n.pos.y)) - 40;
    const x1 = Math.max(...ns.map(n => n.pos.x)) + W + 90, y1 = Math.max(...ns.map(n => n.pos.y)) + H + 60;
    const r = this.viewport.getBoundingClientRect(), k = Math.min(1.2, Math.max(0.3, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
    this.view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: (r.height - (y1 - y0) * k) / 2 - y0 * k };
    this.apply();
  }

  panZoom() {
    const vp = this.viewport;
    vp.addEventListener("wheel", e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomAt(this.view.k * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      else { this.view.x -= e.deltaX; this.view.y -= e.deltaY; this.apply(); }
    }, { passive: false });
    vp.addEventListener("pointerdown", e => {
      if (e.target.closest?.(".node, .wire, .controls, #runstate")) return;      // only empty canvas pans
      this.select(null);
      const sx = e.clientX - this.view.x, sy = e.clientY - this.view.y;
      vp.setPointerCapture(e.pointerId); vp.classList.add("panning");
      const move = ev => { this.view.x = ev.clientX - sx; this.view.y = ev.clientY - sy; this.apply(); };
      const up = () => { vp.removeEventListener("pointermove", move); vp.removeEventListener("pointerup", up); vp.classList.remove("panning"); };
      vp.addEventListener("pointermove", move); vp.addEventListener("pointerup", up);
    });
  }

  keys(e) {
    if (e.target.closest("input, select, textarea, [contenteditable]") || document.querySelector(".ndv.on, .creator.on")) return;
    if ((e.key === "Delete" || e.key === "Backspace") && this.selected) { e.preventDefault(); this.graph.remove(this.selected); this.ui.onChange(); }
    else if (e.key === "Enter" && this.selected) this.ui.openNDV(this.selected);
    else if (e.key === "Tab") { e.preventDefault(); this.ui.openCreator({}); }
    else if (e.key === "1" && e.shiftKey) this.fit();
    else if (e.key === "+" || e.key === "=") this.zoomBy(1.2);
    else if (e.key === "-") this.zoomBy(1 / 1.2);
  }

  // ---------- graph events ----------
  onGraph(ev, a, b, c) {
    if (ev === "add") this.mount(a);
    else if (ev === "remove") { this.views.get(a)?.root.remove(); this.views.delete(a); if (this.selected === a) this.selected = null; this.drawWires(); }
    else if (ev === "connect" || ev === "disconnect") this.drawWires();
    else if (ev === "param") this.label(a);
    else if (ev === "dirty") this.status(a, "dirty");
    else if (ev === "queued" || ev === "running") this.status(a, "running");
    else if (ev === "idle") { this.status(a, "idle"); this.face(a, null, b[0].toUpperCase() + b.slice(1)); }
    else if (ev === "error") { this.status(a, "error"); this.face(a, null, b.message || String(b)); }
    else if (ev === "result") { this.status(a, "ok"); this.face(a, b); this.label(a); this.drawWires(); }
    this.ui.onNodeEvent?.(ev, a);
  }

  // ---------- nodes ----------
  mount(node) {
    const t = this.graph.types[node.type];
    const root = h("div", "node"); root.dataset.id = node.id; root.style.setProperty("--c", t.color);
    const box = h("div", "box"), face = h("div", "face"), mark = h("span", "mark");
    box.append(face, mark);
    const v = { root, box, face, mark, ports: { in: {}, out: {} } };
    t.inputs.forEach((p, i) => {
      const el = h("div", "port in", `<b></b>${t.inputs.length > 1 ? `<em>${esc(p.name)}</em>` : ""}`);
      el.style.top = `${portY(i, t.inputs.length)}px`; el.dataset.port = p.name; el.dataset.type = p.type;
      el.addEventListener("pointerdown", e => this.detach(e, node.id, p.name));
      root.append(el); v.ports.in[p.name] = el;
    });
    t.outputs.forEach((p, i) => {
      const el = h("div", "port out", `<i></i><span class="stub"><button class="plus" title="Add a node after this">${UI.plus}</button></span>`);
      el.style.top = `${portY(i, t.outputs.length)}px`; el.dataset.port = p.name; el.dataset.type = p.type;
      el.querySelector("i").addEventListener("pointerdown", e => this.startWire(e, node.id, p.name));
      el.querySelector(".plus").addEventListener("click", e => { e.stopPropagation(); this.ui.openCreator({ from: node.id, out: p.name, at: [node.pos.x + W + 160, node.pos.y] }); });
      root.append(el); v.ports.out[p.name] = el;
    });
    const tools = h("div", "tools", `<button data-a="open" title="Open (Enter)">${UI.gear}</button><button data-a="del" title="Delete (⌫)">${UI.trash}</button>`);
    tools.addEventListener("pointerdown", e => e.stopPropagation());
    tools.querySelector('[data-a="open"]').onclick = () => this.ui.openNDV(node.id);
    tools.querySelector('[data-a="del"]').onclick = () => { this.graph.remove(node.id); this.ui.onChange(); };
    v.label = h("div", "label");
    root.append(tools, box, v.label);
    this.world.append(root);
    this.views.set(node.id, v);
    this.place(node); this.label(node.id); this.face(node.id, null); this.drag(root, node);
    root.addEventListener("dblclick", () => this.ui.openNDV(node.id));
    if (node.type === "image") this.fileDrop(root, node);
    this.drawWires();
  }
  place(node) { this.views.get(node.id).root.style.transform = `translate(${node.pos.x}px, ${node.pos.y}px)`; }
  label(id) {
    const node = this.graph.nodes.get(id), v = this.views.get(id); if (!node || !v) return;
    const t = this.graph.types[node.type];
    v.label.innerHTML = `<b>${esc(t.title)}</b><small>${esc(t.subtitle?.(node.params, node) ?? "")}</small>`;
  }
  status(id, st) {
    const v = this.views.get(id); if (!v) return;
    v.root.dataset.status = st;
    v.mark.innerHTML = st === "ok" ? UI.check : st === "error" ? UI.alert : "";
  }
  face(id, out, msg) {
    const v = this.views.get(id), node = this.graph.nodes.get(id); if (!v || !node) return;
    const t = this.graph.types[node.type];
    if (msg != null) v.root.title = msg; else v.root.removeAttribute("title");
    if (out?.scores) {                          // surface one headline score under the node
      const pick = ["Q_ABF", "Q_MI", "VIF_Sheikh"].find(k => k in out.scores) ?? Object.keys(out.scores)[0];
      node.data.headline = `${Object.keys(out.scores).length} metrics · ${pick} ${fmt(out.scores[pick])}`;
      this.label(id);
    } else if (node.type === "metrics" && !out) { delete node.data.headline; this.label(id); }
    const img = out && Object.values(out).find(x => x && x.px);
    if (img && this.previews) {
      const c = h("canvas"); drawTo(c, img);
      v.face.replaceChildren(c, h("span", "badge", t.icon)); v.face.className = "face img";
    } else { v.face.innerHTML = t.icon; v.face.className = "face"; }
  }
  setPreviews(on) {
    this.previews = on;
    try { localStorage.setItem("fusion-playground.previews", on ? "1" : "0"); } catch {}
    for (const id of this.views.keys()) this.face(id, this.graph.cache.get(id) ?? null);
  }

  select(id) {
    if (this.selected) this.views.get(this.selected)?.root.classList.remove("sel");
    this.selected = id;
    if (id) this.views.get(id)?.root.classList.add("sel");
  }

  drag(root, node) {
    root.addEventListener("pointerdown", e => {
      if (e.target.closest(".port, .tools, button")) return;
      e.stopPropagation();
      this.select(node.id);
      const [wx, wy] = this.toWorld(e.clientX, e.clientY), ox = wx - node.pos.x, oy = wy - node.pos.y;
      let moved = false;
      root.setPointerCapture(e.pointerId);
      const move = ev => {
        const [x, y] = this.toWorld(ev.clientX, ev.clientY);
        const nx = snap(x - ox), ny = snap(y - oy);
        if (nx === node.pos.x && ny === node.pos.y) return;
        moved = true; node.pos.x = nx; node.pos.y = ny; this.place(node); this.drawWires();
      };
      const up = () => { root.removeEventListener("pointermove", move); root.removeEventListener("pointerup", up); if (moved) this.ui.onChange(); };
      root.addEventListener("pointermove", move); root.addEventListener("pointerup", up);
    });
  }

  fileDrop(root, node) {
    root.addEventListener("dragover", e => { e.preventDefault(); root.classList.add("over"); });
    root.addEventListener("dragleave", () => root.classList.remove("over"));
    root.addEventListener("drop", e => { e.preventDefault(); root.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) this.loadFile(node, f); });
  }
  async loadFile(node, file) {
    node.data.plane = await fromBlob(file); node.data.fileName = file.name;
    this.graph.setParam(node.id, "source", "file"); this.ui.onChange();
  }

  // ---------- wires ----------
  curve([x1, y1], [x2, y2]) { const dx = Math.max(60, Math.abs(x2 - x1) * 0.5); return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`; }

  drawWires() {
    // the <svg> is a large box offset by -OFF so wires anywhere stay hit-testable (overflow content isn't clickable)
    const defs = s("defs"), root = s("g", { transform: `translate(${OFF},${OFF})` });
    const top = s("g", { transform: `translate(${OFF},${OFF})` });   // labels + delete buttons above every wire's hit area
    this.wires.replaceChildren(defs, root, top);
    const outUsed = new Set();
    for (const e of this.graph.edges) {
      if (!this.views.has(e.from) || !this.views.has(e.to)) continue;
      outUsed.add(`${e.from}:${e.out}`);
      const a = this.portPoint(e.from, "out", e.out), b = this.portPoint(e.to, "in", e.in), d = this.curve(a, b);
      const type = this.graph.types[this.graph.nodes.get(e.from).type].outputs.find(p => p.name === e.out).type;
      const g = s("g", { class: `wire t-${type}` });
      g.append(s("path", { d, class: "line" }), s("path", { d, class: "hit" }));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, data = this.graph.cache.get(e.from)?.[e.out];
      const info = data?.px ? `${data.w}×${data.h}` : data && typeof data === "object" ? `${Object.keys(data).length} metrics` : "";
      const lab = s("text", { x: mx, y: my - 8, class: "info" }); lab.textContent = info;
      const del = s("g", { class: "del", transform: `translate(${mx},${my})` });
      del.append(s("circle", { r: 9 }), s("path", { d: "M-3,-3 L3,3 M3,-3 L-3,3" }));
      const tt = s("title"); tt.textContent = "Remove connection"; del.append(tt);
      del.addEventListener("pointerdown", ev => ev.stopPropagation());
      del.addEventListener("click", () => { this.graph.disconnect(e); this.ui.onChange(); });
      lab.setAttribute("y", my - 14);
      const hover = on => { g.classList.toggle("hover", on); del.classList.toggle("on", on); lab.classList.toggle("on", on); };
      for (const el of [g, del]) { el.addEventListener("pointerenter", () => hover(true)); el.addEventListener("pointerleave", () => hover(false)); }
      root.append(g); top.append(lab, del);
    }
    for (const [id, v] of this.views) for (const [name, el] of Object.entries(v.ports.out)) el.classList.toggle("free", !outUsed.has(`${id}:${name}`));
    if (this.ghost) root.append(s("path", { d: this.curve(this.ghost.a, this.ghost.b), class: "ghost" }));
  }

  startWire(e, from, out) {
    e.stopPropagation(); e.preventDefault();
    this.ghost = { a: this.portPoint(from, "out", out), b: this.toWorld(e.clientX, e.clientY) };
    this.world.classList.add("wiring"); this.world.dataset.wiring = this.graph.types[this.graph.nodes.get(from).type].outputs.find(p => p.name === out).type;
    const move = ev => { this.ghost.b = this.toWorld(ev.clientX, ev.clientY); this.drawWires(); };
    const up = ev => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up);
      this.ghost = null; this.world.classList.remove("wiring");
      const port = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".port.in");
      if (port) {
        try { this.graph.connect(from, out, port.closest(".node").dataset.id, port.dataset.port); this.ui.onChange(); }
        catch (err) { this.ui.toast(err.message); }
      } else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".node")) {
        const [x, y] = this.toWorld(ev.clientX, ev.clientY);         // dropped on empty canvas: add a connected node there
        this.ui.openCreator({ from, out, at: [snap(x), snap(y - H / 2)] });
      }
      this.drawWires();
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up);
  }

  detach(e, to, inp) {                        // grab a wired input: unplug it and keep dragging from its source
    const edge = this.graph.edges.find(x => x.to === to && x.in === inp);
    if (!edge) return;
    e.stopPropagation();
    this.graph.disconnect(edge);
    this.startWire(e, edge.from, edge.out);
  }

  // ---------- layout ----------
  tidy() {                                    // layer = longest path from a source; rows ordered by parents' rows
    const g = this.graph, layer = new Map(), order = g.order();
    for (const id of order) layer.set(id, Math.max(0, ...g.edges.filter(e => e.to === id).map(e => layer.get(e.from) + 1)));
    const cols = new Map();
    for (const id of order) { const l = layer.get(id); if (!cols.has(l)) cols.set(l, []); cols.get(l).push(id); }
    const row = new Map();
    for (const [l, ids] of [...cols].sort((a, b) => a[0] - b[0])) {
      const key = id => { const p = g.edges.filter(e => e.to === id).map(e => row.get(e.from)); return p.length ? p.reduce((a, b) => a + b, 0) / p.length : 0; };
      ids.sort((a, b) => key(a) - key(b)).forEach((id, i) => row.set(id, i - (ids.length - 1) / 2));
      for (const id of ids) { const n = g.nodes.get(id); n.pos = { x: 60 + l * 280, y: snap(300 + row.get(id) * 240) }; this.place(n); }
    }
    this.drawWires(); this.fit(); this.ui.onChange();
  }
}
