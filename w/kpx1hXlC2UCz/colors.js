// Colour editor for the walk tour: change the colour of a part of the house (never the layout).
//   - type a request ("make the cabinets navy, walls warm white") -> AI endpoint if one is set, else a built-in word matcher
//   - or pick a part and a colour by hand
//   - a saved look (data/look.json) is applied on load, so clients see the chosen colours with no AI involved
// The baked light stays as it is; only the surface colour changes, so the change is instant.
import * as THREE from "three";

const PARTS = [   // material name(s) in the GLB -> what a person calls it (+ other words they might use)
  ["walls", "Walls", ["Drywall"], ["wall", "walls", "paint", "drywall"]],
  ["ceiling", "Ceilings", ["Ceiling"], ["ceiling", "ceilings"]],
  ["trim", "Trim and baseboards", ["Trim"], ["trim", "baseboard", "baseboards", "casing", "molding"]],
  ["cabinets", "Cabinets", ["CabinetPaint"], ["cabinet", "cabinets", "cupboards", "vanity", "vanities"]],
  ["island", "Island", ["IslandPaint"], ["island"]],
  ["counters", "Countertops", ["Quartz"], ["counter", "counters", "countertop", "countertops", "quartz", "granite"]],
  ["floors", "Floors", ["LVP"], ["floor", "floors", "flooring", "lvp"]],
  ["tile", "Tile and backsplash", ["WhiteTile"], ["tile", "backsplash", "shower"]],
  ["doors", "Interior doors", ["InteriorDoor"], ["door", "doors", "interior door", "interior doors"]],
  ["frontdoor", "Front door", ["ExteriorDoor"], ["front door", "entry door", "exterior door"]],
  ["hardware", "Handles and faucets", ["Hardware"], ["hardware", "handles", "pulls", "knobs", "faucet", "faucets", "fixtures"]],
  ["siding", "Siding", ["Siding", "GableSiding", "SidingGarageTrim"], ["siding", "exterior", "outside", "house color"]],
  ["roof", "Roof", ["RoofMetal", "RoofShingles"], ["roof", "shingles", "metal roof"]],
  ["exttrim", "Outside trim", ["WindowTrimExt", "DoorTrimExt", "DoorSurround", "Soffit", "Gutter"], ["outside trim", "exterior trim", "soffit", "fascia", "gutter", "gutters"]],
  ["windows", "Window frames", ["WindowVinyl"], ["window", "windows", "window frames"]],
  ["garage", "Garage door", ["GarageDoor"], ["garage", "garage door"]],
  ["posts", "Porch posts and beams", ["Timber"], ["post", "posts", "porch posts", "beam", "beams", "timber"]],
  ["porchceiling", "Porch ceiling", ["PorchCeiling"], ["porch ceiling"]],
  ["shutters", "Shutters", ["ShutterBlack"], ["shutter", "shutters"]],
  ["brick", "Brick and stone", ["BrickRunningBond", "StoneVeneer"], ["brick", "stone"]],
  ["foundation", "Foundation", ["FoundationConcrete"], ["foundation"]],
];
const NAMES = {   // colour words a homeowner uses (paint-chip style first, then the plain ones)
  "warm white": "#f3efe6", "off white": "#f2efe8", "cream": "#efe6d2", "ivory": "#f1ead9", "linen": "#e9e1d2", "alabaster": "#edeae0",
  "greige": "#c9c2b4", "beige": "#d8c9b0", "tan": "#c8ad88", "taupe": "#a39686", "sand": "#d6c6a5", "khaki": "#b9a984",
  "light gray": "#d5d6d4", "light grey": "#d5d6d4", "dark gray": "#4b4f52", "dark grey": "#4b4f52", "charcoal": "#33373a", "slate": "#5d6770",
  "gray": "#9a9c9b", "grey": "#9a9c9b", "silver": "#b9bcbe", "pewter": "#8b8d8c", "iron": "#3a3b3c",
  "navy": "#1f2c44", "navy blue": "#1f2c44", "midnight blue": "#17233a", "light blue": "#b9d0de", "sky blue": "#a9cbe2", "dusty blue": "#7f98ab",
  "slate blue": "#5a6f86", "blue": "#3c5f8a", "teal": "#2f6b6d", "aqua": "#8fc9c5",
  "sage": "#a3ad94", "sage green": "#a3ad94", "olive": "#6c6b45", "forest green": "#2f4a36", "hunter green": "#2c4a39", "dark green": "#243b2d",
  "light green": "#c2d1b6", "mint": "#cfe3d3", "green": "#4c7350", "emerald": "#1f6b52",
  "black": "#1a1a1b", "matte black": "#1d1d1e", "white": "#f5f4f0", "bright white": "#fbfbf9",
  "red": "#8f2d2a", "barn red": "#7b2a25", "brick red": "#8a3f33", "burgundy": "#5c1f28", "wine": "#5a2230", "terracotta": "#b5674a", "rust": "#9c4f2e",
  "orange": "#c9722f", "yellow": "#e3c45a", "butter": "#eedfa6", "gold": "#b8963f", "brass": "#b08d4c", "bronze": "#6b5234", "copper": "#a9673f",
  "pink": "#e3bfc0", "blush": "#e7cfc8", "plum": "#583a53", "purple": "#5b4776", "lavender": "#c3bcd6",
  "brown": "#5b4130", "dark brown": "#3c2a1f", "chocolate": "#40281c", "espresso": "#2e211a", "walnut": "#5a3e2b", "chestnut": "#6e4630",
  "oak": "#b38b5d", "light oak": "#c9a878", "natural wood": "#b89468", "honey": "#c0915a", "maple": "#d4b384", "cedar": "#a4623f", "driftwood": "#a79c8c",
  "wood": "#a67c52", "light wood": "#caa97c", "dark wood": "#4a3324",
};
const AI_URL = "";                                     // the AI colour service (ai_colors/, a Cloudflare Worker). Empty = word matcher only.
// The editor is for people with an edit link only (…/index.html#edit=CODE). The code is remembered on that device and
// checked by the AI service; everyone else just sees the saved look, with no Colors button.
function editCode() {
  let c = null;
  try {
    const m = /[#&]edit=([A-Za-z0-9_-]{12,})/.exec(location.hash);
    if (m) { c = m[1]; localStorage.setItem("p2w-edit", c); history.replaceState(null, "", location.pathname + location.search); }
    else if (/[#&]edit=off/.test(location.hash)) localStorage.removeItem("p2w-edit");
    else c = localStorage.getItem("p2w-edit");
  } catch { /* private mode: the link still works for this visit */ }
  return c;
}
const CODE = editCode();
const $ = (id) => document.getElementById(id);
const hexOf = (c) => "#" + c.getHexString();
const wait = (ok) => new Promise((r) => { const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } }, 120); });

await wait(() => window.__p2w && window.__p2w.mats);
const P2W = window.__p2w;
const byName = {};                                    // GLB material name -> every per-group copy of it
P2W.mats().forEach((m) => { const k = (m.name || "").replace(/\.\d+$/, ""); (byName[k] = byName[k] || []).push(m); });

function avgOfMap(m) {                                // textured parts are tinted, so "target colour" = tint x average photo colour
  try {
    const im = m.map && m.map.image; if (!im) return null;
    const c = document.createElement("canvas"); c.width = c.height = 16;
    const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data; let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    return new THREE.Color().setRGB(r / 256 / 255, g / 256 / 255, b / 256 / 255, THREE.SRGBColorSpace);
  } catch { return null; }
}
const parts = PARTS.map(([id, label, mats, words]) => {
  const ms = mats.flatMap((n) => byName[n] || []); if (!ms.length) return null;
  const avg = avgOfMap(ms[0]);
  const orig = ms.map((m) => m.color.clone());
  const shown = avg ? avg.clone().multiply(ms[0].color) : ms[0].color.clone();
  return { id, label, words, ms, avg, orig, start: hexOf(shown), now: hexOf(shown), changed: false };
}).filter(Boolean);
const part = (id) => parts.find((p) => p.id === id);

function setPart(id, hex) {
  const p = part(id); if (!p || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
  const t = new THREE.Color(hex);
  p.ms.forEach((m) => {
    if (p.avg) m.color.setRGB(Math.min(4, t.r / Math.max(p.avg.r, 0.02)), Math.min(4, t.g / Math.max(p.avg.g, 0.02)), Math.min(4, t.b / Math.max(p.avg.b, 0.02)));
    else m.color.copy(t);
    m.needsUpdate = true;
  });
  p.now = hex.toLowerCase(); p.changed = true; return true;
}
function resetAll() { parts.forEach((p) => { p.ms.forEach((m, i) => m.color.copy(p.orig[i])); p.now = p.start; p.changed = false; }); }
function look() { const o = {}; parts.forEach((p) => { if (p.changed) o[p.id] = p.now; }); return o; }
function apply(changes) { let n = 0; Object.entries(changes || {}).forEach(([id, hex]) => { if (setPart(id, hex)) n++; }); draw(); return n; }

// ---- built-in matcher: "cabinets navy and the walls warm white". Used when no AI endpoint is set, or if it fails.
function localParse(text) {
  const t = " " + text.toLowerCase().replace(/[^a-z0-9# ]+/g, " ").replace(/\s+/g, " ") + " ";
  const hits = [];
  parts.forEach((p) => p.words.forEach((w) => { let i = -1; while ((i = t.indexOf(" " + w + " ", i + 1)) >= 0) hits.push({ i, len: w.length, id: p.id }); }));
  const cols = [];
  Object.keys(NAMES).forEach((n) => { let i = -1; while ((i = t.indexOf(" " + n + " ", i + 1)) >= 0) cols.push({ i, len: n.length, hex: NAMES[n] }); });
  (t.match(/#[0-9a-f]{6}\b/g) || []).forEach((h) => cols.push({ i: t.indexOf(h), len: 7, hex: h }));
  const keep = (a) => a.sort((x, y) => y.len - x.len).filter((h, k, all) => !all.slice(0, k).some((o) => h.i >= o.i && h.i < o.i + o.len + 1));   // "front door" beats "door"
  const ph = keep(hits), ch = keep(cols); const out = {};
  const pairs = [];                                    // a colour goes with the part it sits next to: "navy cabinets" or "cabinets navy"
  ph.forEach((h) => ch.forEach((c) => pairs.push({ h, c, gap: c.i > h.i ? c.i - (h.i + h.len) : h.i - (c.i + c.len) })));
  pairs.sort((a, b) => a.gap - b.gap || a.h.i - b.h.i);
  const used = new Set();
  pairs.forEach(({ h, c }) => { if (!(h.id in out) && !used.has(c)) { out[h.id] = c.hex; used.add(c); } });
  pairs.forEach(({ h, c }) => { if (!(h.id in out)) out[h.id] = c.hex; });      // "walls and trim white": the leftover part shares the nearest colour
  return out;
}
async function ask(text) {
  const url = window.P2W_AI_URL || AI_URL;
  if (url) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: CODE, request: text, house: document.title, parts: parts.map((p) => ({ id: p.id, label: p.label, color: p.now })) }) });
      if (r.ok) { const j = await r.json(); return { changes: j.changes || {}, reply: j.reply || "", ai: true }; }
    } catch { /* fall through to the word matcher */ }
  }
  const changes = localParse(text);
  return { changes, reply: Object.keys(changes).length ? "" : "I didn't catch a part and a colour. Try: cabinets navy, walls warm white.", ai: false };
}

function buildUI() {
// ---- panel (editors only)
const css = document.createElement("style");
css.textContent = `
#colors{position:fixed;right:12px;bottom:86px;width:min(330px,calc(100vw - 24px));max-height:min(62vh,560px);display:flex;flex-direction:column;background:var(--paper,#fff);color:var(--ink,#222);border-radius:14px;box-shadow:0 6px 28px rgba(0,0,0,.22);z-index:12;font:inherit;overflow:hidden}
#colors.hidden{display:none}
#colors h3{margin:0;padding:12px 14px 4px;font-size:15px}
#colors .sub{padding:0 14px 8px;font-size:12px;opacity:.7}
#colors form{display:flex;gap:6px;padding:0 12px 8px}
#colors input[type=text]{flex:1;min-width:0;font:inherit;font-size:16px;padding:9px 10px;border:1px solid rgba(0,0,0,.2);border-radius:9px;background:#fff;color:#222}
#colors form button,#colors .row2 button{border:0;border-radius:9px;padding:9px 12px;font:inherit;font-weight:600;cursor:pointer;background:var(--accent,#3d4f4a);color:#fff}
#colors .msg{padding:0 14px 8px;font-size:12.5px;min-height:16px}
#colors .list{overflow-y:auto;padding:0 8px 4px;border-top:1px solid rgba(0,0,0,.08)}
#colors label{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 6px;font-size:13.5px;border-radius:8px}
#colors label.ch{font-weight:650}
#colors input[type=color]{width:38px;height:28px;padding:0;border:1px solid rgba(0,0,0,.2);border-radius:7px;background:none;cursor:pointer}
#colors .row2{display:flex;gap:6px;padding:8px 12px 12px;border-top:1px solid rgba(0,0,0,.08)}
#colors .row2 button{flex:1;background:rgba(0,0,0,.07);color:inherit}`;
document.head.appendChild(css);
const panel = document.createElement("div"); panel.id = "colors"; panel.className = "hidden";
panel.innerHTML = `<h3>Change colors</h3><div class="sub">Colors only. The layout stays as drawn.</div>
<form id="col-form"><input type="text" id="col-q" placeholder="cabinets navy, walls warm white" autocomplete="off" enterkeyhint="send"><button>Go</button></form>
<div class="msg" id="col-msg"></div><div class="list" id="col-list"></div>
<div class="row2"><button id="col-reset" type="button">Start over</button><button id="col-save" type="button">Save this look</button></div>`;
document.body.appendChild(panel);
["keydown", "keyup", "keypress", "pointerdown", "mousedown", "touchstart", "wheel", "click"].forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));
drawList = () => {
  $("col-list").innerHTML = parts.map((p) => `<label class="${p.changed ? "ch" : ""}">${p.label}<input type="color" data-id="${p.id}" value="${p.now}"></label>`).join("");
  $("col-list").querySelectorAll("input").forEach((i) => i.oninput = () => { setPart(i.dataset.id, i.value); i.parentElement.classList.add("ch"); });
};
drawList();
$("col-form").onsubmit = async (e) => {
  e.preventDefault(); const q = $("col-q").value.trim(); if (!q) return;
  $("col-msg").textContent = "Working…";
  const r = await ask(q); const n = apply(r.changes);
  const names = Object.keys(r.changes).map((id) => (part(id) || {}).label).filter(Boolean).join(", ");
  $("col-msg").textContent = r.reply || (n ? `Changed: ${names}.` : "Nothing changed.");
  if (n) $("col-q").value = "";
};
$("col-reset").onclick = () => { resetAll(); draw(); $("col-msg").textContent = "Back to the original colors."; };
$("col-save").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(look(), null, 1)], { type: "application/json" })); a.download = "look.json"; a.click();
  $("col-msg").textContent = "Saved look.json. Send it to Claude to make it the house's look.";
};
const btn = document.createElement("button"); btn.id = "btn-colors"; btn.title = "Change colors"; btn.innerHTML = "<span>◐</span>Colors";
const tb = $("toolbar"); tb.insertBefore(btn, $("btn-help") || null);
btn.onclick = (e) => { e.stopPropagation(); panel.classList.toggle("hidden"); btn.classList.toggle("on", !panel.classList.contains("hidden")); if (!panel.classList.contains("hidden") && !("ontouchstart" in window)) $("col-q").focus(); };
}
function draw() { if (drawList) drawList(); }
let drawList = null;
async function allowed() {
  if (!CODE) return false;
  const url = window.P2W_AI_URL || AI_URL;
  if (!url) return true;                               // no service set up (local testing): any edit link opens the editor
  try { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ check: true, code: CODE }) }); return r.ok; }
  catch { return false; }
}
allowed().then((ok) => { if (ok) buildUI(); });
fetch("./data/look.json").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { apply(j); parts.forEach((p) => { if (p.changed) p.start = p.now; }); } }).catch(() => {});
Object.assign(P2W, { colors: { parts: () => parts.map((p) => ({ id: p.id, label: p.label, color: p.now })), set: setPart, apply, reset: resetAll, look, parse: localParse } });
