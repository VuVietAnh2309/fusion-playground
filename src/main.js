// Wire everything up: graph + canvas + creator + node details view + persistence.
import { Graph } from "./engine.js";
import { Canvas } from "./editor.js";
import { creator, ndv } from "./panels.js";
import { TEMPLATES, TYPES, UI, template } from "./nodes.js";
import { onScorer, warmUp } from "./scorer.js";

const $ = id => document.getElementById(id);
for (const el of document.querySelectorAll("[data-icon]")) el.insertAdjacentHTML("afterbegin", UI[el.dataset.icon] ?? "");
const KEY = "fusion-playground.graph.v4";
const graph = new Graph(TYPES);
const toast = text => { const t = $("toast"); t.textContent = text; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2600); };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(graph.toJSON())); } catch {} };

const ui = { toast, onChange: save, onZoom: k => ($("zoom").textContent = `${Math.round(k * 100)}%`) };
const canvas = new Canvas({ viewport: $("viewport"), world: $("world"), wires: $("wires"), graph, ui });
const cr = creator({ graph, canvas, onChange: save });
const view = ndv({ graph, canvas, onChange: save, toast });
Object.assign(ui, { openCreator: cr.open, openNDV: view.open, onNodeEvent: view.onNodeEvent });

// toolbar + canvas controls
$("btn-add").onclick = () => cr.open({});
for (const [k, label] of TEMPLATES) $("tpl").add(new Option(label, k));
$("tpl").onchange = e => { if (e.target.value) { view.close(); graph.load(template(e.target.value)); canvas.fit(); save(); } e.target.value = ""; };
$("z-in").onclick = () => canvas.zoomBy(1.2);
$("z-out").onclick = () => canvas.zoomBy(1 / 1.2);
$("z-fit").onclick = () => canvas.fit();
$("z-tidy").onclick = () => canvas.tidy();
const prev = () => $("z-prev").classList.toggle("on", canvas.previews);
$("z-prev").onclick = () => { canvas.setPreviews(!canvas.previews); prev(); }; prev();
onScorer(s => { $("pystatus").innerHTML = `<span class="dot"></span>${s.text}`; $("pystatus").className = s.ok ? "status ok" : "status"; });
graph.on(ev => { if (ev === "running" || ev === "queued") $("runstate").classList.add("on"); if (ev === "done") $("runstate").classList.remove("on"); });

// start: ?a&b → compare those images; else the last graph; else the compare template
const q = new URLSearchParams(location.search);
let start = null;
const named = TEMPLATES.some(([k]) => k === q.get("t")) ? q.get("t") : null;      // ?t=classic opens that template
if (q.get("a") && q.get("b")) start = template(named ?? "compare", { a: q.get("a"), b: q.get("b") });
else if (named) start = template(named);
else try { start = JSON.parse(localStorage.getItem(KEY)); } catch {}
try { graph.load(start ?? template("compare")); } catch { graph.load(template("compare")); }
requestAnimationFrame(() => canvas.fit());
addEventListener("resize", () => canvas.fit());
warmUp();
window.__fp = { graph, canvas };            // for tests
