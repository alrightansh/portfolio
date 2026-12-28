// Urban growth stop: built-up land year by year from 2000 to 2022, the significant clusters as columns, and three cities
// growing pixel by pixel. GLC_FCS30D yearly maps at 30 m, Getis-Ord Gi* on 5 km cells.
import * as THREE from "three";
import { fetchOk } from "../engine/fetchOk.js";
import { loadJson, makeViews, WINDOW, MAP_UV } from "./stop-kit.js";
import { BASE, SMALL, FACE_TILT, image, classes, dem, COVER, palette, stageAt, stageTools, near, ramp, material, createAtlas } from "./atlas.js";

const S = [0, 0.22, 0.4, 0.61, 0.81, 1];
const { during, from, within, at } = stageTools(S);
export const growthStageOf = stageAt(S);
const KM = [2900, 3360], GRID = [580, 672], TOP_PP = 55; // columns: tallest change in points of built-up share

const landFrag = /* glsl */ `
uniform sampler2D uYears, uLines;
uniform float uYear, uDark;
// share built-up in frame f (0..11, every second year), from a sheet of 2 x 2 tiles with three years in each
float share(float f) {
  float t = floor(f / 3.0), c = f - t * 3.0;
  vec2 half1 = vec2(0.5 / 1160.0, 0.5 / 1344.0);
  vec2 p = clamp(vD * 0.5, half1, 0.5 - half1) + 0.5 * vec2(mod(t, 2.0), floor(t / 2.0));
  vec3 s = textureLod(uYears, p, 0.0).rgb;
  float v = c < 0.5 ? s.r : c < 1.5 ? s.g : s.b;
  return v * v;
}
void main() {
  float l = light(3.0);
  vec3 lines = texture2D(uLines, vD).rgb;
  vec3 col = mix(vec3(0.04, 0.055, 0.095), vec3(0.13, 0.16, 0.23), sqrt(clamp(vZ * 1.6, 0.0, 1.0))) * l * mix(0.5, 1.0, lines.b);
  float f = clamp(uYear * 0.5, 0.0, 10.999), a = share(floor(f)), b = share(floor(f) + 1.0);
  float now = mix(a, b, fract(f)), was = share(0.0), grown = max(now - was, 0.0);
  col += vec3(0.50, 0.62, 0.85) * (1.0 - exp(-was * 7.0)) * 0.75;
  vec3 hot = mix(vec3(0.78, 0.30, 0.62), vec3(1.0, 0.72, 0.36), smoothstep(0.02, 0.3, grown));
  col += hot * (1.0 - exp(-grown * 16.0)) * (1.0 - 0.6 * uDark);
  col += vec3(1.0, 0.85, 0.6) * clamp((b - a) * 6.0, 0.0, 0.5) * (1.0 - uDark);
  col *= mix(0.25, 1.0, 1.0 - smoothstep(8.0, 30.0, uZoom)); // 2.5 km cells are too coarse beside a close-up
  float far = 1.0 - smoothstep(6.0, 30.0, uZoom);
  col = mix(col, vec3(0.62, 0.7, 0.85), lines.g * 0.14 * far);
  col = mix(col, vec3(0.56, 0.83, 1.0), lines.r * 0.8 * far);
  finish(col, 1.0);
}`;
// year each pixel was first built, 1 = 2000 or before ... 23 = 2022, 24 = water (stored x 10)
const cityFrag = /* glsl */ `
uniform sampler2D uIdx;
uniform float uYear;
${COVER}
vec4 pick(vec4 t) {
  float y = floor(t.r * 25.5 + 0.5), age = uYear + 1.0 - y;
  vec3 land = vec3(0.05, 0.068, 0.11);
  if (y > 23.5) return vec4(0.10, 0.21, 0.36, 1.0);
  if (y < 0.5 || age < 0.0) return vec4(land, 1.0);
  float k = (y - 2.0) / 21.0;
  vec3 c = y < 1.5 ? vec3(0.44, 0.49, 0.58) : k < 0.5 ? mix(vec3(0.52, 0.26, 0.80), vec3(0.94, 0.38, 0.40), k * 2.0) : mix(vec3(0.94, 0.38, 0.40), vec3(1.0, 0.88, 0.48), k * 2.0 - 1.0);
  if (y > 1.5) c = mix(vec3(1.0), c, smoothstep(0.0, 1.4, age)); // new pixels flash white
  return vec4(c, 1.0);
}
void main() {
  vec4 c = cover(uIdx, vP);
  vec2 cell = vP * 2640.0, w = fwidth(cell);
  vec2 g = abs(fract(cell - 0.5) - 0.5) / max(w, 1e-5);
  float grid = (1.0 - min(min(g.x, g.y), 1.0)) * smoothstep(0.3, 0.12, max(w.x, w.y));
  finish(c.rgb * (1.0 - 0.35 * grid), uK);
}`;
const barVert = /* glsl */ `
attribute vec4 aCell; // u, v, height 0..1, z score 0..1
attribute float aElev;
uniform float uLift, uRise, uTall;
varying float vS, vH, vZs;
varying vec2 vUv;
${MAP_UV}
void main() {
  vec2 p = vec2((aCell.x - 0.5) * uSize.x, 0.5 - aCell.y) + position.xy * vec2(uSize.x / ${GRID[0]}.0, 1.0 / ${GRID[1]}.0) * 0.86;
  vUv = mapUv(p);
  float grow = smoothstep(0.0, 0.35, uRise * 1.35 - (1.0 - aCell.w));
  vS = 0.6 + 0.4 * max(dot(normal, normalize(vec3(-0.5, -0.5, 0.7))), 0.0);
  vH = position.z; vZs = aCell.w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, aElev * uLift + position.z * aCell.z * uTall * grow, 1.0);
}`;
const barFrag = /* glsl */ `
uniform float uK, uShow;
varying float vS, vH, vZs;
varying vec2 vUv;
${WINDOW}
void main() {
  vec3 c = mix(vec3(0.62, 0.24, 0.62), vec3(0.98, 0.42, 0.36), smoothstep(0.0, 0.35, vZs));
  c = mix(c, vec3(1.0, 0.87, 0.5), smoothstep(0.35, 0.9, vZs));
  gl_FragColor = vec4(c * vS * (0.55 + 0.55 * vH), uK * uShow * windowAt(vUv));
}`;

export async function createGrowth(scene, dpr, stationZ) {
  const cities = ["delhi", "bengaluru", "coimbatore"];
  const [meta, base] = await Promise.all([loadJson(`${BASE}gr-meta-v1.json`), loadJson(`${BASE}in-meta-v1.json`)]);
  const [height, normal, lines, years, cells, ...tex] = await Promise.all([
    dem("in-dem", base.dem.w, base.dem.h, base.dem.max, SMALL ? 2 : 1), image("in-normal"), image("in-lines"), image("gr-years"),
    fetchOk(`${BASE}gr-cells-v1.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint16Array(b)), ...cities.map((c) => classes(`gr-${c}`))]);
  const year = { value: 0 }, cityYear = cities.map(() => ({ value: 0 }));
  const land = { frag: landFrag, uniforms: { uNormal: { value: normal }, uLines: { value: lines }, uYears: { value: years }, uYear: year, uDark: { value: 0 } } };
  const W = { c: [0.5, 0.5], z: 1, tilt: -0.62, yaw: 0, e: 1 };
  const spots = cities.map((s) => { const b = meta.patches[s].near; return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; });
  // each dive ends on the 14 km square with the most new pixels
  const ends = [[0.330291, 0.283942], [0.32114, 0.80385], [0.291753, 0.865945]];
  const keys = [[0, { ...W, tilt: FACE_TILT, yaw: 0.05, e: 0.05 }], [at(0, 0.3), W], [at(0, 1), { ...W, yaw: -0.05 }], [at(1, 0.3), { ...W, tilt: -0.92, yaw: 0.05 }], [at(1, 0.97), { ...W, tilt: -0.98, yaw: 0.35 }]];
  spots.forEach((c, i) => {
    const k = i + 2, yaw = [-0.05, 0.05, -0.05][i];
    if (i) keys.push([at(k, 0.13), { c: [(ends[i - 1][0] + c[0]) / 2, (ends[i - 1][1] + c[1]) / 2], z: i === 1 ? 1.8 : 6, tilt: -0.55, yaw: 0, e: 0.3 }]);
    keys.push([at(k, 0.45), near(c, 52, KM[0], -0.45, yaw)], [at(k, 0.97), near(ends[i], 14, KM[0], -0.4, -yaw)]);
  });
  const zoomOf = makeViews(keys);
  const inSite = (q, i) => (q >= S[i + 2] && (i === 2 || q < at(i + 3, 0.13)) ? 1 : 0);
  const pal = { value: palette([]) };
  const patches = cities.map((s, i) => ({ flat: true, box: meta.patches[s].near, frag: cityFrag, uniforms: { uNormal: { value: normal }, uIdx: { value: tex[i] }, uYear: cityYear[i], uPal: pal },
    k: (q) => inSite(q, i) * ramp(Math.log(zoomOf(q).z), Math.log(9), Math.log(24)) }));
  const bars = { uRise: { value: 0 }, uK: { value: 0 }, uTall: { value: 0.3 } };
  const extras = ({ shared, at: ground }) => {
    const n = cells.length / 4, cell = new Float32Array(n * 4), elev = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = (cells[i * 4] + 0.5) / GRID[0], v = (cells[i * 4 + 1] + 0.5) / GRID[1];
      cell.set([u, v, Math.max(cells[i * 4 + 2] / 100 / TOP_PP, 0.004), Math.min(1, cells[i * 4 + 3] / 100 / 45)], i * 4);
      elev[i] = ground(u, v);
    }
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), g = new THREE.InstancedBufferGeometry();
    g.index = box.index;
    g.setAttribute("position", box.attributes.position); g.setAttribute("normal", box.attributes.normal);
    g.setAttribute("aCell", new THREE.InstancedBufferAttribute(cell, 4)); g.setAttribute("aElev", new THREE.InstancedBufferAttribute(elev, 1));
    g.instanceCount = n;
    return [{ mesh: new THREE.Mesh(g, material(barVert, barFrag, { ...shared, ...bars }, { depthWrite: true })), on: () => bars.uK.value }];
  };
  const run = (q, i) => 22 * within(q, i + 2, 0.42, 0.88);
  const lerp = (list, y) => { const i = Math.min(list.length - 2, y | 0); return list[i] + (list[i + 1] - list[i]) * (y - i); };
  const nowYear = (q) => (q < S[1] ? year.value : q < S[2] ? 22 : run(q, growthStageOf(q) - 2));
  const label = () => String(2000 + Math.round(nowYear(last)));
  let last = 0;
  return createAtlas(scene, dpr, stationZ, {
    margin: [0.25, 0.05],
    order: 5200, stages: S, km: KM, dem: height, lift: 0.06, land, patches, extras, keys,
    labels: [{ name: label, cls: "big year", at: [0.86, 0.66], a: (q) => during(q, 0) },
      ...meta.clusters.filter((c) => !c[0].includes(",")).slice(0, 6).map(([name, u, v, km2]) => ({ name: `${name} +${km2.toLocaleString("en-US")} km²`, cls: "solar", at: [u, v], a: (q) => during(q, 1), h: () => 0.12 * bars.uRise.value + height.at(u, v) * 0.06 })),
      ...ends.map(([u, v], i) => ({ name: label, cls: "big year", at: [u, v], a: (q) => during(q, i + 2) * ramp(q, at(i + 2, 0.36), at(i + 2, 0.42)) * 0.9 })),
      ...["Delhi", "Bengaluru", "Coimbatore"].map((name, i) => ({ name, at: spots[i], a: (q) => during(q, i + 2) * (1 - ramp(q, at(i + 2, 0.25), at(i + 2, 0.34))) }))],
    live: (q) => (q < S[1] ? lerp(meta.national, year.value) : q < S[2] ? 0 : lerp(meta.patches[cities[growthStageOf(q) - 2]].built, nowYear(q))),
    frame(q) {
      last = q;
      year.value = 22 * within(q, 0, 0.15, 0.92);
      land.uniforms.uDark.value = from(q, 1);
      cityYear.forEach((c, i) => { c.value = run(q, i); });
      bars.uRise.value = ramp(q, at(1, 0), at(1, 0.65));
      bars.uK.value = during(q, 1);
    },
  });
}

const AGES = [["gr-old", "Built by 2000"], ["ramp", "2001", "2022", "growth"]];
export const GROWTH_STAGES = [
  { name: "Twenty-two years of building", stat: "live", dp: 0, unit: "km² mapped as built-up, year by year", legend: AGES,
    text: "Built-up land grew from 50,908 km² in 2000 to 81,940 km² in 2022, up 61%, read from yearly maps with 30 m pixels. The first three years hold 35% of the growth, which may partly be the product." },
  { name: "Where growth clusters", stat: 43, dp: 0, unit: "% of all growth lies on 11% of the land",
    legend: [["ramp", "z 3.8", "45+", "growth"], ["gr-bar", "Height = growth"]],
    text: "Each column is a 5 km cell whose neighbourhood grew faster than chance allows at 99% confidence: 14,918 cells in 126 clusters, after testing 132,138 cells and correcting for that many tests." },
  { name: "Delhi fills in", stat: "live", dp: 0, unit: "km² built-up in this 79 km frame", legend: AGES,
    text: "Every square is one 30 m pixel, coloured by the year it was first mapped as built-up. The frame goes from 1,143 km² in 2000 to 1,835 km² in 2022, and the capital's cluster ranks second in India." },
  { name: "Bengaluru doubles", stat: "live", dp: 0, unit: "km² built-up in this 79 km frame", legend: AGES,
    text: "From 412 km² in 2000 to 963 km² in 2022 in this frame. The strongest single cell in the country is here, with a z score of 68." },
  { name: "Coimbatore's quiet belt", stat: "live", dp: 0, unit: "km² built-up in this 79 km frame", legend: AGES,
    text: "Not the megacities: the belt from Coimbatore to Salem is the largest cluster in India, with 1,117 km² added by a chain of towns that grew at the same time." },
];
