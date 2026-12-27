// The drone in the flight: where it should be in each flight state, free flight, and the camera's follow rig.
// Physics runs in metres (engine/craft.js); the scene is in world units, 1 unit = 10 m.
import * as THREE from "three";
import { createCraft } from "../engine/craft.js";
import { createInput } from "../engine/input.js";
import { createDrone } from "./drone.js";

const M = 10;               // metres per world unit
const GROUND_W = 0.16;      // world units: the contour field's relief stays below this
const FLY = { x: 0, y: 0.4, ahead: 2.3 };      // cruise: just ahead of and below the camera, under the glyphs
const LANDED = { x: 0.62, ahead: 2.4 };        // hero: resting on the terrain, off to the right of the name
const PARK = { y: 1.9, behind: 0.8 };          // map stop: up and behind the camera, out of the composed shot
const IDLE_HANDBACK = 6;    // s without input in free flight hands control back to scroll
const FOLLOW = { cruise: 0.55, approach: 0.25, depart: 0.4, freeFlight: 1, hero: 0, inspect: 0, boot: 0 };

export function createPilot({ scene, machine, reduced, camBaseZ, zRange }) {
  const craft = createCraft(), input = createInput(window), drone = createDrone(scene);
  const st = craft.state;
  const prev = new THREE.Vector3(), cur = new THREE.Vector3(), drawn = new THREE.Vector3();
  let tgPrev = null, tgVel = [0, 0, 0], placed = false, trauma = 0, t = 0;
  const spring = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  const follow = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, roll: 0, fov: 0, shakeX: 0, shakeY: 0 };
  const groundM = () => GROUND_W * M;

  // the target, in metres, for the current state and the scripted camera depth camZ (world)
  function target(state, camZ) {
    if (state === "hero" || state === "boot") return [LANDED.x * M, groundM() + craft.config.radius, (camZ - LANDED.ahead) * M];
    if (state === "inspect") return [0, PARK.y * M, (camZ + PARK.behind) * M];
    return [FLY.x * M, FLY.y * M, (camZ - FLY.ahead) * M];
  }

  const el = { btn: document.getElementById("flyBtn"), help: document.getElementById("flyHelp") };
  const COARSE = matchMedia("(pointer: coarse)").matches;
  function setUi(free) {
    if (!el.btn) return;
    el.btn.textContent = free ? "Hand back" : "Take control";
    el.btn.setAttribute("aria-pressed", String(free));
    el.help.textContent = free ? (COARSE ? "Drag anywhere to steer." : "W A S D or arrows to fly, Space to climb, C to descend, Esc to hand back") : "";
  }
  function takeControl() { if (machine.go("freeFlight")) { input.enable(true); setUi(true); } }
  function handBack(to = "cruise") { if (machine.state === "freeFlight") { input.enable(false); machine.go(to); setUi(false); } }
  if (el.btn) el.btn.addEventListener("click", () => (machine.state === "freeFlight" ? handBack() : takeControl()));
  machine.on((to, from) => { if (from === "freeFlight" && to !== "freeFlight") { input.enable(false); setUi(false); } });
  setUi(false);

  return {
    get free() { return machine.state === "freeFlight"; },
    handBack,
    // camera depth (world) the scroll position should follow in free flight
    get freeCamZ() { return st.p[2] / M + FLY.ahead; },
    // one fixed step; camZ: the scripted camera depth (world) for this step
    step(h, camZ) {
      const state = machine.state;
      if (state === "freeFlight") {
        const inp = input.poll();
        if (inp.exit || input.idleSeconds > IDLE_HANDBACK) handBack();
        input.endFrame();
      }
      const free = machine.state === "freeFlight";
      const tp = target(machine.state, camZ);
      if (!placed) { craft.place(tp); placed = true; tgPrev = tp; }
      const v = tp.map((x, i) => (x - tgPrev[i]) / h);
      const a = v.map((x, i) => Math.max(-30, Math.min(30, (x - tgVel[i]) / h * 0.15))); // smoothed feed-forward
      tgPrev = tp; tgVel = v;
      prev.set(st.p[0], st.p[1], st.p[2]);
      craft.step(h, {
        mode: free ? "free" : "chase",
        target: { p: tp, v, a },
        input: input.state,
        ground: groundM,
        bounds: free ? { min: [-12, groundM() + 0.5, zRange[0] * M], max: [12, 16, zRange[1] * M] } : null, // within the terrain
      });
      cur.set(st.p[0], st.p[1], st.p[2]);
      const hit = craft.takeImpact();
      if (free && hit > 1.5 && !reduced) trauma = Math.min(1, trauma + hit / 12);

      // follow rig: a critically damped spring towards the drone's offset from its scripted spot
      const g = reduced ? 0 : FOLLOW[machine.state] ?? 0;
      const want = free
        ? { x: st.p[0] / M - FLY.x, y: st.p[1] / M - FLY.y, z: 0 }
        : { x: (st.p[0] - tp[0]) / M * g, y: (st.p[1] - tp[1]) / M * g * 0.6, z: (st.p[2] - tp[2]) / M * g * 0.5 };
      const w = 4, k = w * w, d = 2 * w;
      for (const ax of ["x", "y", "z"]) {
        const vk = "v" + ax;
        spring[vk] += (k * (want[ax] - spring[ax]) - d * spring[vk]) * h;
        spring[ax] += spring[vk] * h;
      }
      trauma = Math.max(0, trauma - 1.1 * h);
      t += h;
    },
    // per frame: interpolate, draw the drone, return the camera follow for world.update
    frame(dt, alpha, visible) {
      drawn.lerpVectors(prev, cur, alpha).divideScalar(M);
      drone.update(dt, drawn, st, st.thrust, GROUND_W, visible);
      const g = reduced ? 0 : FOLLOW[machine.state] ?? 0;
      const speed = Math.hypot(...st.v);
      follow.x = spring.x; follow.y = spring.y; follow.z = spring.z;
      follow.lx = (st.v[0] / M) * 0.08 * g; follow.ly = 0; follow.lz = (st.v[2] / M) * 0.04 * g;
      follow.roll = -st.roll * 0.12 * g;
      follow.fov = Math.min(8, speed * 0.3) * g;
      const sh = trauma * trauma * 0.03;
      follow.shakeX = sh * Math.sin(t * 37.1) * Math.cos(t * 13.7);
      follow.shakeY = sh * Math.sin(t * 29.3 + 1.7);
      return follow;
    },
  };
}
