// Orchestrates boot, virtual scroll, scene, stations, labels, outro and audio.
import * as THREE from "three";
import { P } from "./config.js";
import { createWorld } from "./scene.js";
import { createStations, dizzyTexture, catTexture } from "./stations.js";
import { createAmbience } from "./audio.js";
import { splitInto, blockInto, show, hide, swapper, makeLabel, makeTicks, magnet, makeResearchHud, REDUCED } from "./ui.js";
import { initTransitions } from "./transition.js";
import { createResearch, RESEARCH_STAGES, EQ_TERMS, stageOf, subOf } from "./research.js";
import { createEnergy, ENERGY_STAGES, energyStageOf } from "./energy.js";
import { createHimachal, HIMACHAL_STAGES, himachalStageOf, himachalSubOf } from "./himachal.js";
import { createLidar, LIDAR_STAGES, lidarStageOf, lidarSubOf } from "./lidar.js";
import { createIndia, INDIA_STAGES, indiaStageOf } from "./atlas-india.js";
import { createKerala, KERALA_STAGES, keralaStageOf } from "./atlas-kerala.js";
import { createGrowth, GROWTH_STAGES, growthStageOf } from "./atlas-growth.js";
import { createPlume, PLUME_STAGES, plumeStageOf } from "./atlas-plume.js";
import { createLakes, LAKES_STAGES, lakesStageOf } from "./atlas-lakes.js";
import { STATIONS, OUTRO } from "./content.js";
import { NO_GPU } from "./gpu.js";
import { createClock } from "../engine/clock.js";
import { createQuality } from "../engine/quality.js";
import { createStateMachine } from "../engine/stateMachine.js";

const FONT = "'Overused Grotesk', system-ui, sans-serif";
const INTRO_MS = 3500;
const CAM0 = 5.5;
const START_HINT = matchMedia("(pointer: coarse)").matches ? "Swipe to dive in" : "Scroll to dive in";

const $ = (id) => document.getElementById(id);
const canvas = $("scene");
// Without WebGL there is no flight: show the page's plain-HTML version (#fallback) instead of a loader stuck at 0%.
document.documentElement.classList.add("flight-started");
function noFlight(reason) {
  console.warn("Showing the plain version of the page:", reason);
  document.documentElement.classList.add("no-flight");
}
// The flight is GPU only: drawn on the processor it is either a slideshow or a blur.
if (NO_GPU) {
  $("fbNote").hidden = true; $("fbNoGpu").hidden = false;
  noFlight("no graphics acceleration");
  throw new Error("The 3D flight needs graphics acceleration");
}
let world;
try { world = createWorld(canvas); } catch (err) { noFlight(err); throw err; }
const audio = createAmbience();

// ---------------- stations ----------------
const loader = new THREE.TextureLoader();
const tex = (url) => loader.load(url);
const isMapStop = (s) => Boolean(s.lidar || s.research || s.energy || s.himachal || s.atlas); // pinned stops with their own HUD
// Stops that share the atlas base (atlas.js); key: the flag in content.js, and the HUD section is #at-<key>.
const ATLAS = [
  { key: "plume", create: createPlume, stages: PLUME_STAGES, stageOf: plumeStageOf },
  { key: "india", create: createIndia, stages: INDIA_STAGES, stageOf: indiaStageOf },
  { key: "kerala", create: createKerala, stages: KERALA_STAGES, stageOf: keralaStageOf },
  { key: "growth", create: createGrowth, stages: GROWTH_STAGES, stageOf: growthStageOf },
  { key: "lakes", create: createLakes, stages: LAKES_STAGES, stageOf: lakesStageOf },
];
const defs = STATIONS.map((s) => isMapStop(s) ? { kind: "none" } : s.glass
  ? { kind: "glass", texture: s.glass === "dizzy" ? dizzyTexture() : tex(s.glass) }
  : { kind: "glyph", glyph: s.glyph, height: s.glyphHeight });
let stations = null;
const stops = []; // map stops once loaded: { stop, hud, key }

const cat = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28),
  new THREE.MeshBasicMaterial({ map: catTexture(), transparent: true, side: THREE.DoubleSide, opacity: 0 }));
const dizzyIndex = STATIONS.findIndex((s) => s.glass === "dizzy");
const dizzyZ = P.statFirstZ - dizzyIndex * P.statSpacing;
cat.position.set(0.78, 1.2, dizzyZ);
world.scene.add(cat);

// ---------------- labels / chrome ----------------
const labelHost = $("labels");
const labels = STATIONS.map((s) => isMapStop(s) ? { set: () => false } : makeLabel(labelHost, s));
const stationZ = STATIONS.map((_, i) => P.statFirstZ - i * P.statSpacing);

// Scroll px -> flight distance. The camera slows to a crawl while a map stop is pinned, so its
// stages get room to play out. Each pin covers flight distance da..db and scroll sa..sb.
const LI_Z = stationZ[STATIONS.findIndex((s) => s.lidar)];
const RS_Z = stationZ[STATIONS.findIndex((s) => s.research)];
const EN_Z = stationZ[STATIONS.findIndex((s) => s.energy)];
const HP_Z = stationZ[STATIONS.findIndex((s) => s.himachal)];
// A map stop that fails to load loses its pin, so the flight never crawls through empty space.
const K = P.scrollSpeed;
const lost = new Set(); // station indices of map stops that failed to load
let PINS = [];
function buildPins() {
  PINS = [];
  STATIONS.forEach((s, i) => {
    if (!isMapStop(s) || lost.has(i)) return;
    const prev = PINS[PINS.length - 1] || { db: 0, sb: 0 };
    const da = CAM0 - (stationZ[i] + P.researchView), sa = prev.sb + (da - prev.db) / K;
    PINS.push({ da, db: da + P.researchPin, sa, sb: sa + P.researchPin / (K * P.researchDwell) });
  });
}
buildPins();
function distFor(s) {
  let prev = { db: 0, sb: 0 };
  for (const p of PINS) {
    if (s <= p.sa) break;
    if (s <= p.sb) return p.da + (s - p.sa) * K * P.researchDwell;
    prev = p;
  }
  return prev.db + (s - prev.sb) * K;
}
function scrollFor(d) {
  let prev = { db: 0, sb: 0 };
  for (const p of PINS) {
    if (d <= p.da) break;
    if (d <= p.db) return p.sa + (d - p.da) / (K * P.researchDwell);
    prev = p;
  }
  return prev.sb + (d - prev.db) / K;
}
let MAX_SCROLL = scrollFor(-(P.outroButtonZ - 12));

const leftHint = swapper($("hint"));
const audioLabel = swapper($("audioLabel"));
// Fly to a station: the ticks, and deep links such as /#neugal from the work pages.
function flyTo(i) {
  target = Math.max(0, Math.min(MAX_SCROLL, scrollFor(CAM0 - (stationZ[i] + 3.3))));
}
const hashStation = () => STATIONS.findIndex((s) => s.id && s.id === decodeURIComponent(location.hash.slice(1)));
function flyToHash() {
  const i = hashStation();
  if (i >= 0) flyTo(i);
}
addEventListener("hashchange", () => { if (introDone) flyToHash(); });
const ticks = makeTicks($("ticks"), STATIONS.length, flyTo, STATIONS.map((s) => `Fly to ${s.title}`));
const huds = {
  lidar: makeResearchHud($("lidar"), LIDAR_STAGES, [], lidarStageOf, lidarSubOf),
  research: makeResearchHud($("research"), RESEARCH_STAGES, EQ_TERMS, stageOf, subOf),
  energy: makeResearchHud($("energy"), ENERGY_STAGES, [], energyStageOf, () => -1),
  himachal: makeResearchHud($("himachal"), HIMACHAL_STAGES, [], himachalStageOf, himachalSubOf),
  ...Object.fromEntries(ATLAS.map((a) => [a.key, makeResearchHud($(`at-${a.key}`), a.stages, [], a.stageOf, () => -1)])),
};

// hero
const heroA = $("heroA"), heroB = $("heroB"), heroP = $("heroP");
const heroChars = [splitInto(heroA, heroA.dataset.text, 30), splitInto(heroB, heroB.dataset.text, 30, 120),
  blockInto(heroP, heroP.dataset.text, 300)];

// outro
const outroLabel = $("outroLabel"), outroBtn = $("outroBtn"), outroWork = $("outroWork");
const btnMagnet = magnet(outroBtn, P.magnetRadius, P.magnetStrength);
const outro = { phase: 0, enteredAt: 0, ready: false, chars: [], prevZ: CAM0 };
function outroText(phase) {
  hide(outro.chars);
  const t = phase === 1 ? OUTRO.phase1 : OUTRO.phase2;
  setTimeout(() => {
    if (outro.phase !== phase) return;
    audio.whoosh();
    outro.chars = splitInto(outroLabel, t, 35);
    show(outro.chars);
    if (phase === 2) setTimeout(() => { if (outro.phase === 2) outro.ready = true; }, 250 + 35 * t.length);
  }, outro.chars.length ? 35 * outro.chars.length + 350 : 0);
}
function updateOutro(camZ, now, dt) {
  let next = outro.phase;
  if (camZ > P.outroPhase1Z) next = 0;
  else if (outro.phase === 0 && camZ < outro.prevZ - 0.001) next = 1;
  else if (outro.phase === 1 && now - outro.enteredAt >= P.outroHoldMs) next = 2;
  outro.prevZ = camZ;
  if (next !== outro.phase) {
    outro.phase = next;
    outro.ready = false;
    if (next === 1) outro.enteredAt = now;
    if (next === 0) { hide(outro.chars); outro.chars = []; } else outroText(next);
  }
  const vis = outro.phase === 2 && outro.ready;
  outroBtn.style.opacity = vis ? "1" : "0";
  outroBtn.style.pointerEvents = vis ? "auto" : "none";
  outroWork.style.opacity = vis ? "1" : "0";
  outroWork.style.pointerEvents = vis ? "auto" : "none";
  btnMagnet(dt, pointer, vis);
}

// ---------------- input: virtual scroll ----------------
let target = 0, smooth = 0, booted = false, introDone = false;
const pointer = { x: 0, y: 0, has: false };
// Reduced motion: scrolling steps from stop to stop (the camera cuts) instead of flying through the space between.
const stopScroll = () => [0, ...STATIONS.map((_, i) => Math.max(0, Math.min(MAX_SCROLL, scrollFor(CAM0 - (stationZ[i] + 3.3))))), MAX_SCROLL];
let stepAcc = 0, stepAt = 0;
function stepStop(dir) {
  const now = performance.now();
  if (now - stepAt < 450) return;
  stepAt = now;
  const marks = stopScroll();
  const next = dir > 0 ? marks.find((v) => v > target + 1) : [...marks].reverse().find((v) => v < target - 1);
  if (next !== undefined) target = next;
}
addEventListener("wheel", (e) => {
  if (!booted) return;
  e.preventDefault();
  if (REDUCED) { stepAcc += e.deltaY; if (Math.abs(stepAcc) > 60) { stepStop(Math.sign(stepAcc)); stepAcc = 0; } return; }
  const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1;
  target = Math.max(0, Math.min(MAX_SCROLL, target + e.deltaY * k));
}, { passive: false });
// Touch: a swipe moves the flight and keeps gliding after release (fling with friction).
const TOUCH_GAIN = 3.2, FLING_FRICTION = 3.2, FLING_MAX = 9000;
let drag = false, dragY = 0, downX = 0, downY = 0, dragT = 0, fling = 0;
addEventListener("pointerdown", (e) => {
  if (e.button === 0 || e.pointerType === "touch") {
    drag = true; dragY = e.clientY; downX = e.clientX; downY = e.clientY; dragT = performance.now(); fling = 0;
  }
});
addEventListener("pointermove", (e) => {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.has = true;
  const { nx, ny } = world.pointer(e);
  if (e.pointerType !== "touch") { orbit.yawT = 0.18 * nx; orbit.pitchT = -0.08 * ny; orbit.active = true; }
  if (drag && booted && !REDUCED) {
    const gain = e.pointerType === "touch" ? TOUCH_GAIN : 1;
    const d = (dragY - e.clientY) * gain, now = performance.now();
    const v = d / Math.max(1, now - dragT) * 1000;
    fling = fling * 0.6 + v * 0.4; // smoothed px/s for the release
    dragY = e.clientY; dragT = now;
    target = Math.max(0, Math.min(MAX_SCROLL, target + d));
  }
});
addEventListener("pointerup", (e) => {
  if (REDUCED && drag && booted && Math.abs(downY - e.clientY) > 40) stepStop(Math.sign(downY - e.clientY));
  drag = false;
  if (e.pointerType !== "touch" || performance.now() - dragT > 80) fling = 0;
  fling = Math.max(-FLING_MAX, Math.min(FLING_MAX, fling));
  if (booted && Math.hypot(e.clientX - downX, e.clientY - downY) < 6 && e.target === canvas) world.click();
});
addEventListener("pointercancel", () => { drag = false; fling = 0; });
document.addEventListener("pointerleave", () => { world.leave(); orbit.active = false; orbit.yawT = orbit.pitchT = 0; });
addEventListener("keydown", (e) => {
  if (!booted) return;
  const step = { ArrowDown: 160, PageDown: innerHeight, " ": innerHeight, ArrowUp: -160, PageUp: -innerHeight }[e.key];
  if (step && REDUCED) stepStop(Math.sign(step));
  else if (step) target = Math.max(0, Math.min(MAX_SCROLL, target + step));
});

// Reduced motion starts with the ambient animation paused; the button plays or pauses it at any time.
let motionPaused = REDUCED;
const motionBtn = $("motionBtn");
const motionLabel = swapper($("motionLabel"));
const setMotionUi = () => {
  motionLabel(motionPaused ? "Play" : "Pause");
  motionBtn.setAttribute("aria-label", motionPaused ? "Play background motion" : "Pause background motion");
  motionBtn.setAttribute("aria-pressed", String(!motionPaused));
};
setMotionUi();
motionBtn.addEventListener("click", () => { motionPaused = !motionPaused; setMotionUi(); });
// A hidden tab stops drawing on its own (no animation frames); audio sleeps with it.
document.addEventListener("visibilitychange", () => audio.sleep(document.hidden));

$("audioBtn").addEventListener("click", () => {
  const on = audio.toggle();
  audioLabel(on ? "Audio on" : "Audio off");
  $("eq").classList.toggle("on", on);
});

// ---------------- quality, clock, flight state ----------------
// Quality tiers from the measured frame time (engine/quality.js): over budget for 1 s steps down, comfortably under
// for 5 s steps up. Budget: 60 fps on laptops and desktops, 30 fps on phones. Tiers set the render scale.
const COARSE = matchMedia("(pointer: coarse)").matches;
const TIER_SCALE = { high: 1, medium: 0.9, low: 0.8 }; // never softer than 80%: sharpness matters more than the last few fps
const BUDGET_MS = 1000 / (COARSE ? 30 : 60);
const quality = createQuality({ budgetMs: BUDGET_MS, onChange: (t) => world.setScale(TIER_SCALE[t]) });
// Motion advances in fixed 1/60 s steps (engine/clock.js), so the flight feels the same at 30, 60 or 144 fps.
const clock = createClock({ step: 1 / 60, maxSub: 4 });
// boot -> hero -> cruise -> approach -> inspect -> depart -> cruise
const machine = createStateMachine("boot");
machine.on((to) => { document.body.dataset.flight = to; });
let debug = null;
if (new URLSearchParams(location.search).has("debug")) {
  document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/debug.css" }));
  import("../engine/debug.js").then(({ createDebug }) => { debug = createDebug({ renderer: world.renderer, quality, machine }); });
}

// ---------------- frame loop ----------------
const orbit = { pitch: 0, yaw: 0, pitchT: 0, yawT: 0, active: false };
const vel = { last: 0, base: 0, fx: 0, kick: 0 };
const CALM_RATE = 3; // per second, how fast the ambient field dims and returns around a map stop
let introStart = -1, last = performance.now(), hintState = "", mapWait = false, calm = 0, heroLive = true, stopTick = 0, prevSmooth = 0;
// One fixed physics step of the scroll flight: the fling decays, the camera eases towards the target, and the
// scroll-speed kick and orbit settle. All rates were tuned per 60 fps frame, which is now exactly one step.
function stepFlight(h) {
  if (!drag && Math.abs(fling) > 5) {
    target = Math.max(0, Math.min(MAX_SCROLL, target + fling * h));
    fling *= Math.exp(-FLING_FRICTION * h);
  }
  prevSmooth = smooth;
  if (REDUCED) smooth = target; // reduced motion: cut, never fly
  else smooth += (target - smooth) * 0.08;
  const travelled = distFor(smooth) / K;
  const x = Math.abs(travelled - vel.last);
  vel.last = travelled;
  vel.base += (x - vel.base) * 0.04;
  // reduced motion: no camera roll or zoom kick on fast scrolls
  const c = REDUCED ? 0 : 1 - Math.exp(-(0.18 * Math.max(0, x - vel.base)));
  vel.fx += (c - vel.fx) * (c > vel.fx ? 0.09 : 0.04);
  const rate = orbit.active ? 0.05 : 0.02;
  orbit.pitch += (orbit.pitchT - orbit.pitch) * rate;
  orbit.yaw += (orbit.yawT - orbit.yaw) * rate;
}

// Flight state from where the camera is: near a map stop is approach, its pinned stretch is inspect.
function flightState(camZ, pinned) {
  if (!introDone) return;
  const st = machine.state;
  const nearStop = STOP_DEFS.some((d) => camZ < d.z + P.researchView + 4 && camZ > d.z - 2);
  if (st === "hero" && smooth > 40) machine.go("cruise");
  else if (st === "cruise" && smooth <= 40) machine.go("hero");
  else if ((st === "cruise" || st === "depart") && nearStop) machine.go("approach");
  else if (st === "approach" && pinned) machine.go("inspect");
  else if (st === "approach" && !nearStop) machine.go("cruise");
  else if (st === "inspect" && !pinned) machine.go("depart");
  else if (st === "depart" && !nearStop) machine.go(smooth <= 40 ? "hero" : "cruise");
}
function frame(now) {
  const raw = now - last;
  const dt = Math.min(raw / 1000, 0.05);
  if (debug) debug.begin();
  if (introDone) quality.sample(raw);
  machine.update(dt);
  last = now;
  const il = introStart < 0 ? 0 : Math.min((now - introStart) / INTRO_MS, 1);
  const intro = { linear: il, eased: 1 - Math.pow(1 - il, 3) };

  const alpha = clock.tick(raw / 1000, stepFlight);
  const drawn = prevSmooth + (smooth - prevSmooth) * alpha; // interpolated between the last two steps
  const w = -distFor(drawn);

  const ambientDt = motionPaused ? 0 : dt; // paused: the terrain, dust and stations hold still
  const { camZ, tunnel, time } = world.update(ambientDt, { w, orbitPitch: orbit.pitch, orbitYaw: orbit.yaw, velFx: vel.fx, calm }, intro);
  if (stations) stations.update(ambientDt, camZ, time, world.pointerNDC, world.presence, world.speedFactor);
  if (booted && (++stopTick & 15) === 0) {
    const linked = introDone ? -1 : hashStation(); // a deep link's map loads first, not the start of the flight
    manageStops(camZ, linked >= 0 ? stationZ[linked] : CAM0 - distFor(target));
  }
  let pinned = false;
  for (const { stop, hud } of stops) {
    const q = stop.update(dt, camZ, time, world.camera);
    const on = introDone && camZ <= stop.pinStart + 1.2 && camZ >= stop.pinEnd - 0.5;
    if (on) pinned = true;
    hud.update(on, q, dt, stop.live ? stop.live() : 0);
    hud.place(stop.overlay(world.camera));
  }
  calm += ((pinned ? 1 : 0) - calm) * Math.min(1, dt * CALM_RATE); // read by the next frame's world.update
  flightState(camZ, pinned);

  // cat orbits the MakeMeDizzy wall
  const catK = Math.max(0, 1 - Math.abs(camZ - dizzyZ - 2.5) / 3.2);
  cat.material.opacity = catK;
  cat.visible = catK > 0.01;
  cat.rotation.y = time * 2.2;
  cat.position.y = 1.2 + Math.sin(time * 1.3) * 0.05;

  // hero drifts apart as the flight begins
  if (drawn < 1400 || heroLive) { // past it, the hero stays faded: no style writes every frame
    heroLive = drawn < 1400;
    const hk = Math.min(1, drawn / 700);
    heroA.style.transform = `translateX(${(drawn * 0.9).toFixed(1)}px)`;
    heroB.style.transform = `translateX(${(-drawn * 0.9).toFixed(1)}px)`;
    document.body.style.setProperty("--hero-fade", String(1 - hk));
  }

  // labels
  let fIndex = 0;
  stationZ.forEach((z, i) => {
    const d = camZ - z;
    const vis = introDone && d <= P.statLabelAppearOffset && d > P.statLabelDisappearOffset;
    if (labels[i].set(vis)) audio.whoosh();
  });
  if (camZ >= stationZ[0]) fIndex = 0;
  else if (camZ <= stationZ[stationZ.length - 1]) fIndex = stationZ.length - 1;
  else for (let i = 0; i < stationZ.length - 1; i++) {
    if (camZ <= stationZ[i] && camZ >= stationZ[i + 1]) { fIndex = i + (stationZ[i] - camZ) / P.statSpacing; break; }
  }
  ticks.update(fIndex, introDone && tunnel < 0.02, now);

  const waiting = stopLoading() && STOP_DEFS.some((d) => (!stopState[d.key] || stopState[d.key] === "loading") && !lost.has(STATIONS.findIndex((s) => s[d.key])) && Math.abs(camZ - d.z) < 5);
  if (waiting !== mapWait) { mapWait = waiting; $("mapWait").classList.toggle("on", waiting); }
  const hint = waiting ? "Loading the map" : camZ > 2.5 ? START_HINT : camZ > stationZ[stationZ.length - 5] - 3 ? "Keep going" : "Almost there";
  if (introDone && hint !== hintState) { hintState = hint; leftHint(hint); }
  updateOutro(camZ, now, dt);

  world.render();
  if (debug) debug.end(raw);
  requestAnimationFrame(frame);
}

function resize() { world.resize(); }
addEventListener("resize", resize);
resize();

// ---------------- boot ----------------
// A map stop that failed to load: drop its pin and keep the camera where it is.
function dropPin(key) {
  const at = distFor(smooth), to = distFor(target);
  lost.add(STATIONS.findIndex((s) => s[key]));
  buildPins();
  MAX_SCROLL = scrollFor(-(P.outroButtonZ - 12));
  smooth = scrollFor(at);
  target = Math.min(MAX_SCROLL, scrollFor(to));
}
// ---------------- map stops on demand ----------------
// Only the hero loads up front. A map stop loads when the flight is within 2.6 stations of it and is disposed once it
// is more than 2.8 away, so a visit downloads what it reaches and the GPU never holds more than five stops.
const STOP_DEFS = [
  { key: "lidar", create: createLidar, z: LI_Z }, { key: "research", create: createResearch, z: RS_Z },
  { key: "energy", create: createEnergy, z: EN_Z }, { key: "himachal", create: createHimachal, z: HP_Z },
  ...ATLAS.map((a) => ({ key: a.key, create: a.create, z: stationZ[STATIONS.findIndex((s) => s[a.key])] })),
];
// Loads start well before arrival so a stop is ready (and its textures uploaded) by the time it is on screen.
const LOAD_AHEAD = P.statSpacing * 2.6, DISPOSE_BEYOND = P.statSpacing * 2.8; // world units along the flight
const stopState = {}; // key -> "loading" | { stop, objects }
let loadingKey = null;
function disposeObject(o) {
  o.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    const mats = n.material ? (Array.isArray(n.material) ? n.material : [n.material]) : [];
    for (const m of mats) {
      if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k].value; if (v && v.isTexture) v.dispose(); }
      for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
      m.dispose();
    }
  });
}
async function loadStop(d) {
  loadingKey = d.key; stopState[d.key] = "loading";
  const before = new Set(world.scene.children);
  const added = () => world.scene.children.filter((o) => !before.has(o));
  try {
    const stop = await d.create(world.scene, world.dpr, d.z);
    const objects = added();
    // hidden until its shaders, textures and geometry are on the GPU, so its first frame has nothing left to load
    const shown = objects.map((o) => o.visible);
    objects.forEach((o) => { o.visible = false; });
    await world.warm(objects);
    objects.forEach((o, i) => { o.visible = shown[i]; });
    stopState[d.key] = { stop, objects };
    stops.push({ stop, hud: huds[d.key], key: d.key });
  } catch (err) { console.error(`${d.key} stop unavailable`, err); added().forEach((o) => { world.scene.remove(o); disposeObject(o); }); delete stopState[d.key]; dropPin(d.key); }
  loadingKey = null;
}
function unloadStop(key) {
  const st = stopState[key];
  st.objects.forEach((o) => { world.scene.remove(o); disposeObject(o); });
  const i = stops.findIndex((s) => s.key === key);
  if (i >= 0) { stops[i].hud.update(false, 0, 0, 0); stops.splice(i, 1); }
  delete stopState[key];
}
// Loads go by where the flight is heading (aimZ), so a long jump from the ticks does not load every stop it passes.
function manageStops(camZ, aimZ) {
  if (loadingKey) return;
  const near = (d) => Math.abs(aimZ - d.z) < LOAD_AHEAD;
  const want = STOP_DEFS.filter((d) => !stopState[d.key] && !lost.has(STATIONS.findIndex((s) => s[d.key])) && near(d))
    .sort((a, b) => Math.abs(aimZ - a.z) - Math.abs(aimZ - b.z));
  if (want.length) { loadStop(want[0]); return; }
  for (const d of STOP_DEFS) {
    const st = stopState[d.key];
    if (st && st !== "loading" && Math.abs(camZ - d.z) > DISPOSE_BEYOND && Math.abs(aimZ - d.z) > DISPOSE_BEYOND) unloadStop(d.key);
  }
}
const stopLoading = () => Boolean(loadingKey);

const pct = $("loaderPct"), bar = $("loaderBar");
async function boot() {
  const t0 = performance.now();
  let ready = false;
  (async () => {
    try { await document.fonts.load(`500 220px ${FONT}`); await document.fonts.load(`400 18px ${FONT}`); } catch { /* fallback font */ }
    stations = createStations(world.scene, defs, FONT, world.dpr);
    await world.warm();
    ready = true; // map stops load later, as the flight reaches them (manageStops)
  })();
  // no progress for 8 s: the plain version is more useful than a waiting loader
  const watchdog = setTimeout(() => { if (!ready) noFlight("the flight did not start within 8 s"); }, 8000);
  requestAnimationFrame(frame);
  await new Promise((done) => {
    const tick = (now) => {
      const raw = Math.min(1, (now - t0) / 2200);
      const stut = raw < 0.55 ? raw : 0.55 + (raw - 0.55) * (0.35 + 0.65 * Math.abs(Math.sin(raw * 8)));
      const v = Math.round((ready ? Math.min(1, stut) : Math.min(0.92, stut)) * 100);
      pct.textContent = `${raw >= 1 && ready ? 100 : v}%`;
      bar.style.transform = `scaleX(${(raw >= 1 && ready ? 100 : v) / 100})`;
      if (raw >= 1 && ready) done(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  clearTimeout(watchdog);
  $("loader").classList.add("done");
  document.documentElement.classList.add("flight-ok");
  document.documentElement.classList.remove("no-flight"); // a slow start tripped a timer, but the flight is here now
  introStart = performance.now();
  booted = true;
  machine.go("hero");
  heroChars.forEach(show);
  leftHint(START_HINT); hintState = START_HINT;
  audioLabel("Audio off");
  document.querySelectorAll("[data-reveal]").forEach((el) => show(splitInto(el, el.dataset.reveal)));
  setTimeout(() => { introDone = true; document.body.classList.add("intro-done"); flyToHash(); }, INTRO_MS * 0.6);
}
// links to the work pages leave with the loader's accent bar; the loader itself covers the arrival
initTransitions({ arrive: false });
boot();
