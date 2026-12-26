import { test } from "node:test";
import assert from "node:assert/strict";
import { createQuality } from "../src/engine/quality.js";
import { createStateMachine } from "../src/engine/stateMachine.js";
import { shape } from "../src/engine/input.js";

test("quality steps down after 1 s over budget, up after 5 s under", () => {
  const changes = [];
  const q = createQuality({ budgetMs: 16.7, onChange: (t) => changes.push(t) });
  for (let i = 0; i < 30; i++) q.sample(30); // 0.9 s over budget
  assert.equal(q.tier, "high");
  for (let i = 0; i < 6; i++) q.sample(30); // past 1 s
  assert.equal(q.tier, "medium");
  for (let i = 0; i < 20; i++) q.sample(30); // another 0.6 s: still medium (the count restarts per tier)
  assert.equal(q.tier, "medium");
  for (let i = 0; i < 40; i++) q.sample(14); // back within budget: no further change
  assert.equal(q.tier, "medium");
  for (let t = 0; t < 4.5; t += 0.008) q.sample(8);
  assert.equal(q.tier, "medium");
  for (let t = 0; t < 1; t += 0.008) q.sample(8);
  assert.equal(q.tier, "high");
  assert.deepEqual(changes, ["medium", "high"]);
});

test("quality ignores stalls", () => {
  const q = createQuality({ budgetMs: 16.7 });
  for (let i = 0; i < 20; i++) q.sample(2000);
  assert.equal(q.tier, "high");
});

test("state machine only follows its edges", () => {
  const m = createStateMachine();
  const seen = [];
  m.on((to, from) => seen.push(`${from}>${to}`));
  assert.equal(m.go("inspect"), false);
  assert.ok(m.go("hero")); assert.ok(m.go("cruise")); assert.ok(m.go("approach")); assert.ok(m.go("inspect"));
  assert.equal(m.go("cruise"), false);
  assert.ok(m.go("depart"));
  assert.deepEqual(seen, ["boot>hero", "hero>cruise", "cruise>approach", "approach>inspect", "inspect>depart"]);
});

test("input dead zone and curve", () => {
  assert.equal(shape(0.1), 0);
  assert.equal(shape(1), 1);
  assert.equal(shape(-1), -1);
  assert.ok(shape(0.5) > 0 && shape(0.5) < 0.5);
});
