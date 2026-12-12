// 360-photo walkthrough (Matterport / Foyr style): one path-traced 360 per spot, click the floor circles to move.
import * as THREE from "three";

const $ = (id) => document.getElementById(id);
const IN = 0.0254;
const isTouch = matchMedia("(pointer: coarse)").matches;

function fail(why) {
  $("load-title").textContent = "The walkthrough couldn't open";
  $("load-sub").innerHTML = why + '<br><br><button onclick="location.reload()" style="padding:8px 16px;border:0;border-radius:8px;background:#c9d3c3;font:inherit;cursor:pointer">Try again</button>';
}

let data;
try { data = await fetch("data/tour.json").then((r) => { if (!r.ok) throw new Error("tour.json " + r.status); return r.json(); }); }
catch (e) { fail("The tour data didn't load (" + e.message + ")."); throw e; }
document.title = data.name + " — 3D Walkthrough";
$("house-name").textContent = data.name;
if (data.note) { const n = document.createElement("div"); n.className = "note"; n.textContent = data.note; $("top").appendChild(n); }
const S = Object.fromEntries(data.spots.map((s) => [s.id, s]));

// ---------------------------------------------------------------- renderer
const canvas = $("c");
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); }
catch (e) { fail("This browser has 3D graphics (WebGL) turned off."); throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const hiOK = !isTouch && renderer.capabilities.maxTextureSize >= 4096;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 500);
camera.rotation.order = "YXZ";
let baseFov = innerWidth < innerHeight ? 85 : 75, yaw = 0, pitch = -0.05;
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); drawMap();
}

// two spheres: the current 360 and the next one fading in over it
const geo = new THREE.SphereGeometry(100, 96, 48); geo.scale(-1, 1, 1);
const mkSphere = (order) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 1, depthWrite: false, depthTest: false }));
  m.rotation.y = -Math.PI / 2;        // image centre -> plan +Y (three -Z)
  m.renderOrder = order; scene.add(m); return m;
};
let A = mkSphere(0), B = mkSphere(1); B.visible = false;

// ---------------------------------------------------------------- floor circles for every spot you can move to
const ringGeo = new THREE.RingGeometry(0.2, 0.27, 48).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(0.2, 48).rotateX(-Math.PI / 2);
const hot = new THREE.Group(); hot.renderOrder = 5; scene.add(hot);
function planToWorld(dx, dy, dz) { return new THREE.Vector3(dx * IN, dz * IN, -dy * IN); }
function buildHotspots(s) {
  hot.clear();
  for (const id of s.links) {
    const t = S[id], dx = t.xy[0] - s.xy[0], dy = t.xy[1] - s.xy[1], d = Math.hypot(dx, dy);
    const g = new THREE.Group();
    const mr = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
    const md = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthTest: false, depthWrite: false });
    const r = new THREE.Mesh(ringGeo, mr), c = new THREE.Mesh(discGeo, md); r.renderOrder = c.renderOrder = 6;
    g.add(r, c);
    g.position.copy(planToWorld(dx, dy, (t.z || 0) - s.eye + 0.5));
    g.scale.setScalar(Math.max(1, d / 220));
    g.userData = { id, mr, md };
    hot.add(g);
  }
}

// ---------------------------------------------------------------- 360 images: phone size first, full size on desktop
const loader = new THREE.TextureLoader(), cache = new Map();
function tex(id, hi = hiOK) {
  const key = id + (hi ? "" : "|m");
  if (!cache.has(key)) cache.set(key, new Promise((res, rej) => loader.load(`panos/${hi ? "" : "m/"}${id}.jpg`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; res(t);
  }, undefined, () => rej(new Error(id + ".jpg")))));
  return cache.get(key);
}
function prune(keep) {
  for (const [k, p] of cache) if (!keep.has(k.split("|")[0])) { p.then((t) => t.dispose()).catch(() => {}); cache.delete(k); }
}

// ---------------------------------------------------------------- moving between spots
let cur = null, busy = false;
const order = (() => {                       // walk order: depth-first from the front yard, nearest first
  const out = [], seen = new Set();
  const visit = (id) => {
    seen.add(id); out.push(id);
    const s = S[id];
    [...s.links].sort((a, b) => Math.hypot(S[a].xy[0] - s.xy[0], S[a].xy[1] - s.xy[1]) - Math.hypot(S[b].xy[0] - s.xy[0], S[b].xy[1] - s.xy[1]))
      .forEach((n) => { if (!seen.has(n)) visit(n); });
  };
  visit(data.start); data.spots.forEach((s) => { if (!seen.has(s.id)) visit(s.id); });
  return out;
})();
const yawTo = (a, b) => Math.atan2(-(b.xy[0] - a.xy[0]), b.xy[1] - a.xy[1]);
const ease = (u) => u * u * (3 - 2 * u);
const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (t) => { const u = Math.min(1, (t - t0) / ms); f(ease(u)); u < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
const angDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

async function go(id, { face = null, instant = false } = {}) {
  if (busy || (cur && id === cur.id)) return;
  busy = true;
  const t = S[id], from = cur;
  let texture;
  try { texture = await (hiOK && !cache.has(id) && !instant ? Promise.race([tex(id), tex(id, false)]) : tex(id)); }
  catch (e) { busy = false; hint("Couldn't load that spot"); return; }
  if (from && !instant) {
    const want = face ?? yawTo(from, t), y0 = yaw, dy = angDiff(y0, want), p0 = pitch;
    if (Math.abs(dy) > 0.35) await anim(Math.min(700, 250 + Math.abs(dy) * 260), (u) => { yaw = y0 + dy * u; pitch = p0 * (1 - u); });
    B.material.map = texture; B.material.opacity = 0; B.material.needsUpdate = true; B.visible = true;
    hot.visible = false;
    const f0 = camera.fov;
    await anim(750, (u) => { camera.fov = f0 - 14 * u; B.material.opacity = u; camera.updateProjectionMatrix(); });
    [A, B] = [B, A]; B.visible = false; A.renderOrder = 0; B.renderOrder = 1;
    cur = t; buildHotspots(t); hot.visible = true; hot.children.forEach((g) => (g.userData.mr.opacity = 0));
    await anim(450, (u) => { camera.fov = f0 - 14 * (1 - u); camera.updateProjectionMatrix(); hot.children.forEach((g) => (g.userData.mr.opacity = 0.9 * u)); });
  } else {
    A.material.map = texture; A.material.needsUpdate = true; cur = t; buildHotspots(t);
    if (face != null) yaw = face;
  }
  $("room-name").textContent = t.room; $("rooms").value = t.room;
  drawMap(); busy = false;
  if (hiOK) tex(id).then((hi) => { if (cur === t && A.material.map !== hi) { A.material.map = hi; A.material.needsUpdate = true; } });
  const keep = new Set([id, ...t.links, order[(order.indexOf(id) + 1) % order.length]]);
  keep.forEach((k) => tex(k, false)); prune(new Set([...keep, ...(from ? [from.id] : [])]));
  try { history.replaceState(null, "", "#" + id); } catch (e) {}
}

// ---------------------------------------------------------------- look around: drag, wheel / pinch zoom, click to move
const ptrs = new Map(); let downAt = null, pinch0 = 0, fov0 = 75;
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 1) downAt = { x: e.clientX, y: e.clientY, moved: 0 };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); fov0 = camera.fov; }
  stopPlay();
});
canvas.addEventListener("pointermove", (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) { hover(e); return; }
  if (ptrs.size === 2) {
    ptrs.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...ptrs.values()];
    setFov(fov0 * pinch0 / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]))); if (downAt) downAt.moved = 99; return;
  }
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  const k = (camera.fov * Math.PI / 180) / innerHeight;
  yaw += dx * k; pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * k));
  if (downAt) downAt.moved += Math.abs(dx) + Math.abs(dy);
  canvas.classList.add("drag");
});
const up = (e) => {
  ptrs.delete(e.pointerId); canvas.classList.remove("drag");
  if (downAt && downAt.moved < 8 && ptrs.size === 0) clickAt(e.clientX, e.clientY);
  if (ptrs.size === 0) downAt = null;
};
canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
canvas.addEventListener("wheel", (e) => { e.preventDefault(); setFov(camera.fov * Math.exp(e.deltaY * 0.001)); }, { passive: false });
function setFov(f) { camera.fov = baseFov = Math.max(35, Math.min(100, f)); camera.updateProjectionMatrix(); }

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function spotAt(x, y) {     // the floor circle under the pointer (screen distance, so small far circles are easy to hit)
  let best = null, bd = 1e9;
  for (const g of hot.children) {
    const p = g.getWorldPosition(new THREE.Vector3()).project(camera);
    if (p.z > 1) continue;
    const sx = (p.x + 1) / 2 * innerWidth, sy = (1 - p.y) / 2 * innerHeight, d = Math.hypot(sx - x, sy - y);
    if (d < bd) { bd = d; best = g; }
  }
  return bd < (isTouch ? 56 : 44) ? best : null;
}
function clickAt(x, y) {
  if (busy) return;
  const g = spotAt(x, y);
  if (g) { go(g.userData.id); return; }
  ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const d = ray.ray.direction, az = Math.atan2(-d.x, -d.z);       // clicked toward the floor: go to the spot that way
  if (d.y > 0.15) return;
  let pick = null, pd = 0.5;
  for (const id of cur.links) { const a = Math.abs(angDiff(az, yawTo(cur, S[id]))); if (a < pd) { pd = a; pick = id; } }
  if (pick) go(pick);
}
let lastHot = null;
function hover(e) {
  const g = spotAt(e.clientX, e.clientY);
  if (g !== lastHot) {
    if (lastHot) { lastHot.userData.md.opacity = 0.22; }
    if (g) { g.userData.md.opacity = 0.55; }
    lastHot = g; canvas.classList.toggle("hot", !!g);
  }
}

// ---------------------------------------------------------------- toolbar: previous / play / next, rooms, full screen
let playing = false, playTimer = 0;
const step = (k) => { const i = order.indexOf(cur.id); return order[(i + k + order.length) % order.length]; };
$("b-prev").onclick = () => { stopPlay(); go(step(-1)); };
$("b-next").onclick = () => { stopPlay(); go(step(1)); };
$("b-play").onclick = () => (playing ? stopPlay() : startPlay());
function startPlay() { playing = true; $("play-ico").textContent = "❚❚"; $("b-play").querySelector(".lbl").textContent = "Pause"; playTimer = 0; }
function stopPlay() { if (!playing) return; playing = false; $("play-ico").textContent = "▶"; $("b-play").querySelector(".lbl").textContent = "Play"; }
const rooms = []; order.forEach((id) => { if (!rooms.includes(S[id].room)) rooms.push(S[id].room); });
$("rooms").innerHTML = rooms.map((r) => `<option>${r}</option>`).join("");
$("rooms").onchange = (e) => { stopPlay(); go(order.find((id) => S[id].room === e.target.value)); };
$("b-full").onclick = () => { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else (d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen || (() => {})).call(d.documentElement); };
addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight") { stopPlay(); go(step(1)); }
  else if (e.key === "ArrowLeft") { stopPlay(); go(step(-1)); }
  else if (e.key === " ") { e.preventDefault(); playing ? stopPlay() : startPlay(); }
});

// ---------------------------------------------------------------- floor-plan map with every spot
const map = $("map"), mctx = map.getContext("2d");
const allPts = data.walls.flat().concat(data.spots.map((s) => s.xy));
const bx0 = Math.min(...allPts.map((p) => p[0])), bx1 = Math.max(...allPts.map((p) => p[0]));
const by0 = Math.min(...allPts.map((p) => p[1])), by1 = Math.max(...allPts.map((p) => p[1]));
let M = null;
function drawMap() {
  if (!cur) return;
  const dpr = Math.min(devicePixelRatio, 2), w = map.clientWidth, h = map.clientHeight;
  map.width = w * dpr; map.height = h * dpr; mctx.setTransform(dpr, 0, 0, dpr, 0, 0); mctx.clearRect(0, 0, w, h);
  const pad = 14, k = Math.min((w - 2 * pad) / (bx1 - bx0), (h - 2 * pad) / (by1 - by0));
  const ox = (w - (bx1 - bx0) * k) / 2, oy = (h - (by1 - by0) * k) / 2;
  M = { k, T: (x, y) => [ox + (x - bx0) * k, h - oy - (y - by0) * k] };
  mctx.fillStyle = "rgba(29,35,32,.06)";
  for (const r of data.rooms) { mctx.beginPath(); r.polygon.forEach((p, i) => mctx[i ? "lineTo" : "moveTo"](...M.T(...p))); mctx.fill(); }
  mctx.fillStyle = "#2b302d";
  for (const ring of data.walls) { mctx.beginPath(); ring.forEach((p, i) => mctx[i ? "lineTo" : "moveTo"](...M.T(...p))); mctx.closePath(); mctx.fill(); }
  const [cx, cy] = M.T(...cur.xy), half = (camera.fov * camera.aspect) * Math.PI / 360, a = -yaw - Math.PI / 2;
  mctx.fillStyle = "rgba(62,74,68,.28)"; mctx.beginPath(); mctx.moveTo(cx, cy); mctx.arc(cx, cy, 34, a - Math.min(half, 1.2), a + Math.min(half, 1.2)); mctx.fill();
  for (const s of data.spots) {
    const [x, y] = M.T(...s.xy), me = s === cur;
    mctx.beginPath(); mctx.arc(x, y, me ? 6 : 4.5, 0, Math.PI * 2);
    mctx.fillStyle = me ? "#d2553f" : "#3e4a44"; mctx.fill(); mctx.lineWidth = 1.5; mctx.strokeStyle = "#fff"; mctx.stroke();
  }
}
map.addEventListener("click", (e) => {
  if (!M) return;
  const r = map.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let best = null, bd = 22;
  for (const s of data.spots) { const [sx, sy] = M.T(...s.xy), d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = s; } }
  if (best) { stopPlay(); go(best.id); }
});

// ---------------------------------------------------------------- whole house from above (dollhouse picture, one per floor)
const D = data.doll;
if (!D || !D.levels || !D.levels.length) $("b-doll").remove();
else {
  const ov = $("doll"), img = $("doll-img"), dots = $("doll-dots"), wrap = $("doll-wrap");
  let lv = 0;
  const fit = () => {                                    // largest picture that fits the stage at the picture's own shape
    const hh = $("doll-head").getBoundingClientRect().height, aw = innerWidth - 24, ah = innerHeight - hh - 28;
    const w = Math.max(160, Math.min(aw, ah * D.ar));
    wrap.style.width = w + "px"; wrap.style.height = w / D.ar + "px";
  };
  const show = (k) => {
    lv = k; const L = D.levels[k];
    img.src = L.image;
    [...$("doll-tabs").children].forEach((b, i) => b.classList.toggle("on", i === k));
    dots.innerHTML = "";
    for (const [id, [u, v]] of Object.entries(L.spots)) {
      if (!S[id]) continue;
      const b = document.createElement("button"); b.className = "dd" + (cur && cur.id === id ? " me" : "");
      b.style.left = u * 100 + "%"; b.style.top = v * 100 + "%";
      b.innerHTML = `<span>${S[id].room}${cur && cur.id === id ? " · you are here" : ""}</span>`; b.title = S[id].room;
      b.onclick = () => { closeDoll(); go(id); };
      dots.appendChild(b);
    }
  };
  if (D.levels.length > 1) D.levels.forEach((L, i) => {
    const b = document.createElement("button"); b.textContent = L.name; b.onclick = () => show(i); $("doll-tabs").appendChild(b);
  });
  window.openDoll = () => {
    stopPlay();
    const k = cur ? D.levels.findIndex((L) => L.spots[cur.id]) : -1;
    show(k >= 0 ? k : D.levels.findIndex((L) => L.main) >= 0 ? D.levels.findIndex((L) => L.main) : 0);
    ov.classList.remove("off"); ov.setAttribute("aria-hidden", "false"); fit();
  };
  window.closeDoll = () => { ov.classList.add("off"); ov.setAttribute("aria-hidden", "true"); };
  $("b-doll").onclick = openDoll; $("doll-close").onclick = closeDoll;
  addEventListener("resize", () => { if (!ov.classList.contains("off")) fit(); });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDoll();
    else if (e.key === "h" || e.key === "H") ov.classList.contains("off") ? openDoll() : closeDoll();
  });
  new Image().src = D.levels[0].image;                  // warm the cache so it opens instantly
}
function closeDoll() { window.closeDoll && window.closeDoll(); }

function hint(t, ms = 3200) { const h = $("hint"); h.textContent = t; h.classList.remove("hidden"); clearTimeout(hint.t); hint.t = setTimeout(() => h.classList.add("hidden"), ms); }

// ---------------------------------------------------------------- loop
let last = performance.now(), mapTick = 0;
function frame(t) {
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  if (playing && !busy) {
    yaw += dt * 0.16; playTimer += dt;
    if (playTimer > 6) { playTimer = 0; const n = step(1); go(n); }
  }
  camera.rotation.set(pitch, yaw, 0);
  if ((mapTick += dt) > 0.1) { mapTick = 0; drawMap(); }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

addEventListener("resize", resize); resize();
const startId = (location.hash.slice(1) && S[location.hash.slice(1)]) ? location.hash.slice(1) : data.start;
$("load-bar").style.width = "40%";
await go(startId, { instant: true, face: S[startId].face ?? 0 });
$("load-bar").style.width = "100%";
$("loading").classList.add("done"); setTimeout(() => $("loading").remove(), 600);
camera.fov = baseFov; camera.updateProjectionMatrix();
requestAnimationFrame(frame);
hint(isTouch ? "Drag to look around · tap a circle to move" : "Drag to look around · click a circle on the floor to move");
