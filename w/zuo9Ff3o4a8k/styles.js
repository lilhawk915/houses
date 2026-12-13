// Styles for the walk tour: a white "model" look plus finished color schemes anyone can flip through.
//   White model    every surface of the house soft white, wood and tile patterns off: people look at the layout
//   As designed    the finishes the house was built and baked with
//   Schemes        data/schemes.json: named sets of part colors (same part ids as the color editor)
// Only colors change; the baked light stays, so switching is instant. The choice is kept in the link (#style=id)
// and on the device. Viewers can switch; making or changing schemes needs the edit link (see colors.js).
import * as THREE from "three";

const wait = (ok) => new Promise((r) => { const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } }, 80); });
await wait(() => window.__p2w && window.__p2w.colors && window.__p2w.reflectionsReady);
await new Promise((r) => setTimeout(r, 350));          // let a saved look.json land first: it is part of "as designed"
const P2W = window.__p2w, { groups, houseRoot } = P2W.three;
const $ = (id) => document.getElementById(id);
const WHITE = new THREE.Color("#f2f1ed");
const WHITE_IN = new THREE.Color().setRGB(0.80, 0.80, 0.80);      // indoors: plain white card. The P2W_WHITE switch in light.js takes the color out of the baked light, so nothing reads tan
const GREY = new THREE.Color("#8e9094");                 // window frames, handles and other black parts: mid grey, so the model reads as one material
const ACCENT = /^(WindowVinyl|BlackMetal|Hardware|BlackGlass|DarkPlastic)/;
const CLEAN = !!(await fetch("./assets/lightmaps.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}))).__clean__;   // light maps from tools/clean_lightmaps.py light the steel too
const KEEP = ["LM_site", "LM_ground"];                   // lawn, plants, walks stay as they are in every style

const file = await fetch("./data/schemes.json").then((r) => (r.ok ? r.json() : null)).catch(() => null) || {};
const STYLES = [
  { id: "white", name: "White model", dots: ["#f2f1ed", "#e4e3df", "#d2d1cd"] },
  { id: "designed", name: file.designed_name || "As designed", dots: file.designed_dots || null },
  ...(file.schemes || []).map((s) => ({ ...s, dots: s.dots || [s.parts.siding, s.parts.island || s.parts.cabinets, s.parts.frontdoor].filter(Boolean) })),
];

// Real material options (floors, counters): data/finishes.json, made by tools/make_finishes.py. A picture is fetched
// only when someone picks that option. A look can name options too ("materials": {"floors": "espresso"}).
const FIN = await fetch("./data/finishes.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
const texLoader = new THREE.TextureLoader(), texCache = new Map();
let picked = {}, applyToken = 0;
const baseName = (m) => (m.name || "").replace(/\.\d+$/, "");
function finTex(o) {
  if (!texCache.has(o.map)) texCache.set(o.map, new Promise((res) => texLoader.load(o.map, (tx) => {
    tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace; tx.flipY = false; tx.anisotropy = 8;
    tx.repeat.set(1 / o.size_m, 1 / o.size_m); res(tx);           // the model's texture coordinates are in metres
  }, undefined, () => res(null))));
  return texCache.get(o.map);
}
async function applyPicked() {
  if (!FIN || current === "white") return;
  const token = ++applyToken; let changed = false;
  for (const [part, id] of Object.entries(picked)) {
    const P = FIN.parts[part], o = P && P.options.find((x) => x.id === id);
    if (!o || !o.map) continue;
    const tx = await finTex(o); if (!tx || token !== applyToken) return;
    snap.forEach((s, m) => { if (P.materials.includes(baseName(m))) { m.map = tx; m.color.setRGB(1, 1, 1); if (P.rough != null) m.roughness = Math.min(m.roughness, P.rough); m.needsUpdate = true; } });
    changed = true;
  }
  if (changed && P2W.reflections && P2W.reflections.refresh) P2W.reflections.refresh();
}
function pick(part, id) {                                  // viewer picks an option for one part; the rest of the look stays
  if (id === "as-built") delete picked[part]; else picked[part] = id;
  setStyle(current, false, true);
}

// every house material that takes part in the white model, with what it looked like as designed
const snap = new Map();
function collect() {
  houseRoot.traverse((o) => {
    if (!o.isMesh) return;
    let top = o; while (top.parent && top.parent !== houseRoot) top = top.parent;
    if (KEEP.includes(top.name) || /^UNLIT/.test(top.name)) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
      if (snap.has(m) || !m.isMeshStandardMaterial || m.transparent || /mirror/i.test(m.name)) return;
      if (m.emissive && m.emissive.getHex() > 0 && m.emissiveIntensity > 0) return;
      snap.set(m, { indoor: /^LM_(walls|ceilings|fixtures|furniture|door)/.test(top.name), color: m.color.clone(), map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, metalness: m.metalness, roughness: m.roughness, envMapIntensity: m.envMapIntensity });
    });
  });
}
function restore() {
  P2W.colors.reset();
  snap.forEach((s, m) => { if (m.defines) delete m.defines.P2W_WHITE; m.color.copy(s.color); Object.assign(m, { map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, metalnessMap: s.metalnessMap, metalness: s.metalness, roughness: s.roughness, envMapIntensity: s.envMapIntensity }); m.needsUpdate = true; });
}
function whiteOut() {
  snap.forEach((s, m) => {
    if (s.indoor) m.defines = { ...(m.defines || {}), P2W_WHITE: "" };
    if (ACCENT.test(m.name)) { m.color.copy(GREY); m.needsUpdate = true; return; }
    m.color.copy(s.indoor && (CLEAN || s.metalness <= 0.5) ? WHITE_IN : WHITE); m.map = m.normalMap = m.roughnessMap = m.metalnessMap = null;
    if (s.metalness > 0.5 && !CLEAN) { m.roughness = Math.max(s.roughness, 0.4); m.needsUpdate = true; return; }   // metal has no baked light of its own: keep it mirroring the (now white) room
    m.metalness = 0; m.roughness = Math.max(s.roughness, 0.5); m.envMapIntensity = Math.min(s.envMapIntensity ?? 1, 0.35); m.needsUpdate = true;
  });
}
let current = null;
function setStyle(id, quiet, keepPicked) {
  const st = STYLES.find((s) => s.id === id) || STYLES[0];
  if (!snap.size) collect();
  restore();
  if (st.id === "white") whiteOut(); else if (st.parts) P2W.colors.apply(st.parts);
  if (P2W.furniture && (st.id === "white") !== (current === "white")) P2W.furniture(st.id !== "white");      // the white view is the bare house (Furniture under Layers still brings it back)
  current = st.id;
  if (!keepPicked) picked = { ...(st.materials || {}) };   // a new look brings its own materials; picks made after that stay until the next look
  applyPicked();
  if (P2W.reflections && P2W.reflections.refresh) P2W.reflections.refresh();
  try { localStorage.setItem("p2w-style", st.id); } catch { /* private mode */ }
  if (!quiet) { try { history.replaceState(null, "", location.pathname + location.search + "#style=" + st.id); } catch { /* ignore */ } }
  draw();
  return st;
}
function initial() {
  const h = /[#&]style=([a-z0-9_-]+)/i.exec(location.hash); if (h) return h[1];
  try { const s = localStorage.getItem("p2w-style"); if (s) return s; } catch { /* private mode */ }
  return file.open || (file.schemes ? "white" : "designed");   // a house with no schemes file keeps opening as designed
}

// ---------------------------------------------------------------- Style button + list
const css = document.createElement("style");
css.textContent = `
#looks{max-height:calc(100vh - 110px);overflow-y:auto;position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);background:var(--paper,#fff);color:var(--ink,#222);border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.16);padding:6px;z-index:12;display:flex;flex-direction:column;min-width:230px;max-width:calc(100vw - 24px)}
#looks.hidden{display:none}
#wf-switch{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);display:flex;gap:2px;padding:4px;border-radius:999px;background:var(--paper,#fff);box-shadow:0 3px 14px rgba(0,0,0,.18);z-index:9}
#wf-switch button{border:0;border-radius:999px;padding:9px 18px;font:inherit;font-size:13px;font-weight:650;background:transparent;color:var(--ink,#222);cursor:pointer}
#wf-switch button.on{background:var(--accent,#3d4f4a);color:#fff}
#hint{bottom:150px}
@media (max-width:1100px){#wf-switch{left:auto;transform:none;right:max(12px,env(safe-area-inset-right));bottom:auto;top:var(--wf-top,206px)}}
#looks button{border:0;background:transparent;font:inherit;font-weight:550;color:inherit;text-align:left;padding:9px 10px;border-radius:8px;cursor:pointer;display:flex;align-items:center;gap:10px}
#looks button:hover{background:rgba(0,0,0,.06)}
#looks button.on{background:rgba(0,0,0,.08)}
#looks button.on::after{content:"✓";margin-left:auto;padding-left:10px}
#looks .dots{display:flex;flex:none}
#looks .dots i{width:16px;height:16px;border-radius:50%;border:1.5px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.18);margin-left:-5px}
#looks .dots i:first-child{margin-left:0}
#looks .note{font-size:11.5px;opacity:.65;padding:6px 10px 4px;max-width:260px}
#looks .frow{border-top:1px solid rgba(0,0,0,.08);margin-top:4px;padding:8px 10px 2px}
#looks .fl{font-size:12px;opacity:.8;margin-bottom:6px}
#looks .chips{display:flex;gap:7px;flex-wrap:wrap}
#looks button.chip{width:30px;height:30px;padding:0;border-radius:8px;background-size:cover;box-shadow:0 0 0 1px rgba(0,0,0,.22);flex:none}
#looks button.chip.sel{box-shadow:0 0 0 2px var(--paper,#fff),0 0 0 4px var(--accent,#3d4f4a)}
#looks button.chip::after{content:none}
#looks .ph{width:34px;height:24px;border-radius:5px;background-size:cover;background-position:center;flex:none;box-shadow:0 0 0 1px rgba(0,0,0,.18)}
#looks button .mb{margin-left:auto;font-size:11px;opacity:.6;font-weight:500;padding-left:10px}
#looks button.on .mb{display:none}
#board{position:fixed;isolation:isolate;left:12px;top:calc(max(12px,env(safe-area-inset-top)) + 62px);width:min(300px,calc(100vw - 24px));max-height:calc(100vh - 190px);overflow-y:auto;background:var(--paper,#fff);color:var(--ink,#222);border-radius:14px;box-shadow:0 6px 28px rgba(0,0,0,.2);z-index:12;padding:12px}
#board.hidden{display:none}
#board h3{margin:0 26px 2px 2px;font-size:15px}
#board .k{font-size:11px;letter-spacing:.08em;text-transform:uppercase;opacity:.55;margin:0 34px 2px 2px}
#board .x{position:absolute;right:8px;top:8px;z-index:2;border:0;background:rgba(0,0,0,.06);width:28px;height:28px;border-radius:50%;font:inherit;font-size:16px;cursor:pointer;color:inherit}
#board .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:10px 0}
#board .grid img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;display:block;cursor:zoom-in;background:#ddd}
#board .grid img:first-child:nth-last-child(odd){grid-column:1 / -1;aspect-ratio:16/9}
#board .fin{display:flex;flex-direction:column;gap:5px;margin:10px 2px 4px}
#board .fin div{display:flex;align-items:center;gap:9px;font-size:12.5px;line-height:1.25}
#board .fin i{width:18px;height:18px;border-radius:50%;flex:none;box-shadow:0 0 0 1px rgba(0,0,0,.2)}
#board .fin b{font-weight:650}
#board .go{width:100%;border:0;border-radius:10px;padding:11px;font:inherit;font-weight:650;cursor:pointer;background:var(--accent,#3d4f4a);color:#fff}
#board .go.done{background:rgba(0,0,0,.07);color:inherit;cursor:default}
#board .note{font-size:11.5px;opacity:.65;margin:8px 2px 0;line-height:1.35}
#board-zoom{position:fixed;inset:0;background:rgba(0,0,0,.82);z-index:60;display:grid;place-items:center;cursor:zoom-out}
#board-zoom img{max-width:94vw;max-height:92vh;border-radius:8px}
@media (max-width:480px){#toolbar button{min-width:0;padding:8px 4px;font-size:10px;letter-spacing:-.01em}#toolbar{gap:0}}
@media (max-width:700px){#board{left:12px;right:12px;width:auto;top:auto;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);max-height:46vh;-webkit-overflow-scrolling:touch}
#board .grid{display:flex;gap:6px;overflow-x:auto;margin:8px 0}#board .grid img,#board .grid img:first-child:nth-last-child(odd){width:auto;height:78px;aspect-ratio:4/3;flex:none}}`;
document.head.appendChild(css);
const panel = document.createElement("div"); panel.id = "looks"; panel.className = "hidden"; document.body.appendChild(panel);
["keydown", "keyup", "pointerdown", "mousedown", "touchstart", "wheel", "click"].forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));
const btn = document.createElement("button"); btn.id = "btn-style"; btn.title = "White model and color schemes"; btn.innerHTML = "<span>◑</span>Style";
$("toolbar").insertBefore(btn, $("btn-layers") || $("btn-help") || null);
btn.onclick = (e) => { e.stopPropagation(); panel.classList.toggle("hidden"); btn.classList.toggle("on", !panel.classList.contains("hidden")); };
addEventListener("pointerdown", (e) => { if (!panel.contains(e.target) && !e.target.closest("#btn-style")) { panel.classList.add("hidden"); btn.classList.remove("on"); } });
function dotsOf(st) {
  if (st.board && st.board.photos && st.board.photos[0]) return `<span class="ph" style="background-image:url('${st.board.photos[0].thumb}')"></span>`;
  let d = st.dots;
  if (!d) { const p = Object.fromEntries(P2W.colors.parts().map((x) => [x.id, x.color])); d = [p.siding, p.island || p.cabinets, p.frontdoor || p.roof].filter(Boolean); }
  return `<span class="dots">${d.map((c) => `<i style="background:${c}"></i>`).join("")}</span>`;
}
// one-tap switch: white walkthrough <-> finished house (goes back to whichever finished look was last on)
let lastFinished = "designed", lastPicked = {};
const sw = document.createElement("div"); sw.id = "wf-switch"; sw.setAttribute("role", "group"); sw.setAttribute("aria-label", "White or finished house");
sw.innerHTML = '<button data-w="1">White</button><button data-w="0">Finished</button>'; document.body.appendChild(sw);
["pointerdown", "mousedown", "touchstart", "click"].forEach((ev) => sw.addEventListener(ev, (e) => e.stopPropagation()));
sw.querySelectorAll("button").forEach((b) => (b.onclick = () => {
  const toWhite = b.dataset.w === "1"; b.blur();
  if (toWhite === (current === "white")) return;
  hideBoard();
  if (toWhite) { lastPicked = { ...picked }; setStyle("white"); } else { const back = { ...lastPicked }; setStyle(lastFinished); if (Object.keys(back).length) { picked = back; setStyle(lastFinished, false, true); } }
}));
const placeSwitch = () => sw.style.setProperty("--wf-top", Math.round($("minimap").getBoundingClientRect().bottom + 10) + "px"); placeSwitch(); addEventListener("resize", placeSwitch);   // small screens: under the minimap, clear of the joystick
let designedDots = null;
function draw() {
  if (current !== "white") lastFinished = current;
  sw.querySelectorAll("button").forEach((b) => { const on = (b.dataset.w === "1") === (current === "white"); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
  panel.innerHTML = STYLES.map((s) => `<button data-id="${s.id}" class="${s.id === current ? "on" : ""}">${s.id === "designed" && !s.dots ? designedDots : dotsOf(s)}${s.name}${s.board ? '<span class="mb">mood board</span>' : ""}</button>`).join("") +
    finishRows() + `<div class="note">Colors are a preview. Final finishes are chosen with your builder.</div>`;
  panel.querySelectorAll(".chip").forEach((c) => (c.onclick = (e) => { e.stopPropagation(); pick(c.dataset.part, c.dataset.id); }));
  panel.querySelectorAll("button[data-id]:not(.chip)").forEach((b) => (b.onclick = () => {
    const st = STYLES.find((s) => s.id === b.dataset.id);
    if (st && st.board) { showBoard(st); panel.classList.add("hidden"); btn.classList.remove("on"); } else { hideBoard(); setStyle(b.dataset.id); }
  }));
  if (boardOf && !board.classList.contains("hidden")) drawBoard();
}
function finishRows() {
  if (!FIN || current === "white") return "";
  const partColor = Object.fromEntries(P2W.colors.parts().map((x) => [x.id, x.color]));
  return Object.entries(FIN.parts).map(([part, P]) => {
    const sel = picked[part] || "as-built", name = (P.options.find((o) => o.id === sel) || P.options[0]).name;
    return `<div class="frow"><div class="fl">${P.label} · <b>${name}</b></div><div class="chips">${P.options.map((o) =>
      `<button class="chip ${o.id === sel ? "sel" : ""}" data-part="${part}" data-id="${o.id}" title="${o.name}" style="${o.thumb ? `background-image:url('${o.thumb}')` : `background:${partColor[part] || "#ddd"}`}"></button>`).join("")}</div></div>`;
  }).join("");
}
// ---------------------------------------------------------------- mood board: the photos a look was read from
const board = document.createElement("div"); board.id = "board"; board.className = "hidden"; document.body.appendChild(board);
["keydown", "keyup", "pointerdown", "mousedown", "touchstart", "wheel", "click"].forEach((ev) => board.addEventListener(ev, (e) => e.stopPropagation()));
let boardOf = null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function drawBoard() {
  const st = boardOf, b = st.board, on = current === st.id;
  board.innerHTML = `<button class="x" title="Close">×</button><div class="k">Mood board</div><h3>${esc(st.name)}</h3>
    <div class="grid">${b.photos.map((p, i) => `<img src="${p.thumb}" data-i="${i}" alt="Inspiration photo ${i + 1}" loading="lazy">`).join("")}</div>
    <button class="go ${on ? "done" : ""}">${on ? "Showing this style ✓" : "Style my home like this"}</button>
    <div class="fin">${(b.finishes || []).map((f) => `<div><i style="background:${st.parts[f.part] || "#ccc"}"></i><span><b>${esc(f.label)}</b>${f.what ? " · " + esc(f.what) : ""}</span></div>`).join("")}</div>
    <div class="note">${b.notes ? esc(b.notes) + " " : ""}Colors are matched from the photos as a preview. Final finishes are chosen with your builder.${b.credit ? "<br>Photos: " + esc(b.credit) : ""}</div>`;
  board.querySelector(".x").onclick = hideBoard;
  board.querySelector(".go").onclick = () => { if (current !== st.id) setStyle(st.id); };
  board.querySelectorAll(".grid img").forEach((im) => (im.onclick = () => {
    const z = document.createElement("div"); z.id = "board-zoom"; z.innerHTML = `<img src="${b.photos[+im.dataset.i].src}" alt="">`;
    z.onclick = () => z.remove(); ["pointerdown", "mousedown", "touchstart", "wheel", "keydown"].forEach((ev) => z.addEventListener(ev, (e) => e.stopPropagation())); document.body.appendChild(z);
  }));
}
function showBoard(st) { boardOf = st; drawBoard(); board.classList.remove("hidden"); }
function hideBoard() { board.classList.add("hidden"); }
collect();
designedDots = dotsOf(STYLES[1]);                       // read while the house still shows its designed colors
setStyle(initial(), true);
if (/[#&]board=1/.test(location.hash)) { const st = STYLES.find((s) => s.id === current && s.board); if (st) showBoard(st); }
P2W.styles = { list: () => STYLES.map((s) => ({ id: s.id, name: s.name, board: !!s.board })), set: setStyle, get current() { return current; },
  board: (id) => { const st = STYLES.find((s) => s.id === id && s.board); if (st) showBoard(st); return !!st; },
  pick, get picked() { return { ...picked }; }, finishes: () => (FIN ? Object.fromEntries(Object.entries(FIN.parts).map(([k, v]) => [k, v.options.map((o) => o.id)])) : {}) };
P2W.stylesReady = true;
