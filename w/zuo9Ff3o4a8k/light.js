// Light polish for the walk tour, no re-bake needed. Turn off with ?light=0.
//  1. Glow: light fixtures and bright windows get a soft halo. A small extra picture is drawn each frame with
//     everything black except the bulbs, shades and the sky seen through windows; it is blurred and added on top.
//     Walls still hide lights behind them, because the black pass keeps the real depth.
//  2. White balance: the baked indoor light is warm (warm bulbs + oak floor bounce), so white walls read beige.
//     Indoor surfaces get part of that cast taken out.
//  3. Exposure: a little brighter indoors, normal outdoors, eased as you walk through a door.
import * as THREE from "three";

const wait = (ok) => new Promise((r) => { const t = setInterval(() => { if (ok()) { clearInterval(t); r(); } }, 60); });
await wait(() => window.__p2w && window.__p2w.reflectionsReady);
const P2W = window.__p2w, { scene, renderer, camera, groups, isTouch, houseRoot } = P2W.three;
const q = new URLSearchParams(location.search);
const OFF = q.get("light") === "0";
const CFG = { glow: +(q.get("glow") ?? 0.42), sky: +(q.get("sky") ?? 0.3), wb: +(q.get("wb") ?? 0.88), indoor: +(q.get("ev") ?? 1.5), outdoor: 1.0,
  ao: +(q.get("ao") ?? 0), aoR: +(q.get("aor") ?? 0.13) };   // extra contact shadows: off. The bake already has them, and at half size they drew dotted lines along trim and dark bands in corners (?ao=0.35 to see)

// ---------------------------------------------------------------- 2. white balance (indoor groups only)
const CEIL_LIFT = (+(q.get("ceil") ?? 1.3)).toFixed(3);      // house rule: ceilings are white. All color is taken out of the light on them, and the dim parts are lifted
const INDOOR = ["LM_walls", "LM_ceilings", "LM_fixtures", "LM_furniture"];
function whiteBalance() {
  // measured cast on white drywall in the Blake bake is about (1.00, 0.90, 0.78); take CFG.wb of it out, keep brightness
  const cast = new THREE.Vector3(1.0, 0.90, 0.78), g = new THREE.Vector3(1, 1, 1).divide(cast).lerp(new THREE.Vector3(1, 1, 1), 1 - CFG.wb);
  const lum = 0.2126 * cast.x * g.x + 0.7152 * cast.y * g.y + 0.0722 * cast.z * g.z, lum0 = 0.2126 * cast.x + 0.7152 * cast.y + 0.0722 * cast.z;
  g.multiplyScalar(lum0 / lum);
  THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(
    "vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;",
    `vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;\n\t\t#ifdef P2W_INDOOR\n\t\tlightMapIrradiance *= vec3( ${g.x.toFixed(4)}, ${g.y.toFixed(4)}, ${g.z.toFixed(4)} );\n\t\t#endif\n\t\t#ifdef P2W_WHITE\n\t\tlightMapIrradiance = vec3( 0.985, 0.992, 1.025 ) * pow( max( dot( lightMapIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0 ), 0.80 );\n\t\t#endif`);
  // ceilings: the last step before the screen. Whatever tinted them (warm bulbs, floor bounce, blue sky), only brightness is kept
  THREE.ShaderChunk.opaque_fragment = `#ifdef P2W_CEIL\n\toutgoingLight = vec3( ${CEIL_LIFT} * pow( max( dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0 ), 0.70 ) );\n#endif\n` + THREE.ShaderChunk.opaque_fragment;
  INDOOR.forEach((k) => groups[k] && groups[k].traverse((o) => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.lightMap && !(m.defines && "P2W_INDOOR" in m.defines)) { m.defines = { ...(m.defines || {}), P2W_INDOOR: "", ...(/^Ceiling/.test(m.name) ? { P2W_CEIL: "" } : {}) }; m.needsUpdate = true; } });
  }));
  return g.toArray().map((v) => +v.toFixed(3));
}

// ---------------------------------------------------------------- 1. glow
const glowMeshes = [], seeThrough = [];
houseRoot.traverse((o) => {
  if (!o.isMesh) return;
  const ms = Array.isArray(o.material) ? o.material : [o.material];
  const lit = ms.some((m) => (m.emissive && m.emissive.getHex() > 0 && m.emissiveIntensity > 0) || (m.isMeshBasicMaterial && /glow/i.test(o.parent ? o.parent.name : "")));
  if (lit) { glowMeshes.push(o); o.layers.enable(1); } else if (ms.some((m) => m.transparent)) seeThrough.push(o);
});
const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
const glowCam = camera.clone(); glowCam.layers.set(1);
let W = 0, H = 0, src, lv = [];
const fsScene = new THREE.Scene(), fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const blurMat = new THREE.ShaderMaterial({
  uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
  vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  fragmentShader: `varying vec2 v; uniform sampler2D t; uniform vec2 d;
    void main(){ vec3 c = texture2D(t, v).rgb * 0.227027;
      c += (texture2D(t, v + d * 1.3846).rgb + texture2D(t, v - d * 1.3846).rgb) * 0.316216;
      c += (texture2D(t, v + d * 3.2308).rgb + texture2D(t, v - d * 3.2308).rgb) * 0.070270;
      gl_FragColor = vec4(c, 1.0); }`,
});
const addMat = new THREE.ShaderMaterial({
  uniforms: { a: { value: null }, b: { value: null }, c: { value: null }, k: { value: CFG.glow } },
  depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, toneMapped: false,
  vertexShader: blurMat.vertexShader,
  fragmentShader: `varying vec2 v; uniform sampler2D a; uniform sampler2D b; uniform sampler2D c; uniform float k;
    void main(){ vec3 g = texture2D(a, v).rgb * 0.5 + texture2D(b, v).rgb * 0.8 + texture2D(c, v).rgb * 1.0;
      gl_FragColor = vec4(g * k, 1.0); }`,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blurMat); quad.frustumCulled = false; fsScene.add(quad);
const rt = (w, h, depth) => { w = Math.max(2, w | 0); h = Math.max(2, h | 0);
  const o = { depthBuffer: !!depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  if (depth) { o.depthTexture = new THREE.DepthTexture(w, h); o.depthTexture.type = THREE.UnsignedIntType; o.depthTexture.minFilter = o.depthTexture.magFilter = THREE.NearestFilter; }
  return new THREE.WebGLRenderTarget(w, h, o); };
// 4. contact shadows: the bake holds the big soft shadows; this adds the small dark line where a chair leg meets the
//    floor or a cabinet meets the wall. It reads the depth picture from the black pass above (no extra house render).
const aoMat = new THREE.ShaderMaterial({
  uniforms: { tD: { value: null }, P: { value: new THREE.Matrix4() }, Pi: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, R: { value: CFG.aoR }, K: { value: CFG.ao } },
  depthTest: false, depthWrite: false, vertexShader: blurMat.vertexShader,
  fragmentShader: `varying vec2 v; uniform sampler2D tD; uniform mat4 P; uniform mat4 Pi; uniform vec2 px; uniform float R; uniform float K;
    vec3 vp(vec2 uv){ float d = texture2D(tD, uv).x; vec4 c = Pi * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return c.xyz / c.w; }
    void main(){
      if (texture2D(tD, v).x >= 0.99999) { gl_FragColor = vec4(1.0); return; }
      vec3 p = vp(v);
      // the surface's slope, from whichever side continues it in a straight line. At a step (the edge of a trim board) neither
      // side does: such a pixel gets no shadow at all, or every second one along the edge would turn into a dark dot.
      vec2 ex = vec2(px.x, 0.0), ey = vec2(0.0, px.y);
      vec3 xa = vp(v + ex), xb = vp(v - ex), ya = vp(v + ey), yb = vp(v - ey);
      float exa = abs(vp(v + 2.0 * ex).z - 2.0 * xa.z + p.z), exb = abs(vp(v - 2.0 * ex).z - 2.0 * xb.z + p.z);
      float eya = abs(vp(v + 2.0 * ey).z - 2.0 * ya.z + p.z), eyb = abs(vp(v - 2.0 * ey).z - 2.0 * yb.z + p.z);
      vec3 dx = exa < exb ? xa - p : p - xb, dy = eya < eyb ? ya - p : p - yb;
      float sure = 1.0 - smoothstep(0.0015, 0.004, max(min(exa, exb), min(eya, eyb)) / max(-p.z, 0.5));
      vec3 n = normalize(cross(dx, dy)); if (n.z < 0.0) n = -n;
      vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), b = cross(n, t);
      float ang = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float ndv = dot(n, normalize(-p));                       // surfaces seen edge-on have unreliable depth: ease off there
      float occ = 0.0, bias = (0.022 + 0.004 * -p.z) / max(ndv, 0.3);      // taller than a trim board: those have their shadow in the bake
      for (int i = 0; i < 12; i++) {
        float fi = float(i), r = sqrt((fi + 0.5) / 12.0), a = ang + fi * 2.39996;
        vec3 dir = cos(a) * r * t + sin(a) * r * b + sqrt(1.0 - r * r) * n;
        vec3 sp = p + dir * R * mix(0.3, 1.0, (fi + 1.0) / 12.0);
        vec4 qv = P * vec4(sp, 1.0); vec2 suv = qv.xy / qv.w * 0.5 + 0.5;
        vec3 d = vp(suv) - p; float len = length(d), dn = dot(d, n);       // how far the real surface there rises above this one
        occ += step(bias, dn) * (1.0 - smoothstep(R, R * 1.8, len)) * clamp(dn / max(len, 1e-4) * 1.6, 0.0, 1.0);
      }
      float fade = (1.0 - smoothstep(5.0, 9.0, -p.z)) * smoothstep(0.2, 0.5, ndv) * sure;           // far away a pixel is wider than the shadow: only noise
      gl_FragColor = vec4(vec3(1.0 - K * fade * occ / 12.0), 1.0); }`,
});
const mulMat = new THREE.ShaderMaterial({
  uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
  vertexShader: blurMat.vertexShader, fragmentShader: "varying vec2 v; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t, v).rgb, 1.0); }",
});
let aoA, aoB;
function sizeTargets() {
  const s = renderer.getDrawingBufferSize(new THREE.Vector2());
  if (s.x === W && s.y === H) return;
  W = s.x; H = s.y; [src, aoA, aoB, ...lv.flat()].forEach((t) => t && t.dispose());
  const base = isTouch ? 3 : 2;
  src = rt(W / base, H / base, true); aoA = rt(W / base, H / base); aoB = rt(W / base, H / base);
  lv = [2, 4, 8].map((f) => [rt(W / base / f, H / base / f), rt(W / base / f, H / base / f)]);
}
let skyK = 0, ev = renderer.toneMappingExposure, last = performance.now(), busy = false;
function pass(mat, from, to, dx, dy) {
  quad.material = mat; if (mat === blurMat) { blurMat.uniforms.t.value = from.texture; blurMat.uniforms.d.value.set(dx, dy); }
  renderer.setRenderTarget(to); renderer.render(fsScene, fsCam);
}
function afterRender() {
  if (busy) return; busy = true;
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  const open = !(groups.LM_ceilings && groups.LM_ceilings.visible && (!groups.LM_roof || groups.LM_roof.visible));     // dollhouse / roof off
  const inside = !open && !!P2W.roomAt(P2W.me.x, P2W.me.y);
  // 3. exposure eases toward the indoor or outdoor value
  ev += ((inside ? CFG.indoor : CFG.outdoor) - ev) * Math.min(1, dt * 2.5); renderer.toneMappingExposure = ev;
  skyK += ((inside ? CFG.sky : 0) - skyK) * Math.min(1, dt * 2.5);
  sizeTargets();
  const bg = scene.background, bi = scene.backgroundIntensity, fog = scene.fog, tm = renderer.toneMapping, ac = renderer.autoClear;
  const hid = []; for (const o of glowMeshes) if (o.visible) { o.visible = false; hid.push(o); }
  for (const o of seeThrough) if (o.visible) { o.visible = false; hid.push(o); }
  renderer.toneMapping = THREE.NoToneMapping; scene.fog = null;
  // a) everything black (keeps depth), sky dimmed: what is left is the sky seen through windows
  black.clippingPlanes = P2W.cut || null;                // dollhouse: cut this pass at the same height
  scene.overrideMaterial = black; scene.backgroundIntensity = skyK; if (skyK < 0.004) scene.background = null;
  renderer.setRenderTarget(src); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
  // b) the light fixtures themselves, on top, hidden where a wall is in front
  scene.overrideMaterial = null; scene.background = null;
  for (const o of glowMeshes) if (hid.includes(o)) o.visible = true;
  glowCam.copy(camera, false); glowCam.layers.set(1); glowCam.matrixWorld.copy(camera.matrixWorld); glowCam.matrixWorldInverse.copy(camera.matrixWorldInverse); glowCam.projectionMatrix.copy(camera.projectionMatrix);
  renderer.autoClear = false; renderer.render(scene, glowCam); renderer.autoClear = ac;
  for (const o of hid) o.visible = true;
  scene.background = bg; scene.backgroundIntensity = bi; scene.fog = fog;
  // contact shadows: work them out from the depth just drawn, soften, and darken the picture on screen with them
  if (CFG.ao > 0) {
    aoMat.uniforms.tD.value = src.depthTexture; aoMat.uniforms.P.value.copy(camera.projectionMatrix); aoMat.uniforms.Pi.value.copy(camera.projectionMatrixInverse);
    aoMat.uniforms.px.value.set(1 / src.width, 1 / src.height);
    pass(aoMat, null, aoA); pass(blurMat, aoA, aoB, 1 / aoA.width, 0); pass(blurMat, aoB, aoA, 0, 1 / aoA.height);
    mulMat.uniforms.t.value = aoA.texture; quad.material = mulMat; renderer.setRenderTarget(null); renderer.autoClear = false; renderer.render(fsScene, fsCam); renderer.autoClear = ac;
  }
  // c) blur at three sizes
  let from = src;
  for (const [a, b] of lv) { pass(blurMat, from, a, 1 / from.width, 0); pass(blurMat, a, b, 0, 1 / a.height); from = b; }
  // d) add onto the picture already on screen
  addMat.uniforms.a.value = lv[0][1].texture; addMat.uniforms.b.value = lv[1][1].texture; addMat.uniforms.c.value = lv[2][1].texture;
  quad.material = addMat; renderer.setRenderTarget(null); renderer.autoClear = false; renderer.render(fsScene, fsCam); renderer.autoClear = ac;
  renderer.toneMapping = tm; busy = false;
}
if (!OFF) {
  const g = whiteBalance();
  P2W.afterRender = afterRender;
  P2W.light = { cfg: CFG, wbGain: g, glowMeshes: glowMeshes.length };
} else P2W.light = { off: true };
P2W.lightReady = true;
