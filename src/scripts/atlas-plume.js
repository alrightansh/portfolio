// Groundwater plume stop: every cell of a solvent plume under Bethpage, New York, as a solid body below the streets,
// peeled by concentration and cut by depth. USGS data release P92KSK8H, TCE grid by HDR Inc. for NYSDEC.
import * as THREE from "three";
import { fetchOk } from "../engine/fetchOk.js";
import { loadJson, geometry, WINDOW, MAP_UV } from "./stop-kit.js";
import { BASE, SMALL, FACE_TILT, image, stageAt, stageTools, ramp, material, createAtlas } from "./atlas.js";

const S = [0, 0.19, 0.38, 0.59, 0.8, 1];
const { during, from, within, at } = stageTools(S);
export const plumeStageOf = stageAt(S);
const EXAG = 5, LIMITS = [5, 10, 25, 50, 100, 250, 500, 1000];

// One instanced quad per cell face. a: column, row, face (0 east, 1 west, 2 north, 3 south, 4 top, 5 bottom), level of
// the cell; b: level behind the face, depth of the cell's top and bottom (0..1 of the deepest).
const cellVert = /* glsl */ `
attribute vec4 aA;
attribute vec3 aB;
uniform float uLift, uMin, uCut, uFront;
uniform vec2 uCells;
varying float vL, vShade, vCap;
varying vec2 vUv, vQ;
${MAP_UV}
void main() {
  float d = aA.z, top = aB.y, bot = aB.z;
  bool cut = uCut > top && uCut < bot;
  bool shown = aA.w >= uMin && uCut < bot;
  // a face shows where the body ends, or where the cut has opened it
  if (d > 3.5 && d < 4.5) shown = shown && (aB.x < uMin || uCut > top - 0.0001 && uCut > 0.0005); else shown = shown && aB.x < uMin;
  top = max(top, uCut);
  vec2 q = position.xy + 0.5, c = aA.xy;
  float z;
  if (d < 1.5) { c += vec2(1.0 - d, q.x); z = mix(bot, top, q.y); }
  else if (d < 3.5) { c += vec2(q.x, d - 2.0); z = mix(bot, top, q.y); }
  else { c += q; z = d < 4.5 ? top : bot; }
  vec2 uv = c / uCells;
  vUv = uv; vQ = q; vL = aA.w;
  vCap = cut && d > 3.5 && d < 4.5 ? 1.0 : 0.0;
  vShade = d < 0.5 ? 0.80 : d < 1.5 ? 0.66 : d < 2.5 ? 0.58 : d < 3.5 ? 0.9 : d < 4.5 ? 1.0 : 0.45;
  shown = shown && aA.y / uCells.y < uFront;
  gl_Position = shown ? projectionMatrix * modelViewMatrix * vec4((uv.x - 0.5) * uSize.x, 0.5 - uv.y, (1.0 - z) * uLift, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const cellFrag = /* glsl */ `
uniform float uShow, uK;
varying float vL, vShade, vCap;
varying vec2 vUv, vQ;
${WINDOW}
vec3 colour(float l) { // 5, 50, 100, 500, 1,000 ug/L steps of the published maps
  return l < 3.5 ? mix(vec3(0.25, 0.21, 0.52), vec3(0.33, 0.27, 0.62), (l - 1.0) / 2.0) : l < 4.5 ? vec3(0.55, 0.23, 0.61) : l < 6.5 ? mix(vec3(0.78, 0.25, 0.51), vec3(0.88, 0.33, 0.46), l - 5.0)
    : l < 7.5 ? vec3(0.98, 0.56, 0.32) : mix(vec3(0.99, 0.86, 0.55), vec3(1.0, 0.98, 0.86), clamp((l - 8.0) / 3.0, 0.0, 1.0));
}
void main() {
  vec2 e = min(vQ, 1.0 - vQ) / max(fwidth(vQ), 1e-5);
  float line = (1.0 - smoothstep(0.4, 1.3, min(e.x, e.y))) * smoothstep(0.45, 0.12, max(fwidth(vQ).x, fwidth(vQ).y));
  vec3 c = colour(vL) * vShade * (1.0 + 0.12 * vCap);
  gl_FragColor = vec4(c * (1.0 - 0.45 * line), uK * uShow * windowAt(vUv));
}`;
const streetVert = /* glsl */ `
uniform float uLift;
varying vec2 vUv;
${MAP_UV}
void main() { vUv = mapUv(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, uLift + 0.0008, 1.0); }`;
const streetFrag = /* glsl */ `
uniform sampler2D uStreets;
uniform float uShow, uGround, uLinesK;
varying vec2 vUv;
${WINDOW}
void main() {
  vec3 s = texture2D(uStreets, vUv).rgb;
  vec3 c = vec3(0.045, 0.06, 0.10);
  c = mix(c, vec3(0.08, 0.20, 0.34), s.b);
  c = mix(c, vec3(0.32, 0.40, 0.55), s.r * 0.75);
  c = mix(c, vec3(0.66, 0.77, 0.95), s.g);
  float ink = max(s.r * 0.5, max(s.g, s.b * 0.4));
  gl_FragColor = vec4(c, max(uGround, ink * uLinesK) * uShow * windowAt(vUv));
}`;
const frameVert = /* glsl */ `
uniform float uLift;
varying vec2 vUv;
${MAP_UV}
void main() { vUv = mapUv(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, position.z * uLift, 1.0); }`;
const frameFrag = /* glsl */ `
uniform float uShow, uK;
uniform vec3 uInk;
varying vec2 vUv;
${WINDOW}
void main() { gl_FragColor = vec4(uInk, uK * uShow * windowAt(vUv)); }`;

export async function createPlume(scene, dpr, stationZ) {
  const meta = await loadJson(`${BASE}pl-meta-v1.json`);
  const [raw, streets] = await Promise.all([fetchOk(`${BASE}pl-faces-v1.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint16Array(b)), image("pl-streets")]);
  const FT_KM = 0.0003048, km = [meta.w * meta.cellFt * FT_KM, meta.h * meta.cellFt * FT_KM];
  const lift = (meta.deepest * FT_KM * EXAG) / km[1], deep = meta.deepest;
  const u = { uMin: { value: 1 }, uCut: { value: 0 }, uFront: { value: 0 }, uK: { value: 0 }, uCells: { value: new THREE.Vector2(meta.w, meta.h) } };
  const su = { uStreets: { value: streets }, uGround: { value: 1 }, uLinesK: { value: 1 } };
  const box = { value: 0 }, plate = { value: 0 };
  const cutLine = new THREE.Vector3(0, 0, 0);
  let sheet = null;
  const extras = ({ shared, size }) => {
    const n = raw.length / 4, a = new Uint8Array(n * 4), b = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = raw[i * 4], q = raw[i * 4 + 1];
      a[i * 4] = p & 255; a[i * 4 + 1] = p >> 8; a[i * 4 + 2] = q & 15; a[i * 4 + 3] = (q >> 4) & 15;
      b[i * 3] = q >> 8; b[i * 3 + 1] = raw[i * 4 + 2] / 10 / deep; b[i * 3 + 2] = raw[i * 4 + 3] / 10 / deep;
    }
    const quad = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute("position", quad.attributes.position);
    g.setAttribute("aA", new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute("aB", new THREE.InstancedBufferAttribute(b, 3));
    g.instanceCount = n;
    const cells = new THREE.Mesh(g, material(cellVert, cellFrag, { ...shared, ...u }, { depthWrite: true, side: THREE.DoubleSide }));
    // the block of ground: its edges, with a tick every 200 ft of depth
    const X = size.x / 2, pos = [], c = [[-X, 0.5], [X, 0.5], [X, -0.5], [-X, -0.5]];
    c.forEach(([x, y], i) => {
      const [x2, y2] = c[(i + 1) % 4];
      pos.push(x, y, 0, x2, y2, 0, x, y, 1, x2, y2, 1, x, y, 0, x, y, 1);
      for (let d = 200; d < deep; d += 200) { const z = 1 - d / deep, s = 0.02; pos.push(x, y, z, x + (x2 - x) * s, y + (y2 - y) * s, z); }
    });
    const edges = new THREE.LineSegments(geometry({ position: [pos, 3] }), material(frameVert, frameFrag, { ...shared, uK: box, uInk: { value: new THREE.Vector3(0.56, 0.83, 1.0) } }));
    const plane = () => new THREE.PlaneGeometry(size.x, 1);
    sheet = new THREE.LineLoop(geometry({ position: [c.flatMap(([x, y]) => [x, y, 0]), 3] }), material(frameVert, frameFrag, { ...shared, uK: plate, uInk: { value: new THREE.Vector3(1, 1, 1) } }));
    return [{ mesh: cells, on: () => u.uK.value }, { mesh: edges, on: () => box.value }, { mesh: sheet, on: () => plate.value },
      { mesh: new THREE.Mesh(plane(), material(streetVert, streetFrag, { ...shared, ...su }, { side: THREE.DoubleSide })), on: () => Math.max(su.uGround.value, su.uLinesK.value) }];
  };
  const W = { c: [0.5, 0.5], z: 1, tilt: FACE_TILT, yaw: 0, e: 1 };
  const mid = [0.5, (meta.north + meta.south) / 2], peak = [meta.peak[0], meta.peak[1]];
  const keys = [[0, W], [at(0, 0.45), { ...W, tilt: -0.5 }], [at(0, 1), { ...W, c: mid, tilt: -0.85, yaw: 0.25 }],
    [at(1, 0.5), { c: mid, z: 1, tilt: -1.18, yaw: 1.15, e: 1 }], [at(1, 1), { c: mid, z: 1, tilt: -1.12, yaw: 1.4, e: 1 }],
    [at(2, 0.4), { c: mid, z: 1.05, tilt: -0.95, yaw: 0.75, e: 1 }], [at(2, 1), { c: mid, z: 1.05, tilt: -0.9, yaw: 0.55, e: 1 }],
    [at(3, 0.2), { c: mid, z: 1.05, tilt: -0.72, yaw: 0.35, e: 1 }], [at(3, 0.97), { c: mid, z: 1.05, tilt: -0.72, yaw: 0.2, e: 1 }],
    [at(4, 0.5), { c: peak, z: 5.5, tilt: -0.95, yaw: 0.5, e: 1 }], [1, { c: peak, z: 7, tilt: -0.85, yaw: 0.95, e: 1 }]];
  // the level climbs in steps, one named concentration at a time, and drops back for the depth cut
  const level = (q) => (q < S[2] ? 1 : q < S[3] ? 1 + Math.floor(ramp(within(q, 2, 0.1, 0.8), 0, 1) * 7 + 1e-6) : q < S[4] ? 1 : 5);
  const depth = (q) => (q < S[3] || q >= at(4, 0.35) ? 0 : q < S[4] ? 760 * within(q, 3, 0.08, 0.9) : 0) || (q >= S[4] ? 380 * within(q, 4, 0, 0.35) : 0);
  const cutAt = (q) => (q >= at(4, 0.35) ? 380 : depth(q));
  const range = [0, 1];
  return createAtlas(scene, dpr, stationZ, {
    order: 5300, stages: S, km, lift, extras, keys, turn: meta.turn, range,
    labels: [...meta.places.map(([name, x, y]) => ({ name, at: [x, y], a: (q) => during(q, 0, 1), h: () => lift + 0.002 })),
      ...[200, 400, 600, 800].map((d) => ({ name: `${d} ft down`, cls: "tick", at: [1, 1], a: (q) => box.value * (q < S[4] ? 1 : 0), h: () => lift * (1 - d / deep) }))],
    live: (q) => (q < S[3] ? LIMITS[level(q) - 1] : cutAt(q)),
    frame(q, time, dt, view) {
      // looking at the core, fit the depths around it instead of the whole block
      const k = ramp(q, at(4, 0), at(4, 0.5));
      range[0] = 0.25 * k; range[1] = 1 - 0.4 * k;
      u.uFront.value = 1.05 * within(q, 0, 0.45, 1);
      u.uK.value = ramp(q, at(0, 0.4), at(0, 0.45));
      u.uMin.value = level(q);
      u.uCut.value = cutAt(q) / deep;
      su.uGround.value = 0.94 * (1 - ramp(q, at(0, 0.35), at(0, 0.6)));
      su.uLinesK.value = (1 - 0.72 * ramp(q, at(0, 0.6), at(1, 0.3))) * (1 - 0.85 * from(q, 2)) + 0.001;
      box.value = 0.42 * ramp(q, at(0, 0.45), at(0, 0.7)) * (1 - from(q, 4));
      plate.value = 0.9 * during(q, 3);
      sheet.position.z = 0;
      sheet.geometry.attributes.position.array.forEach((_, i, arr) => { if (i % 3 === 2) arr[i] = 1 - u.uCut.value; });
      sheet.geometry.attributes.position.needsUpdate = true;
    },
  });
}

const STEPS = [["pl-1", "5+"], ["pl-2", "50+"], ["pl-3", "100+"], ["pl-4", "500+"], ["pl-5", "1,000+ µg/L"]];
export const PLUME_STAGES = [
  { name: "Under an ordinary town", stat: 5.6, dp: 1, unit: "sq mi hold solvent above the drinking water limit at some depth", legend: STEPS,
    text: "Bethpage, Long Island. Trichloroethylene (TCE) from the Navy-Northrop Grumman sites moves south with the groundwater, hundreds of feet below the streets. Water that is supplied to homes is treated first." },
  { name: "Four miles, seen from the side", stat: 402, dp: 0, unit: "ft is the median depth of the plume body", legend: STEPS,
    text: "All 69,307 cells of the USGS grid that hold more than 5 µg/L, drawn in place across 26 model layers, 5 times deeper than true scale. The strongest part lies deeper toward the south." },
  { name: "Peel it by strength", stat: "live", dp: 0, unit: "µg/L or more in everything still shown", legend: STEPS,
    text: "The outer cells drop away level by level: 5.6 sq mi above 5, then 1.7 above 100, then 0.38 above 1,000. Values between wells are interpolated, not measured at every point." },
  { name: "Cut it by depth", stat: "live", dp: 0, unit: "ft below the land surface at the cut", legend: STEPS,
    text: "The cut sinks through the aquifer and the cross-section stays exact at every foot. Above 100 µg/L, the plume is widest between 500 and 600 ft down." },
  { name: "Inside the core", stat: 125, dp: 0, unit: "ft on each side of every cell", legend: STEPS.slice(2),
    text: "Only cells above 100 µg/L remain here. The grid peaks at 55,652 µg/L, higher than the 11,200 of the strongest sample in the 2019 study, so the very centre is a result of interpolation." },
];
