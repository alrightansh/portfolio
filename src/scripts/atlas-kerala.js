// Kerala stop: relief from the sea to the crest, land cover rising with the ground, 10 m close-ups draped on a 30 m
// surface model, and the climb from Kochi to Anamudi. ESA WorldCover 2021, Copernicus GLO-30.
import * as THREE from "three";
import { loadJson, geometry, WINDOW, MAP_UV } from "./stop-kit.js";
import { BASE, SMALL, FACE_TILT, image, classes, dem, palette, COVER, stageAt, stageTools, near, ramp, material, createAtlas } from "./atlas.js";

const S = [0, 0.18, 0.33, 0.49, 0.64, 0.82, 1];
const { during, from, within, at } = stageTools(S);
export const keralaStageOf = stageAt(S);
const KM = [294, 510];
// WorldCover classes 10 ... 100 in the colours of the published Kerala map
const PAL = ["#2c7a52", "#6b3f12", "#b4d95f", "#fbeec2", "#f0502e", "#8f8c96", "#f0f0f0", "#1f4fc0", "#7fe0ee", "#d27be0", "#fae6a0"].map((c) => [c]);

const landFrag = /* glsl */ `
uniform sampler2D uIdx;
uniform float uMax, uSea, uBelts, uCover;
${COVER}
vec4 pick(vec4 t) { float has = step(0.002, t.r); return vec4(pal(t.r).rgb * has, has); }
vec3 tint(float m) {
  vec3 c = mix(vec3(0.07, 0.19, 0.24), vec3(0.12, 0.33, 0.33), smoothstep(0.0, 80.0, m));
  c = mix(c, vec3(0.30, 0.50, 0.42), smoothstep(80.0, 600.0, m));
  c = mix(c, vec3(0.62, 0.66, 0.52), smoothstep(600.0, 1500.0, m));
  return mix(c, vec3(0.95, 0.94, 0.86), smoothstep(1500.0, 2500.0, m));
}
void main() {
  leaveHoles();
  float m = vZ * uMax, l = light(2.2);
  vec2 line = texture2D(uIdx, vD).rg;
  vec4 c = cover(uIdx, vD);
  float inside = c.a, up = uSea * uMax * 1.1;
  vec3 col = tint(m) * l;
  // the three belts light up as the level climbs past them
  vec3 belt = m < 7.6 ? vec3(0.36, 0.78, 0.95) : m < 76.0 ? vec3(0.55, 0.83, 0.52) : vec3(0.95, 0.72, 0.42);
  col = mix(col, belt * l * (0.55 + 0.35 * vZ), uBelts * step(m, up));
  float d = abs(m - up) / max(fwidth(m), 0.5);
  col += vec3(0.5, 0.8, 1.0) * (1.0 - smoothstep(0.0, 1.6, d)) * uBelts;
  // land cover climbs the same way
  float on = smoothstep(0.0, 0.03, uCover * 1.06 - vZ);
  col = mix(col, c.rgb * mix(1.0, l, 0.8), on * inside);
  col = mix(mix(col, vec3(dot(col, vec3(0.33))), 0.5) * 0.42, col, inside);
  col = mix(col, vec3(0.56, 0.83, 1.0), line.y * 0.8 * (1.0 - smoothstep(3.0, 12.0, uZoom)));
  finish(col, 1.0);
}`;
const nearFrag = /* glsl */ `
uniform sampler2D uIdx;
${COVER}
vec4 pick(vec4 t) { float has = step(0.002, t.r); return vec4(pal(t.r).rgb * has, has); }
void main() {
  leaveHoles();
  float l = light(1.5);
  vec4 c = cover(uIdx, vP);
  vec2 cell = vP * 2048.0, w = fwidth(cell);
  vec2 g = abs(fract(cell - 0.5) - 0.5) / max(w, 1e-5);
  float grid = (1.0 - min(min(g.x, g.y), 1.0)) * smoothstep(0.3, 0.12, max(w.x, w.y));
  vec3 col = mix(vec3(0.05, 0.09, 0.15), c.rgb * mix(1.0, l, 0.85), c.a) * (1.0 - 0.25 * grid);
  finish(col, uK);
}`;
// the transect: a ribbon that faces the viewer, drawn on from the coast
const lineVert = /* glsl */ `
attribute vec3 aNext;
attribute float aT, aSide;
uniform float uLift, uWide;
varying float vT;
varying vec2 vUv;
${MAP_UV}
void main() {
  vT = aT;
  vUv = mapUv(position.xy);
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position.xy, position.z * uLift, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aNext.xy, aNext.z * uLift, 1.0);
  vec2 d = normalize(b.xy / b.w - a.xy / a.w + 1e-6);
  a.xy += vec2(-d.y, d.x) * aSide * uWide * a.w;
  a.z -= 0.0006 * a.w;
  gl_Position = a;
}`;
const lineFrag = /* glsl */ `
uniform float uDraw, uK, uShow;
varying float vT;
varying vec2 vUv;
${WINDOW}
void main() {
  if (vT > uDraw) discard;
  float head = smoothstep(uDraw - 0.05, uDraw, vT);
  gl_FragColor = vec4(mix(vec3(0.62, 0.88, 1.0), vec3(1.0), head), uK * uShow * windowAt(vUv));
}`;

export async function createKerala(scene, dpr, stationZ) {
  const meta = await loadJson(`${BASE}ke-meta-v1.json`), max = meta.dem.max, sites = ["kochi", "kuttanad", "munnar"];
  const [height, normal, idx, ...parts] = await Promise.all([
    dem("ke-dem", meta.dem.w, meta.dem.h, max, SMALL ? 2 : 1), image("ke-normal"), classes("ke-cover"),
    ...sites.flatMap((s) => [dem(`ke-${s}-dem`, 257, 257, max, SMALL ? 2 : 1), image(`ke-${s}-normal`), classes(`ke-${s}`)])]);
  const pal = { value: palette(PAL) };
  const land = { frag: landFrag, uniforms: { uNormal: { value: normal }, uIdx: { value: idx }, uPal: pal, uMax: { value: max }, uSea: { value: 0 }, uBelts: { value: 0 }, uCover: { value: 0 } } };
  const lift = 0.085, line = meta.line, last = line[line.length - 1];
  const mid = (s) => { const b = meta.patches[s].near; return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const [kochi, kutt, munnar] = sites.map(mid), summit = [last[0], last[1]], half = line[line.length >> 1];
  const W = { c: [0.5, 0.5], z: 1, tilt: -0.72, yaw: 0, e: 1 };
  const climb = { c: [half[0], half[1]], z: KM[0] / 112, tilt: -1.0, yaw: -0.12, e: 0.9 };
  const keys = [[0, { ...W, tilt: FACE_TILT, yaw: -0.08, e: 0.05 }], [at(0, 0.4), W], [at(0, 1), { ...W, yaw: 0.12 }], [at(1, 0.9), { ...W, yaw: -0.1 }],
    [at(2, 0.4), near(kochi, 15, KM[0], -0.55, 0.08, 0.25)], [at(2, 0.95), near(kochi, 3, KM[0], -0.5, -0.06, 0.2)],
    [at(3, 0.2), near([(kochi[0] + kutt[0]) / 2, (kochi[1] + kutt[1]) / 2], 70, KM[0], -0.6, 0, 0.4)],
    [at(3, 0.5), near(kutt, 14, KM[0], -0.55, -0.08, 0.25)], [at(3, 0.95), near(kutt, 4, KM[0], -0.5, 0.06, 0.2)],
    [at(4, 0.25), climb], [at(4, 0.95), { ...climb, yaw: 0.16 }],
    [at(5, 0.45), near(summit, 11, KM[0], -1.02, -0.35, 0.2)], [1, near(summit, 6.5, KM[0], -1.08, 0.5, 0.2)]];
  const patches = sites.map((s, i) => ({ box: meta.patches[s].near, dem: parts[i * 3], frag: nearFrag,
    uniforms: { uNormal: { value: parts[i * 3 + 1] }, uIdx: { value: parts[i * 3 + 2] }, uPal: pal },
    k: [(q) => ramp(q, at(2, 0.12), at(2, 0.3)) * (1 - ramp(q, at(3, 0.12), at(3, 0.24))), (q) => ramp(q, at(3, 0.2), at(3, 0.38)) * (1 - ramp(q, at(4, 0.05), at(4, 0.2))),
      (q) => ramp(q, at(5, 0.05), at(5, 0.25))][i] }));
  const draw = { value: 0 }, lineK = { value: 0 };
  const extras = ({ shared, xy, at: ground }) => {
    const pos = [], next = [], t = [], side = [], index = [];
    line.forEach((p, i) => {
      const a = line[Math.min(i, line.length - 2)], b = line[Math.min(i + 1, line.length - 1)];
      const h = Math.max(ground(p[0], p[1]), p[3] / max) + 0.012;
      const [x, y] = xy(p[0], p[1]), [xa, ya] = xy(a[0], a[1]), [xb, yb] = xy(b[0], b[1]);
      for (const s of [-1, 1]) { pos.push(x, y, h); next.push(x + xb - xa, y + yb - ya, h); t.push(p[2] / last[2]); side.push(s); }
      if (i) { const k = i * 2; index.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    });
    const g = geometry({ position: [pos, 3], aNext: [next, 3], aT: [t, 1], aSide: [side, 1] });
    g.setIndex(index);
    return [{ mesh: new THREE.Mesh(g, material(lineVert, lineFrag, { ...shared, uDraw: draw, uK: lineK, uWide: { value: SMALL ? 0.006 : 0.0035 } }, { side: THREE.DoubleSide })), on: () => lineK.value }];
  };
  const step = (q) => ramp(within(q, 4, 0.22, 0.9), 0, 1);
  const elevation = (q) => { const x = step(q) * (line.length - 1), i = Math.min(line.length - 2, x | 0); return line[i][3] + (line[i + 1][3] - line[i][3]) * (x - i); };
  const FIRST = { Munnar: (q) => during(q, 4, 5), "Anamudi 2,695 m": (q) => during(q, 0) + during(q, 4, 5), Kochi: (q) => during(q, 0, 4) };
  return createAtlas(scene, dpr, stationZ, {
    margin: [0.25, 0.05],
    order: 5100, stages: S, km: KM, dem: height, lift, land, patches, extras, keys,
    labels: [...meta.towns].reverse().map(([name, u, v]) => ({ name, at: [u, v], a: FIRST[name] || ((q) => during(q, 0, 1)) })),
    live: elevation,
    frame(q) {
      const u = land.uniforms;
      u.uSea.value = within(q, 0, 0.4, 0.95) ** 2;
      u.uBelts.value = during(q, 0) * ramp(q, at(0, 0.35), at(0, 0.45));
      u.uCover.value = ramp(within(q, 1, 0, 0.75), 0, 1);
      draw.value = step(q);
      lineK.value = during(q, 4) + 0.6 * from(q, 5);
    },
  });
}

export const KERALA_STAGES = [
  { name: "From the sea to the crest", stat: 2695, dp: 0, unit: "metres at Anamudi, 93 km from the coast",
    legend: [["ke-low", "Lowland below 7.6 m"], ["ke-mid", "Midland"], ["ke-high", "Highland above 76 m"]],
    text: "Three belts, sorted by height: lowland 7.7% of the state, midland 38.4%, highland 53.8%. The surface model includes treetops, so the true lowland is probably larger. Heights are drawn 17 times taller." },
  { name: "What covers the slopes", stat: 85.8, dp: 1, unit: "% mapped as tree cover, plantations included",
    legend: [["ke-tree", "Trees"], ["ke-grass", "Grassland"], ["ke-crop", "Cropland"], ["ke-built", "Built-up"], ["ke-water", "Water"]],
    text: "462 million pixels of 10 m, counted by district and by height. Coconut and rubber count as trees here: the state itself records 10,815 km² as forest land, a third of the mapped tree cover." },
  { name: "Kochi, pixel by pixel", stat: 1054, dp: 0, unit: "km² of Kerala mapped as built-up in 2021",
    legend: [["ke-built", "Built-up"], ["ke-tree", "Trees"], ["ke-water", "Water"], ["ke-wet", "Wetland"]],
    text: "The harbour, the islands and the city at full resolution, laid over a 30 m surface model. In this 20 km square, trees still cover slightly more ground than buildings." },
  { name: "Fields among the backwaters", stat: 10, dp: 0, unit: "metres of ground in every square",
    legend: [["ke-crop", "Cropland"], ["ke-wet", "Wetland"], ["ke-water", "Water"], ["ke-tree", "Trees"]],
    text: "Vembanad lake and the rice country of Kuttanad. Fields, wetland and open water make up 70% of the square, and thin rows of trees mark the banks between them." },
  { name: "The climb from Kochi", stat: "live", dp: 0, unit: "metres above the sea along the line",
    legend: [["ke-line", "Straight line, coast to Anamudi"]],
    text: "A section sampled every 30 m. The ground stays mostly below 76 m for the first 61 km, then rises more than 2,500 m in the last 32." },
  { name: "Anamudi and the tea hills", stat: 25, dp: 0, unit: "% of this square is grassland, 74% trees",
    legend: [["ke-grass", "Grassland"], ["ke-tree", "Trees"], ["ke-built", "Built-up"]],
    text: "Grassland on the high ground above Munnar, forest and tea below it. Tea has no class of its own, so it hides among trees and grass: a limit worth knowing before using the map." },
];
