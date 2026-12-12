// Real reflections for the walk tour. Each room gets one snapshot of itself (a cube picture taken from the middle of
// the room with the baked light on). Shiny surfaces in that room mirror the snapshot: stainless, glass, counters,
// tile and floors. The snapshot is "box projected" onto the room's walls so a window's reflection sits where the
// window really is, instead of sliding around like a sky dome. Nothing is re-baked; turn off with ?refl=0.
import * as THREE from "three";

const wait = (ok) => new Promise((r) => { const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } }, 60); });
await wait(() => window.__p2w && window.__p2w.three && window.__p2w.three.houseRoot);
const { scene, renderer, pmrem, groups, P, floorAt, data, isTouch, houseRoot } = window.__p2w.three;
const IN = 0.0254, OFF = /[?&]refl=0/.test(location.search);

// how shiny each finish is: [match on material name, roughness, strength of the reflection]
const FINISH = [
  [/mirror/i, 0.02, 1.0, 1.0],
  [/^(black|hardware|darkplastic)/i, 0.38, 0.4, null],      // matte black stays black
  [/stainless/i, 0.24, 0.55, null],                         // full strength in a white kitchen turns steel white
  [/stainless|chrome|steel|hardware|faucet|lever|pull|metal(?!.*roof)/i, 0.18, 1.0, null],
  [/glass/i, 0.03, 1.0, null],
  [/quartz|granite|marble|counter/i, 0.12, 0.9, null],
  [/porcelain|ceramic|tub|toilet|sink|enamel/i, 0.10, 0.8, null],
  [/tile/i, 0.16, 0.8, null],
  [/lvp|hardwood|floor|plank/i, 0.24, 0.95, null],        // stronger than this washes the wood color out when you look down
  [/appliance|range|fridge|oven|washer|dryer/i, 0.25, 0.9, null],
  [/cabinet|island|door|trim/i, 0.42, 0.28, null],
];
const INDOOR = ["LM_walls", "LM_fixtures", "LM_furniture", "LM_door"];
const finishOf = (m) => FINISH.find((f) => f[0].test(m.name || "")) || (m.metalness > 0.3 ? [null, Math.max(0.15, m.roughness), 1.0, null] : null);

function patch(m) {            // specular from the room snapshot only (the baked light map already holds the diffuse light)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.bpMin = { value: m.userData.bpMin }; sh.uniforms.bpMax = { value: m.userData.bpMax }; sh.uniforms.bpPos = { value: m.userData.bpPos }; sh.uniforms.bpAmb = { value: m.userData.bpAmb };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBpWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 bpw = vec4( transformed, 1.0 );\n#ifdef USE_INSTANCING\n bpw = instanceMatrix * bpw;\n#endif\n vBpWorld = ( modelMatrix * bpw ).xyz; }");
    const pars = THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
      "reflectVec = inverseTransformDirection( reflectVec, viewMatrix );",
      `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
			{ vec3 wp = clamp( vBpWorld, bpMin + 0.01, bpMax - 0.01 );
			  vec3 fm = max( ( bpMax - wp ) / reflectVec, ( bpMin - wp ) / reflectVec );
			  reflectVec = normalize( wp + reflectVec * min( min( fm.x, fm.y ), fm.z ) - bpPos ); }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBpWorld;\nuniform vec3 bpMin; uniform vec3 bpMax; uniform vec3 bpPos; uniform float bpAmb;")
      .replace("#include <envmap_physical_pars_fragment>", pars)
      .replace("#include <lights_fragment_maps>", THREE.ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "iblIrradiance += getIBLIrradiance( geometryNormal ) * bpAmb;"));
  };
  m.customProgramCacheKey = () => "p2w-boxproj-2";
}

const probes = [];
function shoot(pos, px) {      // one cube snapshot of the room from pos, blurred into the form shiny materials read
  const rt = new THREE.WebGLCubeRenderTarget(px, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.08, 300, rt); cam.position.copy(pos); scene.add(cam);
  cam.update(renderer, scene); scene.remove(cam);
  const env = pmrem.fromCubemap(rt.texture).texture; rt.dispose();
  return env;
}
function refresh() {           // colors changed (style switch): retake every snapshot so mirrors show the new colors
  const hidden = [];
  ["LM_roof", "LM_ceilings", "LM_furniture"].forEach((g) => { if (groups[g] && !groups[g].visible) { hidden.push(groups[g]); groups[g].visible = true; } });
  const tm = renderer.toneMapping, rtgt = renderer.getRenderTarget(); renderer.toneMapping = THREE.NoToneMapping;
  const mats = window.__p2w.mats();
  for (const p of probes) {
    const old = p.env; p.env = shoot(p.pos, p.px);
    for (const m of mats) if (m.envMap === old) m.envMap = p.env;
    old.dispose();
  }
  renderer.toneMapping = tm; renderer.setRenderTarget(rtgt); hidden.forEach((g) => (g.visible = false));
}
function build() {
  const size = isTouch ? 128 : 256, small = isTouch ? 64 : 128;
  const upRay = new THREE.Raycaster(); upRay.far = 8;
  const ceil = []; if (groups.LM_ceilings) groups.LM_ceilings.traverse((o) => { if (o.isMesh) ceil.push(o); });
  const hidden = [];
  ["LM_roof", "LM_ceilings", "LM_furniture"].forEach((g) => { if (groups[g] && !groups[g].visible) { hidden.push(groups[g]); groups[g].visible = true; } });
  scene.updateMatrixWorld(true);
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  for (const r of data.rooms) {
    if ((r.sqft || 0) < 18) continue;
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    const [cx, cy] = r.label || [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const fz = floorAt(cx, cy), pos = P(cx, cy, fz + 54);
    upRay.set(pos, new THREE.Vector3(0, 1, 0)); const hit = upRay.intersectObjects(ceil, false)[0];
    const top = pos.y + (hit ? hit.distance : 54 * IN);
    const a = P(Math.min(...xs), Math.min(...ys), fz), b = P(Math.max(...xs), Math.max(...ys), fz);
    const px = r.sqft >= 110 ? size : small, env = shoot(pos, px);
    probes.push({ room: r, env, px, pos, min: new THREE.Vector3(Math.min(a.x, b.x), a.y, Math.min(a.z, b.z)), max: new THREE.Vector3(Math.max(a.x, b.x), top, Math.max(a.z, b.z)) });
  }
  renderer.toneMapping = tm; hidden.forEach((g) => (g.visible = false));
}
function probeFor(c) {        // the room that holds this point, else the nearest snapshot
  let best = null, bd = 1e9;
  for (const p of probes) {
    const d = Math.max(p.min.x - c.x, 0, c.x - p.max.x) + Math.max(p.min.z - c.z, 0, c.z - p.max.z) + 0.3 * Math.max(p.min.y - c.y, 0, c.y - p.max.y) + 1e-4 * p.pos.distanceTo(c);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
function assign() {
  // The GLB merges each finish house-wide (every mirror is one mesh), so split each shiny mesh by room:
  // triangles are sorted by the room they sit in, and each room's run of triangles gets that room's snapshot.
  const cache = new Map(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let n = 0;
  const copy = (m, pi) => {
    const f = finishOf(m), p = probes[pi], k = m.uuid + "|" + pi; let x = cache.get(k);
    if (!x) {
      x = m.clone(); x.color = m.color;                      // same Color object: the color editor recolors every copy at once
      x.envMap = p.env; x.envMapIntensity = f[2]; x.roughness = Math.min(m.roughness, f[1]);
      if (f[3] != null) x.metalness = f[3];
      const was = m.metalness > 0.3 || m.roughness < 0.25;
      x.userData = { ...m.userData, bpMin: p.min, bpMax: p.max, bpPos: p.pos, bpAmb: was ? (m.metalness > 0.3 ? 0.55 : 0.18) / f[2] : 0 };   // keeps the small fill light glossy parts had before
      patch(x); cache.set(k, x); n++;
    }
    return x;
  };
  INDOOR.forEach((g) => groups[g] && groups[g].traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material) || !finishOf(o.material)) return;
    const geo = o.geometry, pos = geo.attributes.position; if (!pos) return;
    o.updateWorldMatrix(true, false);
    const idx = geo.index ? geo.index.array : null, nt = (idx ? idx.length : pos.count) / 3;
    const of = new Uint8Array(nt); const used = new Set();
    for (let t = 0; t < nt; t++) {
      const i0 = idx ? idx[3 * t] : 3 * t, i1 = idx ? idx[3 * t + 1] : 3 * t + 1, i2 = idx ? idx[3 * t + 2] : 3 * t + 2;
      a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
      a.add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(o.matrixWorld);
      of[t] = probes.indexOf(probeFor(a)); used.add(of[t]);
    }
    if (used.size === 1 || o.material.transparent) { o.material = copy(o.material, o.material.transparent ? probes.indexOf(probeFor(new THREE.Box3().setFromObject(o).getCenter(a))) : of[0]); return; }
    const order = [...used].sort((x, y) => x - y), out = new (pos.count > 65535 ? Uint32Array : Uint16Array)(nt * 3);
    const base = o.material, mats = []; let w = 0; geo.clearGroups();
    for (const pi of order) {
      const start = w;
      for (let t = 0; t < nt; t++) if (of[t] === pi) { out[w++] = idx ? idx[3 * t] : 3 * t; out[w++] = idx ? idx[3 * t + 1] : 3 * t + 1; out[w++] = idx ? idx[3 * t + 2] : 3 * t + 2; }
      geo.addGroup(start, w - start, mats.length); mats.push(copy(base, pi));
    }
    geo.setIndex(new THREE.BufferAttribute(out, 1)); o.material = mats;
  }));
  return n;
}
if (!OFF) {
  await wait(() => { let ok = true; houseRoot.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.lightMap && !(m.lightMap.image && m.lightMap.image.width)) ok = false; }); }); return ok; });
  const t0 = performance.now(); build(); const n = assign();
  window.__p2w.reflections = { rooms: probes.length, materials: n, ms: Math.round(performance.now() - t0), refresh };
} else window.__p2w.reflections = { off: true };
window.__p2w.reflectionsReady = true;
