// Land cover stop: India in 33 classes, built up group by group, then three dives to where every 10 m pixel shows, each
// wiping from the 30 m map to the 10 m one. GLC_FCS30D 2022 and ESA WorldCover 2021, official class colours.
import * as THREE from "three";
import { loadJson, makeViews } from "./stop-kit.js";
import { BASE, SMALL, FACE_TILT, image, classes, dem, palette, COVER, stageAt, stageTools, near, ramp, createAtlas } from "./atlas.js";

const S = [0, 0.2, 0.34, 0.57, 0.78, 1];
const { during, from, within, at } = stageTools(S);
export const indiaStageOf = stageAt(S);
const KM = [2900, 3360], TILT = -0.62;
// class number order: GLC_FCS30D codes 10, 11, 12, 20, 51 ... 220 (tools/atlas/build_atlas.py). [colour, group]
const GLC = [["#ffff64", 0], ["#ffff64", 0], ["#ffff00", 0], ["#aaf0f0", 0], ["#4c7300", 1], ["#006400", 1], ["#aac800", 1], ["#00a000", 1],
  ["#005000", 1], ["#003c00", 1], ["#286400", 1], ["#285000", 1], ["#a0b432", 1], ["#788200", 1], ["#966400", 2], ["#964b00", 2], ["#966400", 2],
  ["#ffb432", 3], ["#ffdcd2", 6], ["#ffebaf", 6], ["#ffd278", 6], ["#ffebaf", 6], ["#00a884", 4], ["#73ffdf", 4], ["#9ebbd7", 4], ["#828282", 4],
  ["#f57ab6", 4], ["#66cdab", 4], ["#444f89", 4], ["#c31400", 5], ["#fff5d7", 6], ["#dcdcdc", 6], ["#fff5d7", 6], ["#0046c8", 7], ["#ffffff", 8]];
const WC = ["#006400", "#ffbb22", "#ffff4c", "#f096ff", "#fa0000", "#b4b4b4", "#f0f0f0", "#0064c8", "#0096a0", "#00cf75", "#fae6a0"].map((c) => [c]);
const GROUPS = [4, 14, 17, 18, 25, 26, 32, 33, 33]; // classes on the map once each group is in: cropland, forest, shrubland ...

const landFrag = /* glsl */ `
uniform sampler2D uIdx, uLines;
uniform float uBuild, uCrops;
${COVER}
vec4 pick(vec4 t) {
  float has = step(0.002, t.r);
  vec4 c = pal(t.r);
  float g = floor(c.a * 255.0 + 0.5);
  float on = has * smoothstep(0.0, 0.5, uBuild - g - 0.45 * vD.y);
  vec3 col = c.rgb + 0.35 * (1.0 - smoothstep(0.0, 0.8, uBuild - g - 0.45 * vD.y)) * on; // a class flares as it lands
  col = mix(col, mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))) * 0.28, col * 1.05, step(g, 0.5)), uCrops);
  return vec4(col * on, on);
}
void main() {
  float l = light(3.0);
  vec3 lines = texture2D(uLines, vD).rgb;
  vec3 ground = mix(vec3(0.045, 0.065, 0.11), vec3(0.17, 0.21, 0.29), sqrt(clamp(vZ * 1.6, 0.0, 1.0))) * l;
  ground *= mix(0.5, 1.0, lines.b);
  vec4 c = cover(uIdx, vD);
  vec3 col = mix(ground, c.rgb * mix(1.0, l, 0.65) * 0.92, c.a);
  float far = 1.0 - smoothstep(6.0, 30.0, uZoom);
  col = mix(col, vec3(0.03, 0.05, 0.08), lines.g * 0.55 * far * (1.0 - lines.r));
  col = mix(col, vec3(0.56, 0.83, 1.0), lines.r * 0.9 * far);
  finish(col, 1.0);
}`;
const midFrag = /* glsl */ `
uniform sampler2D uIdx;
${COVER}
vec4 pick(vec4 t) { float has = step(0.002, t.r); return vec4(pal(t.r).rgb * has, has); }
void main() { vec4 c = cover(uIdx, vP); finish(c.rgb * 0.92, c.a * uK); }`;
// left of the line the 10 m map, right of it the 30 m one
const nearFrag = /* glsl */ `
uniform sampler2D uIdx, uPalWc;
uniform float uWipe;
${COVER}
float side;
vec4 pick(vec4 t) {
  float code = side > 0.5 ? t.r : t.g, has = step(0.002, code);
  vec3 c = side > 0.5 ? texelFetch(uPalWc, ivec2(int(code * 255.0 / 4.0 + 0.5), 0), 0).rgb : pal(code).rgb;
  return vec4(c * has, has);
}
void main() {
  float x = (vD.x - uC.x) * uZoom, line = x - uWipe;
  side = step(line, 0.0);
  vec4 c = cover(uIdx, vP);
  // hairlines between pixels once they are large enough to see
  vec2 cell = vP * 2048.0, w = fwidth(cell);
  vec2 g = abs(fract(cell - 0.5) - 0.5) / max(w, 1e-5);
  float grid = (1.0 - min(min(g.x, g.y), 1.0)) * smoothstep(0.3, 0.12, max(w.x, w.y));
  vec3 col = c.rgb * 0.94 * (1.0 - 0.3 * grid);
  float edge = 1.0 - smoothstep(0.0, 1.5, abs(line) / max(fwidth(x), 1e-6));
  col = mix(col, vec3(0.86, 0.95, 1.0), edge * step(abs(uWipe), 0.69));
  finish(col, max(c.a, edge * 0.5) * uK);
}`;

export async function createIndia(scene, dpr, stationZ) {
  const meta = await loadJson(`${BASE}in-meta-v1.json`), sites = ["sundarbans", "harike", "delhi"];
  const [height, normal, lines, idx, ...tex] = await Promise.all([
    dem("in-dem", meta.dem.w, meta.dem.h, meta.dem.max, SMALL ? 2 : 1), image("in-normal"), image("in-lines"), classes(SMALL ? "in-fine-sm" : "in-fine"),
    ...sites.flatMap((s) => [classes(`in-${s}-mid`), classes(`in-${s}`)])]);
  const pal = { value: palette(GLC) }, palWc = { value: palette(WC) };
  const land = { frag: landFrag, uniforms: { uNormal: { value: normal }, uIdx: { value: idx }, uLines: { value: lines }, uPal: pal, uBuild: { value: 0 }, uCrops: { value: 0 } } };
  const wipes = sites.map(() => ({ value: -0.7 }));
  const W = { c: [0.5, 0.5], z: 1, tilt: TILT, yaw: 0, e: 1 };
  const spots = sites.map((s) => { const b = meta.patches[s].near; return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; });
  // each dive ends where the most classes meet within a kilometre or so
  const ends = [[0.722095, 0.502385], [0.253257, 0.196025], [0.32384, 0.282555]];
  const keys = [[0, { ...W, tilt: FACE_TILT, yaw: -0.05, e: 0.05 }], [at(0, 0.35), W], [at(0, 1), { ...W, yaw: 0.05 }], [at(1, 0.95), { ...W, yaw: -0.02 }]];
  spots.forEach((c, i) => {
    const k = i + 2, yaw = [0.04, -0.05, 0.05][i];
    if (i) keys.push([at(k, 0.12), { c: [(ends[i - 1][0] + c[0]) / 2, (ends[i - 1][1] + c[1]) / 2], z: 1.9, tilt: -0.5, yaw: 0, e: 0.3 }]);
    keys.push([at(k, i ? 0.5 : 0.42), near(c, 13, KM[0], -0.42, yaw)], [at(k, 0.96), near(ends[i], 1.3, KM[0], -0.3, -yaw)]);
  });
  // while a site's patches are down: from the dive's middle to the next climb
  const zoomOf = makeViews(keys);
  const inSite = (q, i) => { const k = i + 2; return q >= S[k] && (i === 2 || q < at(k + 1, 0.12)) || (q >= at(k, 0) && i === 2) ? 1 : 0; };
  const patches = sites.flatMap((s, i) => [
    { flat: true, box: meta.patches[s].mid, frag: midFrag, uniforms: { uIdx: { value: tex[i * 2] }, uPal: pal, uNormal: { value: normal } },
      k: (q) => inSite(q, i) * ramp(Math.log(zoomOf(q).z), Math.log(4), Math.log(9)) },
    { flat: true, box: meta.patches[s].near, frag: nearFrag, uniforms: { uIdx: { value: tex[i * 2 + 1] }, uPal: pal, uPalWc: palWc, uWipe: wipes[i], uNormal: { value: normal } },
      k: (q) => inSite(q, i) * ramp(Math.log(zoomOf(q).z), Math.log(30), Math.log(70)) }]);
  const build = (q) => 9.6 * within(q, 0, 0.12, 0.92);
  return createAtlas(scene, dpr, stationZ, {
    margin: [0.25, 0.05],
    order: 5000, stages: S, km: KM, dem: height, lift: 0.075, land, patches, keys,
    labels: [...meta.cities.map(([name, u, v]) => ({ name, at: [u, v], a: (q) => during(q, 0, 1) })),
      ...["Sundarbans", "Harike", "Delhi"].map((name, i) => ({ name, at: spots[i], a: (q) => during(q, i + 2) * (1 - ramp(zoomOf(q).z, 40, 120)) }))],
    live: (q, view) => (q < S[1] ? GROUPS.reduce((n, c, g) => (build(q) - g > 0.6 ? c : n), 0) : view.z),
    frame(q) {
      land.uniforms.uBuild.value = build(q);
      land.uniforms.uCrops.value = during(q, 1);
      wipes.forEach((w, i) => { w.value = -0.7 + 1.4 * ramp(within(q, i + 2, 0.55, 0.8), 0, 1); });
    },
  });
}

const DIVE = "times closer than the whole map";
export const INDIA_STAGES = [
  { name: "Thirty-three kinds of land", stat: "live", dp: 0, unit: "of 33 classes on the map",
    legend: [["g-crop", "Cropland"], ["g-forest", "Forest"], ["g-grass", "Grassland"], ["g-wet", "Wetland"], ["g-built", "Built-up"], ["g-water", "Water"]],
    text: "India in 2022, class by class. Every 30 m pixel was counted by state and class with its true area, and each cell drawn here takes the class most of them belong to." },
  { name: "More than half is farmed", stat: 55.1, dp: 1, unit: "% mapped as cropland in this dataset, 44.9% in the other",
    legend: [["g-crop", "Rainfed"], ["g-irr", "Irrigated"]],
    text: "Rainfed cropland alone covers 1,023,781 km², 31.3% of India. A second dataset, counted from 41.8 billion pixels of 10 m, finds ten points less, so both are published side by side." },
  { name: "Down to the pixel: Sundarbans", stat: "live", dp: 0, unit: DIVE,
    legend: [["wc-mangrove", "Mangrove"], ["wc-water", "Water"], ["g-mangrove", "Mangrove at 30 m"]],
    text: "The tidal forest at 30 m, then the line passes and the 10 m map takes over. Every small square is one ground pixel, never smoothed or sharpened." },
  { name: "Fields and canals: Harike", stat: "live", dp: 0, unit: DIVE,
    legend: [["wc-crop", "Cropland"], ["wc-tree", "Trees"], ["wc-shrub", "Shrubland"], ["wc-wet", "Wetland"], ["g-irr", "Irrigated at 30 m"]],
    text: "Where the Beas meets the Sutlej in Punjab. In the 20 km square around it, 83% of the pixels are cropland in the 10 m map, and 84% are irrigated cropland in the 30 m one." },
  { name: "A capital in squares: Delhi", stat: "live", dp: 0, unit: DIVE,
    legend: [["wc-built", "Built-up"], ["wc-tree", "Trees"], ["wc-grass", "Grassland"], ["g-built", "Built-up at 30 m"]],
    text: "The 30 m map calls 69% of this square built-up, the 10 m map 59%: smaller pixels can tell more of the trees from the roofs. The Yamuna cuts through on the east side." },
];
