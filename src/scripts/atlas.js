// The base of the five atlas stops (atlas-*.js): a pinned relief map with close-up patches laid into it, class rasters
// drawn pixel by pixel, and the overlay (labels, north arrow, scale bar). Each stop adds its own shaders, layers,
// stages and camera keys. Data: tools/atlas/build_atlas.py.
import * as THREE from "three";
import { P } from "./config.js";
import { fitBox, ramp, win, geometry, loadImage, loadDem, gridGeometry, buildWalls, wallVert, wallFrag, depthClearer, makeScreenOf,
  makeViews, makeRig, RELIGHT, WINDOW, sunAt } from "./stop-kit.js";

export const BASE = "/atlas/", V = "v1";
export const SMALL = matchMedia("(max-width: 768px)").matches;
const DEPTH = 0.03;        // the block's sides reach this far below its lowest ground
export const FACE_TILT = -0.2;
const SCALE_PX = 110;      // longest scale bar in CSS px
const MAX_HOLES = 3;

const loader = new THREE.TextureLoader();
export const image = (name) => loadImage(loader, `${BASE}${name}-${V}.webp`);
// A raster of class numbers (stored x 4, or x 10 for years): read texel by texel, never blended.
export async function classes(name) {
  const t = await image(name);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.anisotropy = 1;
  return t;
}
export const dem = (name, w, h, max, step = 1) => loadDem(`${BASE}${name}-${V}.bin`, w, h, max, step);

// 64 x 1 colours by class number; alpha carries a second value per class (its group, 0..255).
export function palette(rows) {
  const d = new Uint8Array(64 * 4);
  rows.forEach(([hex, group = 0], i) => {
    const n = parseInt(hex.slice(1), 16), o = (i + 1) * 4;
    d[o] = n >> 16; d[o + 1] = (n >> 8) & 255; d[o + 2] = n & 255; d[o + 3] = group;
  });
  const t = new THREE.DataTexture(d, 64, 1);
  t.needsUpdate = true;
  return t;
}

// Four samples across each screen pixel, each the exact class under it: clean edges, and no class that is not there.
// The shader defines vec4 pick(vec4 texel): colour and cover of one class sample.
export const COVER = /* glsl */ `
uniform sampler2D uPal;
vec4 pal(float code) { return texelFetch(uPal, ivec2(int(code * 255.0 / 4.0 + 0.5), 0), 0); }
vec4 pick(vec4 texel);
vec4 cover(sampler2D t, vec2 uv) {
  vec2 x = dFdx(uv), y = dFdy(uv);
  vec4 s = pick(textureLod(t, uv + 0.125 * x + 0.375 * y, 0.0)) + pick(textureLod(t, uv - 0.375 * x + 0.125 * y, 0.0))
    + pick(textureLod(t, uv + 0.375 * x - 0.125 * y, 0.0)) + pick(textureLod(t, uv - 0.125 * x - 0.375 * y, 0.0));
  return vec4(s.rgb / max(s.a, 0.001), s.a * 0.25);
}`;

// vD: map uv (v = 0 north); vP: the same inside a patch (equal to vD on the base map); vZ: height 0..1.
const landVert = /* glsl */ `
attribute float aElev;
uniform float uLift;
uniform vec4 uBox;
varying vec2 vD, vP;
varying float vZ;
void main() {
  vP = vec2(uv.x, 1.0 - uv.y);
  vD = mix(uBox.xy, uBox.zw, vP);
  vZ = aElev;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, aElev * uLift, 1.0);
}`;
const landHead = /* glsl */ `
uniform float uShow, uTime, uK, uZoom;
uniform vec2 uC;
uniform vec3 uSun;
uniform sampler2D uNormal;
uniform vec4 uHole[${MAX_HOLES}];
uniform float uHoleK[${MAX_HOLES}], uFrom;
varying vec2 vD, vP;
varying float vZ;
${RELIGHT}
${WINDOW}
// ground covered by a finer patch is left to the patch
void leaveHoles() {
  for (int i = 0; i < ${MAX_HOLES}; i++) if (float(i) >= uFrom && uHoleK[i] > 0.5 && all(greaterThan(vD, uHole[i].xy)) && all(lessThan(vD, uHole[i].zw))) discard;
}
float light(float exag) { vec3 n = texture2D(uNormal, vP).rgb; return shadeAt(unpackNormal(n.rg, exag), n.b, uSun); }
void finish(vec3 col, float a) { gl_FragColor = vec4(col, a * uShow * windowAt(vD)); }`;

const mat = (vertexShader, fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, ...extra });
export { mat as material };

export const stageAt = (S) => (q) => { for (let i = S.length - 2; i >= 0; i--) if (q >= S[i]) return i; return 0; };
export const stageTools = (S) => ({
  during: (q, k, to = k) => win(q, S[k], to >= S.length - 2 ? 2 : S[to + 1]),
  from: (q, k) => win(q, S[k], 2),
  // progress through part of stage k: a..b in 0..1 of the stage
  within: (q, k, a, b) => { const w = S[k + 1] - S[k]; return Math.max(0, Math.min(1, (q - S[k] - a * w) / ((b - a) * w))); },
  at: (k, t) => S[k] + (S[k + 1] - S[k]) * t,
});

// A round-the-corner camera path: a view centred on uv, km wide, for a map mapKm wide.
export const near = (c, km, mapKm, tilt, yaw, e = 0) => ({ c, z: mapKm / km, tilt, yaw, e });

// cfg: km [w, h]; dem; lift; order (render order); land: { frag, uniforms }; patches: [{ box, dem, frag, uniforms, k(q), flat }];
// extras(ctx): [{ mesh, on() }] drawn after the land; keys; labels: [{ name (or a function), cls, at: [u, v], a(q), h() }];
// frame(q, time, dt, view); live(q); turn (degrees the grid is turned from north); range (heights to fit); margin (how far the window reaches past the view, across and down).
export function createAtlas(scene, dpr, stationZ, cfg) {
  const size = new THREE.Vector2(cfg.km[0] / cfg.km[1], 1), kmPerUnit = cfg.km[1];
  const S = cfg.stages, turn = ((cfg.turn || 0) * Math.PI) / 180;
  const shared = { uLift: { value: 0 }, uTime: { value: 0 }, uPixelRatio: { value: dpr }, uSize: { value: size }, uShow: { value: 0 },
    uWin: { value: new THREE.Vector4(-1, -1, 2, 2) }, uFeather: { value: 0.1 }, uSun: { value: new THREE.Vector3(0, 0, 1) },
    uC: { value: new THREE.Vector2(0.5, 0.5) }, uZoom: { value: 1 },
    uHole: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4(2, 2, 2, 2)) }, uHoleK: { value: new Array(MAX_HOLES).fill(0) } };
  const xy = (u, v) => [(u - 0.5) * size.x, 0.5 - v];
  const patches = cfg.patches || [], relief = patches.filter((p) => !p.flat);
  // ground height, from the finest elevation model that covers the point
  const at = (u, v) => {
    for (let i = relief.length - 1; i >= 0; i--) {
      const b = relief[i].box;
      if (u > b[0] && u < b[2] && v > b[1] && v < b[3]) return relief[i].dem.at((u - b[0]) / (b[2] - b[0]), (v - b[1]) / (b[3] - b[1]));
    }
    return cfg.dem ? cfg.dem.at(u, v) : 1;
  };

  const drawn = [depthClearer()], switches = [];
  const wu = { ...shared, uShow: { value: 0 }, uDepth: { value: DEPTH } };
  let walls = null;
  if (cfg.dem) {
    walls = new THREE.Mesh(buildWalls(cfg.dem.norm, cfg.dem.w, cfg.dem.h, size), mat(wallVert, wallFrag, wu, { depthWrite: true, side: THREE.DoubleSide }));
    drawn.push(walls);
  }
  const land = (part, box, grid, hole) => {
    const [x0, y0] = xy(box[0], box[1]), [x1, y1] = xy(box[2], box[3]);
    const [nx, ny] = grid ? [grid.w, grid.h] : [2, 2];
    const g = gridGeometry(x1 - x0, y0 - y1, nx, ny).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    g.setAttribute("aElev", new THREE.BufferAttribute(grid ? grid.norm : new Float32Array(4), 1));
    const uniforms = { ...shared, uK: { value: 1 }, uFrom: { value: hole }, uBox: { value: new THREE.Vector4(...box) }, ...part.uniforms };
    const solid = grid ? { depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 } : { depthTest: false };
    return new THREE.Mesh(g, mat(landVert, landHead + part.frag, uniforms, solid));
  };
  if (cfg.land) drawn.push(land(cfg.land, [0, 0, 1, 1], cfg.dem, 0));
  patches.forEach((p) => {
    const i = relief.indexOf(p);
    if (i >= 0) shared.uHole.value[i].set(...p.box);
    const mesh = land(p, p.box, p.flat ? null : p.dem, i + 1);
    drawn.push(mesh);
    switches.push((q) => {
      const k = p.k(q);
      mesh.material.uniforms.uK.value = i >= 0 ? Math.min(1, k * 2) : k;
      if (i >= 0) shared.uHoleK.value[i] = k;
      mesh.visible = k > 0.002;
    });
  });
  for (const { mesh, on } of cfg.extras ? cfg.extras({ shared, size, at, xy }) : []) {
    drawn.push(mesh);
    switches.push((q) => { mesh.visible = on(q) > 0.002; });
  }
  drawn.forEach((m, i) => { m.frustumCulled = false; m.renderOrder = cfg.order + i; });
  const group = new THREE.Group(), map = new THREE.Group();
  map.add(...drawn);
  group.add(map);
  scene.add(group);

  const rig = makeRig(group, size, at, shared, map), views = makeViews(cfg.keys), screenOf = makeScreenOf();
  const pinStart = stationZ + P.researchView, pinEnd = pinStart - P.researchPin;
  let form = 0, q = 0, cur = views(0);
  return {
    pinStart, pinEnd,
    live: () => (cfg.live ? cfg.live(q, cur) : 0),
    update(dt, camZ, time, camera) {
      q = Math.max(0, Math.min(1, (pinStart - camZ) / P.researchPin));
      const want = camZ <= stationZ + 6.6 && camZ >= pinEnd - 1.0;
      form = Math.max(0, Math.min(1, form + (want ? dt / 1.1 : -dt / 1.4)));
      group.visible = form > 0.001;
      if (!group.visible) { rig.reset(); return q; }
      cur = { ...views(q), range: cfg.range, margin: cfg.margin };
      const lift = cfg.lift * cur.e;
      shared.uLift.value = lift;
      shared.uTime.value = time;
      shared.uShow.value = form;
      shared.uC.value.set(cur.c[0], cur.c[1]);
      shared.uZoom.value = cur.z;
      const clamped = Math.min(Math.max(camZ, pinEnd), pinStart); // refit every frame (scroll speed zooms the camera)
      rig.update(cur, camera, clamped - camZ, clamped - P.researchView, lift, dt);
      sunAt(q, time, shared.uSun.value);
      wu.uShow.value = form * (1 - ramp(cur.z, 1.01, 1.1));
      if (walls) walls.visible = wu.uShow.value > 0.002;
      switches.forEach((f) => f(q));
      cfg.frame(q, time, dt, cur);
      return q;
    },
    overlay(camera) {
      if (!group.visible) return null;
      group.updateMatrixWorld();
      const lift = shared.uLift.value, placed = [], box = fitBox(), W = innerWidth, H = innerHeight, top = box.y0 * H + 12;
      const out = cfg.labels.map((l) => {
        const name = typeof l.name === "function" ? l.name(q) : l.name, cls = l.cls || "";
        const a = form * Math.min(1, l.a(q)), hidden = { name, cls, x: 0, y: 0, a: 0 };
        if (a <= 0.004 || !rig.sees(...l.at)) return hidden;
        const p = screenOf(map, ...xy(...l.at), l.h ? l.h() : at(...l.at) * lift + 0.004 / cur.z, camera);
        if (!p) return hidden;
        const big = cls.includes("big"), w = big ? name.length * 11 : 16 + name.length * 8.5, x0 = big ? p[0] - w / 2 : p[0] - 6, y = Math.max(p[1], top);
        if (placed.some(([bx, by, bw]) => x0 < bx + bw && x0 + w > bx && Math.abs(y - by) < 18)) return hidden;
        placed.push([x0, y, w]);
        return { name, cls, x: p[0], y, a };
      });
      // north on screen at the centre of the view, and a bar along its east-west line, which the tilt does not shorten
      const d = 0.1 / cur.z, [cx, cy] = xy(...cur.c), cz = at(...cur.c) * lift, sn = Math.sin(turn), cs = Math.cos(turn);
      const o = screenOf(map, cx, cy, cz, camera), n = screenOf(map, cx + d * sn, cy + d * cs, cz, camera), e = screenOf(map, cx + d, cy, cz, camera);
      if (!o || !n || !e) return { labels: out, north: null, scale: null };
      const nx = n[0] - o[0], ny = n[1] - o[1], ex = Math.hypot(e[0] - o[0], e[1] - o[1]);
      const north = { x: box.x1 * W - 26, y: box.y0 * H + 26, rot: Math.atan2(nx, -ny), sy: Math.max(0.35, Math.min(1, Math.hypot(nx, ny) / Math.max(ex, 1e-6))), a: form };
      const pxPerKm = ex / (d * kmPerUnit);
      let km = 0.1;
      for (const k of [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (k * pxPerKm <= SCALE_PX) km = k;
      const scale = { x: box.x0 * W + 32, y: box.y1 * H - 30, w: km * pxPerKm, text: km < 1 ? `${km * 1000} m` : `${km.toLocaleString("en-US")} km`,
        a: Math.abs(cur.yaw) > 0.6 ? 0 : form }; // a steep turn shortens the bar
      return { labels: out, north, scale };
    },
  };
}
export { geometry, ramp };
