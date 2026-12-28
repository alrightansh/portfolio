// Glacial lakes stop: 120 lakes of Lahaul and Spiti, the growth of Gepang Gath outline by outline, and the screened
// flood path in three breach scenarios. Research screening: every view carries the notice (index.astro).
import * as THREE from "three";
import { loadJson, geometry, WINDOW, MAP_UV } from "./stop-kit.js";
import { BASE, SMALL, FACE_TILT, image, dem, stageAt, stageTools, near, ramp, material, createAtlas } from "./atlas.js";

const S = [0, 0.17, 0.33, 0.55, 0.79, 1];
const { during, from, within, at } = stageTools(S);
export const lakesStageOf = stageAt(S);
const KM = [258, 174.99], MOUTH_KM = 11.5; // along the channel, where the Sissu Nala meets the Chandra

const landFrag = /* glsl */ `
uniform sampler2D uMaskT;
void main() {
  leaveHoles();
  float l = light(1.6);
  vec3 m = texture2D(uMaskT, vD).rgb;
  vec3 col = mix(vec3(0.09, 0.13, 0.19), vec3(0.42, 0.45, 0.50), smoothstep(0.35, 0.88, vZ)) * l;
  col = mix(col, vec3(0.62, 0.80, 0.92) * mix(1.0, l, 0.5), m.r * 0.85);
  col *= mix(0.5, 1.0, m.b);
  col = mix(col, vec3(0.56, 0.83, 1.0), m.g * 0.85 * (1.0 - smoothstep(2.0, 6.0, uZoom)));
  finish(col, 1.0);
}`;
// Sentinel-2 image with the flood path drawn on it as the water arrives
const photoFrag = /* glsl */ `
uniform sampler2D uPhoto, uFlood, uAlong;
uniform vec4 uFloodBox;
uniform vec3 uReach, uScen; // km reached and strength: low, medium, high
void main() {
  leaveHoles();
  vec3 col = texture2D(uPhoto, vP).rgb;
  float lum = dot(col, vec3(0.3, 0.6, 0.1)), any = max(uScen.x, max(uScen.y, uScen.z));
  col = mix(col, vec3(lum), 0.35 * any) * (1.0 - 0.3 * any) * mix(1.0, light(1.0), 0.35);
  vec2 f = (vD - uFloodBox.xy) / (uFloodBox.zw - uFloodBox.xy);
  vec3 wet = texture2D(uFlood, f).rgb;
  float km = texture2D(uAlong, f).r * 255.0 / 6.0;
  vec3 on = smoothstep(vec3(0.55), vec3(0.75), wet) * step(vec3(km), uReach) * uScen;
  vec3 fan = smoothstep(vec3(0.2), vec3(0.4), wet) * (1.0 - smoothstep(vec3(0.55), vec3(0.75), wet)) * step(vec3(km), uReach) * uScen;
  float shimmer = 0.86 + 0.14 * sin(km * 26.0 - uTime * 5.0);
  float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 8.0));
  col = mix(col, vec3(0.80, 0.33, 0.30), max(on.z, fan.z * hatch) * 0.78);
  col = mix(col, vec3(0.98, 0.68, 0.32), max(on.y, fan.y * hatch) * 0.82);
  col = mix(col, vec3(0.36, 0.78, 1.0) * shimmer, max(on.x, fan.x * hatch) * 0.88);
  vec3 gap = (uReach - km) * step(0.01, wet) * uScen;
  float head = 0.0;
  for (int i = 0; i < 3; i++) head = max(head, step(0.0001, gap[i]) * (1.0 - smoothstep(0.0, 0.35, gap[i])) * step(uReach[i], 32.0));
  col += vec3(0.4) * head * max(wet.x, max(wet.y, wet.z));
  finish(col, uK);
}`;
const lakeVert = /* glsl */ `
attribute float aElev, aHa, aClass, aT;
uniform float uLift, uPixelRatio, uIn, uRank, uTime;
varying float vA, vC;
varying vec2 vUv;
${MAP_UV}
void main() {
  vUv = mapUv(position.xy);
  float on = smoothstep(0.0, 0.08, uIn * 1.08 - aT), ranked = step(0.5, aClass);
  vA = on * mix(1.0, 0.12 + 0.88 * ranked, uRank);
  vC = aClass;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, aElev * uLift + 0.003, 1.0);
  float high = step(3.5, aClass) * uRank * (0.5 + 0.5 * sin(uTime * 3.0));
  gl_PointSize = (4.0 + 2.1 * sqrt(aHa) * mix(1.0, 0.8, uRank) + 3.0 * high + 8.0 * (1.0 - on) ) * uPixelRatio;
}`;
const lakeFrag = /* glsl */ `
uniform float uShow, uK, uRank;
varying float vA, vC;
varying vec2 vUv;
${WINDOW}
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  vec3 c = vC > 4.5 ? vec3(1.0, 0.33, 0.30) : vC > 3.5 ? vec3(1.0, 0.62, 0.30) : vC > 2.5 ? vec3(1.0, 0.86, 0.50) : vec3(0.55, 0.75, 0.80);
  c = mix(vec3(0.36, 0.78, 1.0), c, uRank);
  float ring = smoothstep(0.72, 0.86, d);
  gl_FragColor = vec4(mix(c, vec3(1.0), ring * 0.7), vA * uK * uShow * windowAt(vUv) * (1.0 - smoothstep(0.9, 1.0, d)) * mix(0.72, 1.0, ring));
}`;
const flatVert = /* glsl */ `
uniform float uLift, uLevel;
varying vec2 vUv;
${MAP_UV}
void main() { vUv = mapUv(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, uLevel * uLift + position.z, 1.0); }`;
const flatFrag = /* glsl */ `
uniform float uShow, uK;
uniform vec3 uInk;
varying vec2 vUv;
${WINDOW}
void main() { gl_FragColor = vec4(uInk, uK * uShow * windowAt(vUv)); }`;

// position along a table of [x, y] rows: x for a given y
function reach(rows, minutes) {
  for (let i = 1; i < rows.length; i++) if (minutes <= rows[i][1]) return rows[i - 1][0] + ((rows[i][0] - rows[i - 1][0]) * (minutes - rows[i - 1][1])) / Math.max(rows[i][1] - rows[i - 1][1], 1e-6);
  return rows[rows.length - 1][0];
}

export async function createLakes(scene, dpr, stationZ) {
  const meta = await loadJson(`${BASE}gl-meta-v1.json`), max = meta.dem.max, { path, lake } = meta.patches, step = SMALL ? 2 : 1;
  const [height, normal, maskT, pathDem, pathNormal, pathPhoto, lakeDem, lakeNormal, lakePhoto, flood, along] = await Promise.all([
    dem("gl-dem", meta.dem.w, meta.dem.h, max, step), image("gl-normal"), image("gl-mask"),
    dem("gl-path-dem", path.w, path.h, max, step), image("gl-path-normal"), image("gl-path"),
    dem("gl-lake-dem", lake.w, lake.h, max), image("gl-lake-normal"), image("gl-lake"), image("gl-flood"), image("gl-along")]);
  const lift = 0.1, sc = { uReach: { value: new THREE.Vector3() }, uScen: { value: new THREE.Vector3() }, uFlood: { value: flood }, uAlong: { value: along }, uFloodBox: { value: new THREE.Vector4(...path.near) } };
  const land = { frag: landFrag, uniforms: { uNormal: { value: normal }, uMaskT: { value: maskT } } };
  const patches = [
    { box: path.near, dem: pathDem, frag: photoFrag, uniforms: { uNormal: { value: pathNormal }, uPhoto: { value: pathPhoto }, ...sc }, k: (q) => ramp(q, at(2, 0.02), at(2, 0.18)) },
    { box: lake.near, dem: lakeDem, frag: photoFrag, uniforms: { uNormal: { value: lakeNormal }, uPhoto: { value: lakePhoto }, ...sc }, k: (q) => ramp(q, at(2, 0.12), at(2, 0.28)) }];
  const pu = { uIn: { value: 0 }, uRank: { value: 0 }, uK: { value: 0 } };
  const fills = [], outlines = [];
  const extras = ({ shared, xy, at: ground }) => {
    const pos = meta.lakes.flatMap(([u, v]) => [...xy(u, v), 0]);
    const g = geometry({ position: [pos, 3], aElev: [meta.lakes.map(([u, v]) => ground(u, v)), 1], aHa: [meta.lakes.map((l) => l[2]), 1], aClass: [meta.lakes.map((l) => l[3]), 1], aT: [meta.lakes.map(([u]) => u), 1] });
    const parts = [{ mesh: new THREE.Points(g, material(lakeVert, lakeFrag, { ...shared, ...pu }, { depthTest: false })), on: () => pu.uK.value }];
    const level = { value: ground(...meta.lake) };
    meta.rings.forEach((r, i) => {
      const pts = r.ring.map((p) => new THREE.Vector2(...xy(...p))), fill = { value: 0 }, line = { value: 0 };
      const shape = new THREE.ShapeGeometry(new THREE.Shape(pts));
      // outline as a thin ribbon, so its width does not depend on the graphics driver
      const rp = [], idx = [], n = pts.length, w = 0.00005;
      pts.forEach((p, j) => {
        const a = pts[(j + n - 1) % n], b = pts[(j + 1) % n], d = b.clone().sub(a).normalize();
        rp.push(p.x - d.y * w, p.y + d.x * w, 0, p.x + d.y * w, p.y - d.x * w, 0);
        const k = j * 2, m = ((j + 1) % n) * 2;
        idx.push(k, k + 1, m, m, k + 1, m + 1);
      });
      const ribbon = geometry({ position: [rp, 3] });
      ribbon.setIndex(idx);
      const ink = new THREE.Vector3(...[[1, 0.88, 0.5], [1, 0.66, 0.4], [0.96, 0.45, 0.5], [0.72, 0.5, 0.95], [0.56, 0.86, 1]][i]);
      const opts = { depthTest: false, side: THREE.DoubleSide };
      parts.push({ mesh: new THREE.Mesh(shape, material(flatVert, flatFrag, { ...shared, uLevel: level, uK: fill, uInk: { value: new THREE.Vector3(0.16, 0.55, 0.86) } }, opts)), on: () => fill.value });
      parts.push({ mesh: new THREE.Mesh(ribbon, material(flatVert, flatFrag, { ...shared, uLevel: level, uK: line, uInk: { value: ink } }, opts)), on: () => line.value });
      fills.push(fill); outlines.push(line);
    });
    return parts;
  };
  const W = { c: [0.5, 0.5], z: 1, tilt: -0.75, yaw: 0, e: 1 };
  const valley = (path.near[1] + path.near[3]) / 2, pathC = [meta.route[60][0] + 0.004, meta.route[60][1]], mouth = meta.route[Math.round(MOUTH_KM * 10)];
  const keys = [[0, { ...W, tilt: FACE_TILT, yaw: 0.05, e: 0.1 }], [at(0, 0.5), W], [at(0, 1), { ...W, yaw: -0.06 }], [at(1, 0.9), { ...W, yaw: 0.06 }],
    [at(2, 0.35), near(meta.lake, 4.6, KM[0], -0.55, 0.06, 0.55)], [at(2, 0.95), near(meta.lake, 3.6, KM[0], -0.6, -0.1, 0.55)],
    [at(3, 0.25), near(pathC, 13, KM[0], -0.8, -0.15, 0.5)], [at(3, 0.97), near(pathC, 12.5, KM[0], -0.85, 0.15, 0.5)],
    [at(4, 0.45), near(mouth, 5.5, KM[0], -0.75, 0.1, 0.45)], [1, near(mouth, 4.2, KM[0], -0.7, -0.12, 0.45)]];
  const ringAt = (q) => (meta.rings.length - 1) * within(q, 2, 0.34, 0.86);
  const minutes = (q) => 64 * within(q, 3, 0.2, 0.92);
  const NAMED = [["Gepang Gath 111.5 ha", meta.lake], ["Samudra Tapu", meta.lakes[0].slice(0, 2)]];
  let last = 0;
  return createAtlas(scene, dpr, stationZ, {
    order: 5400, stages: S, km: KM, dem: height, lift, land, patches, extras, keys,
    labels: [{ name: () => String(meta.rings[Math.round(ringAt(last))].year), cls: "big year", at: [meta.lake[0], meta.lake[1]], a: (q) => during(q, 2) * ramp(q, at(2, 0.28), at(2, 0.36)) },
      ...NAMED.map(([name, p]) => ({ name, at: p, a: (q) => during(q, 0, 1) })),
      { name: "Gepang Gath", at: meta.lake, a: (q) => during(q, 3) }, { name: "Mouth of the Sissu Nala", cls: "warn", at: mouth, a: (q) => from(q, 3) },
      ...meta.towns.map(([name, u, v]) => ({ name, at: [u, v], a: (q) => during(q, 0, 1) + (name === "Sissu" ? from(q, 3) : 0) }))],
    live(q) {
      if (q >= S[3]) return minutes(q);
      const x = ringAt(q), i = Math.min(meta.rings.length - 2, x | 0);
      return meta.rings[i].ha + (meta.rings[i + 1].ha - meta.rings[i].ha) * ramp(x - i, 0, 1);
    },
    frame(q) {
      last = q;
      pu.uIn.value = within(q, 0, 0.2, 0.85);
      pu.uRank.value = ramp(q, at(1, 0), at(1, 0.3));
      pu.uK.value = 1 - ramp(q, at(2, 0.02), at(2, 0.2));
      const x = ringAt(q), show = during(q, 2) * ramp(q, at(2, 0.24), at(2, 0.32)), keep = 0.35 * during(q, 3);
      fills.forEach((f, i) => { f.value = 0.42 * show * Math.max(0, 1 - Math.abs(x - i) * 1.4); });
      outlines.forEach((l, i) => { l.value = Math.max(show * ramp(x, i - 0.6, i - 0.1), i === outlines.length - 1 ? keep : 0); });
      const t = minutes(q), end = from(q, 4), grow = within(q, 4, 0.15, 0.7);
      const km = (k) => reach(meta.arrive[k], q < S[4] ? t : 64 + 60 * grow);
      sc.uReach.value.set(km("low"), end ? reach(meta.arrive.medium, 70 * grow + 10) : 0, end ? reach(meta.arrive.high, 70 * grow + 10) : 0);
      sc.uScen.value.set(from(q, 3), end, end);
    },
  });
}

export const LAKES_STAGES = [
  { name: "One hundred and twenty lakes", stat: 120, dp: 0, unit: "glacial lakes of 1 ha or more, 6.82 km² in all",
    legend: [["gl-lake", "Lake, sized by area"], ["gl-ice", "Glacier"], ["edge", "District (approx.)"]],
    text: "Found on Sentinel-2 images from August to October 2026 and checked by eye, one by one. 75 lie inside the district and 45 around it. Dam type is still uncertain for 70 of them." },
  { name: "Which deserve a look first", stat: 11, dp: 0, unit: "of the 24 larger lakes rank high or very high",
    legend: [["gl-5", "Very high"], ["gl-4", "High"], ["gl-3", "Medium"], ["gl-2", "Low, very low"]],
    text: "Six factors, weighted and then shaken in 10,000 runs to see which ranks hold. The index compares lakes with each other: it does not say whether or when one would burst." },
  { name: "Gepang Gath, 1993 to 2026", stat: "live", dp: 1, unit: "hectares, traced on five dates",
    legend: [["gl-r1", "1993"], ["gl-r2", "2001"], ["gl-r3", "2009"], ["gl-r4", "2019"], ["gl-r5", "2026"]],
    text: "The lake grew from 39.6 to 111.5 ha, a change of 72 ha with a 95% margin of 20. Outlines before 2026 come from 30 m Landsat pixels." },
  { name: "If the dam gave way", stat: "live", dp: 0, unit: "minutes after a breach, smallest scenario",
    legend: [["gl-low", "Ground water could reach"]],
    text: "18.4 million m³ released, routed down 11.5 km of valley on a 30 m surface model. Water takes 64 minutes to reach the mouth of the Sissu Nala. Clear water only: debris is ignored." },
  { name: "Three sizes of breach", stat: 26, dp: 0, unit: "minutes to the valley in the largest scenario",
    legend: [["gl-low", "Low"], ["gl-med", "Medium"], ["gl-high", "High"], ["gl-fan", "Possible spread"]],
    text: "64, 47 and 26 minutes, by scenario. Depth on the fan at Sissu is unreliable, so the spread there is hatched. A screening to decide where to survey, not a forecast." },
];
