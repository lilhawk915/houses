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
const ACCENT = /^(WindowVinyl|BlackMetal|Hardware|BlackGlass|DarkPlastic)/;
const KEEP = ["LM_site", "LM_ground"];                   // lawn, plants, walks stay as they are in every style

const file = await fetch("./data/schemes.json").then((r) => (r.ok ? r.json() : null)).catch(() => null) || {};
const STYLES = [
  { id: "white", name: "White model", dots: ["#f2f1ed", "#e4e3df", "#d2d1cd"] },
  { id: "designed", name: file.designed_name || "As designed", dots: file.designed_dots || null },
  ...(file.schemes || []).map((s) => ({ ...s, dots: s.dots || [s.parts.siding, s.parts.island || s.parts.cabinets, s.parts.frontdoor].filter(Boolean) })),
];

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
      snap.set(m, { color: m.color.clone(), map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, metalness: m.metalness, roughness: m.roughness, envMapIntensity: m.envMapIntensity });
    });
  });
}
function restore() {
  P2W.colors.reset();
  snap.forEach((s, m) => { m.color.copy(s.color); Object.assign(m, { map: s.map, normalMap: s.normalMap, roughnessMap: s.roughnessMap, metalnessMap: s.metalnessMap, metalness: s.metalness, roughness: s.roughness, envMapIntensity: s.envMapIntensity }); m.needsUpdate = true; });
}
function whiteOut() {
  snap.forEach((s, m) => {
    if (ACCENT.test(m.name)) return;                     // thin black parts stay black: they outline the windows and read well on white
    m.color.copy(WHITE); m.map = m.normalMap = m.roughnessMap = m.metalnessMap = null;
    if (s.metalness > 0.5) { m.roughness = Math.max(s.roughness, 0.4); m.needsUpdate = true; return; }   // metal has no baked light of its own: keep it mirroring the (now white) room
    m.metalness = 0; m.roughness = Math.max(s.roughness, 0.5); m.envMapIntensity = Math.min(s.envMapIntensity ?? 1, 0.35); m.needsUpdate = true;
  });
}
let current = null;
function setStyle(id, quiet) {
  const st = STYLES.find((s) => s.id === id) || STYLES[0];
  if (!snap.size) collect();
  restore();
  if (st.id === "white") whiteOut(); else if (st.parts) P2W.colors.apply(st.parts);
  current = st.id;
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
#looks{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);background:var(--paper,#fff);color:var(--ink,#222);border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.16);padding:6px;z-index:12;display:flex;flex-direction:column;min-width:230px;max-width:calc(100vw - 24px)}
#looks.hidden{display:none}
#looks button{border:0;background:transparent;font:inherit;font-weight:550;color:inherit;text-align:left;padding:9px 10px;border-radius:8px;cursor:pointer;display:flex;align-items:center;gap:10px}
#looks button:hover{background:rgba(0,0,0,.06)}
#looks button.on{background:rgba(0,0,0,.08)}
#looks button.on::after{content:"✓";margin-left:auto;padding-left:10px}
#looks .dots{display:flex;flex:none}
#looks .dots i{width:16px;height:16px;border-radius:50%;border:1.5px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.18);margin-left:-5px}
#looks .dots i:first-child{margin-left:0}
#looks .note{font-size:11.5px;opacity:.65;padding:6px 10px 4px;max-width:260px}`;
document.head.appendChild(css);
const panel = document.createElement("div"); panel.id = "looks"; panel.className = "hidden"; document.body.appendChild(panel);
["keydown", "keyup", "pointerdown", "mousedown", "touchstart", "wheel", "click"].forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));
const btn = document.createElement("button"); btn.id = "btn-style"; btn.title = "White model and color schemes"; btn.innerHTML = "<span>◑</span>Style";
$("toolbar").insertBefore(btn, $("btn-layers") || $("btn-help") || null);
btn.onclick = (e) => { e.stopPropagation(); panel.classList.toggle("hidden"); btn.classList.toggle("on", !panel.classList.contains("hidden")); };
addEventListener("pointerdown", (e) => { if (!panel.contains(e.target) && !e.target.closest("#btn-style")) { panel.classList.add("hidden"); btn.classList.remove("on"); } });
function dotsOf(st) {
  let d = st.dots;
  if (!d) { const p = Object.fromEntries(P2W.colors.parts().map((x) => [x.id, x.color])); d = [p.siding, p.island || p.cabinets, p.frontdoor || p.roof].filter(Boolean); }
  return `<span class="dots">${d.map((c) => `<i style="background:${c}"></i>`).join("")}</span>`;
}
let designedDots = null;
function draw() {
  panel.innerHTML = STYLES.map((s) => `<button data-id="${s.id}" class="${s.id === current ? "on" : ""}">${s.id === "designed" && !s.dots ? designedDots : dotsOf(s)}${s.name}</button>`).join("") +
    `<div class="note">Colors are a preview. Final finishes are chosen with your builder.</div>`;
  panel.querySelectorAll("button").forEach((b) => (b.onclick = () => setStyle(b.dataset.id)));
}
collect();
designedDots = dotsOf(STYLES[1]);                       // read while the house still shows its designed colors
setStyle(initial(), true);
P2W.styles = { list: () => STYLES.map((s) => ({ id: s.id, name: s.name })), set: setStyle, get current() { return current; } };
P2W.stylesReady = true;
