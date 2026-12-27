import { test } from "node:test";
import assert from "node:assert/strict";
import { createCraft } from "../src/engine/craft.js";
import { createClock } from "../src/engine/clock.js";

const flat = () => 0;

test("chase: reaches a target, overshoots a little, settles", () => {
  const cr = createCraft(); cr.place([0, 5, 0]);
  const tg = { p: [0, 5, -10], v: [0, 0, 0] };
  let minZ = 0;
  for (let i = 0; i < 60 * 8; i++) { cr.step(1 / 60, { mode: "chase", target: tg, ground: flat }); minZ = Math.min(minZ, cr.state.p[2]); }
  const s = cr.state;
  assert.ok(Math.abs(s.p[2] + 10) < 0.3, `z ${s.p[2]}`);
  assert.ok(Math.abs(s.p[1] - 5) < 0.3, `y ${s.p[1]}`);
  assert.ok(minZ < -10.2 && minZ > -12, `overshoot to ${minZ}`); // slight, not wild
  assert.ok(Math.hypot(...s.v) < 0.3);
});

test("chase banks into a sideways move", () => {
  const cr = createCraft(); cr.place([0, 5, 0]);
  let maxRoll = 0;
  for (let i = 0; i < 60; i++) { cr.step(1 / 60, { mode: "chase", target: { p: [20, 5, 0] }, ground: flat }); maxRoll = Math.max(maxRoll, cr.state.roll); }
  assert.ok(maxRoll > 0.3, `roll ${maxRoll}`);
});

test("free flight: stick forward flies forward, centred stick brakes to a hover", () => {
  const cr = createCraft(); cr.place([0, 10, 0]);
  const env = (pitch) => ({ mode: "free", input: { pitch, roll: 0, throttle: 0 }, ground: flat });
  for (let i = 0; i < 120; i++) cr.step(1 / 60, env(-1)); // "up" on the stick is forward
  assert.ok(cr.state.v[2] < -5, `vz ${cr.state.v[2]}`);
  for (let i = 0; i < 60 * 6; i++) cr.step(1 / 60, env(0));
  assert.ok(Math.hypot(...cr.state.v) < 0.5, `speed ${Math.hypot(...cr.state.v)}`);
  assert.ok(Math.abs(cr.state.pitch) < 0.05 && Math.abs(cr.state.roll) < 0.05);
  assert.ok(Math.abs(cr.state.p[1] - 10) < 1.5, `height ${cr.state.p[1]}`);
});

test("terrain: a dive bounces softly and never goes under", () => {
  const cr = createCraft(); cr.place([0, 6, 0], [0, -15, 0]);
  let lowest = 99;
  for (let i = 0; i < 240; i++) { cr.step(1 / 60, { mode: "free", input: { pitch: 0, roll: 0, throttle: -1 }, ground: flat }); lowest = Math.min(lowest, cr.state.p[1]); }
  assert.ok(lowest >= cr.config.radius - 1e-9, `lowest ${lowest}`);
  assert.ok(cr.takeImpact() > 1);
});

test("same flight at 30, 60 and 144 fps through the fixed-step clock", () => {
  const fly = (fps) => {
    const cr = createCraft(); cr.place([0, 5, 0]);
    const clock = createClock();
    for (let f = 0; f < 4 * fps; f++) clock.tick(1 / fps, (h) => cr.step(h, { mode: "chase", target: { p: [10, 8, -30] }, ground: flat }));
    return { p: cr.state.p, steps: clock.steps };
  };
  const a = fly(30), b = fly(60), c = fly(144);
  assert.deepEqual(a.p, b.p);
  // 144 fps can end one step apart at the 4 s mark: compare to the 60 fps run within one step's travel
  assert.ok(Math.abs(c.steps - b.steps) <= 1 && Math.hypot(c.p[0] - b.p[0], c.p[1] - b.p[1], c.p[2] - b.p[2]) < 0.2);
});

test("chase: a far jump does not lunge past the target", () => {
  const cr = createCraft(); cr.place([0, 5, 0]);
  let minZ = 0;
  for (let i = 0; i < 60 * 12; i++) { cr.step(1 / 60, { mode: "chase", target: { p: [0, 5, -60] }, ground: flat }); minZ = Math.min(minZ, cr.state.p[2]); }
  assert.ok(minZ > -63 && Math.abs(cr.state.p[2] + 60) < 0.3, `overshoot to ${minZ}, end ${cr.state.p[2]}`);
});
