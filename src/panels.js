// Side panels: the node creator (search + pick, optionally wired to an output) and the node details view
// (INPUT | PARAMETERS | OUTPUT, like workflow tools' NDV).
import { drawTo } from "./image.js";
import { esc, fmt, W, H } from "./editor.js";
import { UI } from "./nodes.js";
import { scorerMeta } from "./scorer.js";

const $ = id => document.getElementById(id);

// ---------- node creator ----------
export function creator({ graph, canvas, onChange }) {
  const box = $("creator"), list = $("cr-list"), q = $("cr-q");
  let ctx = {}, active = 0, items = [];
  const accepts = (k, type) => graph.types[k].inputs.some(p => p.type === type);
  function render() {
    const term = q.value.trim().toLowerCase();
    const fromType = ctx.from && graph.types[graph.nodes.get(ctx.from).type].outputs.find(p => p.name === ctx.out).type;
    items = Object.entries(graph.types).filter(([k, t]) => (!fromType || accepts(k, fromType)) &&
      (!term || `${t.title} ${t.group} ${t.desc}`.toLowerCase().includes(term)));
    active = Math.min(active, Math.max(0, items.length - 1));
    const groups = Object.groupBy(items.map((it, i) => [...it, i]), ([, t]) => t.group);
    list.innerHTML = Object.entries(groups).map(([g, rows]) => `<div class="cr-group">${esc(g)}</div>` + rows.map(([k, t, , i]) =>
      `<button class="cr-item${i === active ? " on" : ""}" data-k="${k}" style="--c:${t.color}"><span class="ic">${t.icon}</span>
       <span><b>${esc(t.title)}</b><small>${esc(t.desc)}</small></span></button>`).join("")).join("")
      || `<p class="muted" style="padding:12px">Nothing matches “${esc(q.value)}”.</p>`;
    $("cr-sub").textContent = fromType ? `Connects to the “${ctx.out}” output` : "Add a node to the canvas";
  }
  function pick(k) {
    const at = ctx.at ?? (() => { const r = canvas.viewport.getBoundingClientRect(); const [x, y] = canvas.toWorld(r.left + r.width / 2, r.top + r.height / 2); return [x - W / 2, y - H / 2]; })();
    const n = graph.add(k, {}, { x: Math.round(at[0] / 20) * 20, y: Math.round(at[1] / 20) * 20 });
    if (ctx.from) {
      const type = graph.types[graph.nodes.get(ctx.from).type].outputs.find(p => p.name === ctx.out).type;
      const free = graph.types[k].inputs.find(p => p.type === type && !graph.edges.some(e => e.to === n.id && e.in === p.name));
      if (free) graph.connect(ctx.from, ctx.out, n.id, free.name);
    }
    close(); canvas.select(n.id); onChange();
  }
  function open(c = {}) { ctx = c; q.value = ""; active = 0; render(); box.classList.add("on"); setTimeout(() => q.focus(), 30); }
  function close() { box.classList.remove("on"); }
  q.oninput = () => { active = 0; render(); };
  q.onkeydown = e => {
    if (e.key === "ArrowDown") { active = Math.min(items.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter" && items[active]) pick(items[active][0]);
    else if (e.key === "Escape") close();
  };
  list.onclick = e => { const b = e.target.closest(".cr-item"); if (b) pick(b.dataset.k); };
  $("cr-close").onclick = close;
  return { open, close };
}

// ---------- node details view ----------
export function ndv({ graph, canvas, onChange, toast }) {
  const box = $("ndv");
  let id = null;
  const t = () => graph.types[graph.nodes.get(id).type];

  function open(nodeId) { id = nodeId; canvas.select(id); box.classList.add("on"); render(); }
  function close() { box.classList.remove("on"); id = null; }

  function render() { if (!id || !graph.nodes.has(id)) return close(); head(); inputs(); params(); output(); }
  function head() {
    const node = graph.nodes.get(id);
    $("ndv-head").innerHTML = `<span class="ic" style="--c:${t().color}">${t().icon}</span><div><b>${esc(t().title)}</b><small>${node.id} · ${esc(t().desc)}</small></div>`;
  }
  const imgCard = (title, plane, note) => {
    const card = document.createElement("div"); card.className = "panel";
    card.innerHTML = `<div class="panel-h">${esc(title)}${note ? `<small>${esc(note)}</small>` : ""}</div>`;
    if (plane?.px) { const c = document.createElement("canvas"); drawTo(c, plane); card.append(c); card.insertAdjacentHTML("beforeend", `<small class="muted">${plane.w}×${plane.h} · grayscale</small>`); }
    return card;
  };
  function inputs() {
    const col = $("ndv-in"); col.innerHTML = "";
    if (!t().inputs.length) { col.innerHTML = `<p class="empty">This node has no inputs — it starts the pipeline.</p>`; return; }
    for (const p of t().inputs) {
      const e = graph.edges.find(x => x.to === id && x.in === p.name);
      if (!e) { col.insertAdjacentHTML("beforeend", `<div class="panel"><div class="panel-h">${esc(p.name)}</div><p class="empty">Not connected. Drag a wire into “${esc(p.name)}” on the canvas.</p></div>`); continue; }
      const src = graph.nodes.get(e.from), data = graph.cache.get(e.from)?.[e.out];
      col.append(imgCard(p.name, data, `from ${graph.types[src.type].title} (${src.id})`));
    }
  }
  function params() {
    const col = $("ndv-params"), node = graph.nodes.get(id);
    col.innerHTML = "";
    if (!t().params.length) col.innerHTML = `<p class="empty">No parameters.</p>`;
    for (const p of t().params) {
      if (p.when && !p.when(node.params)) continue;
      const f = document.createElement(p.kind === "range" ? "div" : "label"); f.className = "field";   // a <label> would send clicks on the number box to the slider
      f.innerHTML = `<span>${esc(p.label)}</span>`;
      let input;
      if (p.kind === "select") {
        input = document.createElement("select");
        for (const [k, txt] of p.options()) input.add(new Option(txt, k));
        input.value = node.params[p.key];
        input.onchange = () => { graph.setParam(id, p.key, input.value); onChange(); params(); };
      } else if (p.kind === "range") {
        const row = document.createElement("div"); row.className = "range";
        const slider = document.createElement("input"), num = document.createElement("input");
        Object.assign(slider, { type: "range", min: p.min, max: p.max, step: p.step, value: node.params[p.key] });
        Object.assign(num, { type: "number", min: p.min, max: p.max, step: p.step, value: node.params[p.key] });
        slider.oninput = () => { num.value = slider.value; graph.setParam(id, p.key, +slider.value); };
        num.oninput = () => { if (num.value === "") return; slider.value = num.value; graph.setParam(id, p.key, +num.value); };
        slider.onchange = num.onchange = onChange;
        row.append(slider, num); f.append(row);
      } else {
        input = document.createElement("input"); input.type = "text"; input.value = node.params[p.key]; input.placeholder = p.placeholder ?? "";
        input.onchange = () => { graph.setParam(id, p.key, input.value.trim()); onChange(); };
      }
      if (input) f.append(input);
      if (p.hint) f.insertAdjacentHTML("beforeend", `<small class="muted">${esc(p.hint)}</small>`);
      col.append(f);
    }
    if (node.type === "image" && node.params.source === "file") {
      const z = document.createElement("div"); z.className = "dropzone";
      z.innerHTML = node.data.fileName ? `<b>${esc(node.data.fileName)}</b><small>Drop another image or click to replace</small>` : `<b>Drop an image here</b><small>or click to choose · PNG, JPG, BMP, WebP · stays on your computer</small>`;
      const pickFile = f => f && canvas.loadFile(node, f).then(params);
      z.onclick = () => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.onchange = () => pickFile(i.files[0]); i.click(); };
      z.ondragover = e => { e.preventDefault(); z.classList.add("over"); }; z.ondragleave = () => z.classList.remove("over");
      z.ondrop = e => { e.preventDefault(); z.classList.remove("over"); pickFile(e.dataTransfer.files[0]); };
      col.append(z);
    }
  }
  const DIR = { higher: "↑", lower: "↓", zero: "→0" };
  const DIR_TITLE = { higher: "higher is better", lower: "lower is better", zero: "closest to 0 is best" };
  function output() {
    const col = $("ndv-out"), out = graph.cache.get(id), st = canvas.views.get(id)?.root.dataset.status;
    col.innerHTML = "";
    if (st === "running" || st === "dirty") { col.innerHTML = `<p class="empty"><span class="spin"></span> Running…</p>`; return; }
    if (!out) { col.innerHTML = `<p class="empty ${st === "error" ? "err" : ""}">${esc(canvas.views.get(id)?.root.title || "No output yet.")}</p>`; return; }
    const img = Object.values(out).find(x => x && x.px);
    if (img) {
      const card = imgCard(t().outputs[0].name, img); col.append(card);
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Download PNG";
      b.onclick = () => { const a = document.createElement("a"); a.download = `${graph.nodes.get(id).type}-${id}.png`; a.href = card.querySelector("canvas").toDataURL("image/png"); a.click(); };
      col.append(b);
    }
    if (out.scores) {
      const rows = Object.entries(out.scores);
      col.insertAdjacentHTML("beforeend", `<div class="panel"><div class="panel-h">scores<small>${rows.length} metrics</small></div>
        <table class="full">${rows.map(([k, v]) => `<tr><td>${esc(k)}${scorerMeta.experimental.includes(k) ? ' <span class="tag" title="Experimental: the paper publishes no code; definition may change">exp</span>' : ""}</td><td>${fmt(v)}</td><td class="dir" title="${esc(DIR_TITLE[scorerMeta.direction[k]] ?? "")}">${DIR[scorerMeta.direction[k]] ?? ""}</td></tr>`).join("")}</table></div>`);
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Copy as CSV";
      b.onclick = () => navigator.clipboard.writeText("metric,value\n" + rows.map(([k, v]) => `${k},${v}`).join("\n")).then(() => toast("Copied to clipboard"));
      col.append(b);
    }
  }

  $("ndv-close").onclick = close;
  box.addEventListener("pointerdown", e => { if (e.target === box) close(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && box.classList.contains("on")) close(); });
  // keep the open view live: its own results and its inputs' results
  function onNodeEvent(ev, nodeId) {
    if (!id) return;
    if (ev === "remove" && nodeId === id) return close();
    const feeds = graph.edges.some(e => e.to === id && e.from === nodeId);
    if (nodeId === id && ["result", "error", "idle", "running", "dirty"].includes(ev)) output();
    if (feeds && ev === "result") inputs();
    if (ev === "connect" || ev === "disconnect") inputs();
  }
  return { open, close, onNodeEvent, get id() { return id; } };
}
