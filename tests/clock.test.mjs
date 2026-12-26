import { test } from "node:test";
import assert from "node:assert/strict";
import { createClock } from "../src/engine/clock.js";

// A damped spring stepped by the clock: the state after 3 s must not depend on the frame rate.
function run(fps, seconds = 3) {
  const clock = createClock({ step: 1 / 60, maxSub: 4 });
  let x = 1, v = 0;
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) clock.tick(1 / fps, (h) => { v += (-40 * x - 4 * v) * h; x += v * h; });
  return { x, v, steps: clock.steps };
}

test("fixed step is deterministic at 30, 60 and 144 fps", () => {
  const a = run(30), b = run(60), c = run(144);
  assert.equal(a.steps, 180); assert.equal(b.steps, 180);
  assert.equal(a.x, b.x); assert.equal(a.v, b.v);
  // 144 fps lands mid-step after 3 s; one step either way at most
  assert.ok(Math.abs(c.steps - 180) <= 1);
});

test("a long stall runs at most maxSub steps", () => {
  const clock = createClock({ step: 1 / 60, maxSub: 4 });
  let n = 0;
  const alpha = clock.tick(1, () => n++);
  assert.equal(n, 4);
  assert.ok(alpha >= 0 && alpha < 1);
});
