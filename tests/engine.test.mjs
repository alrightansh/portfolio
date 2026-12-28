import { test } from "node:test";
import assert from "node:assert/strict";
import { createQuality, isSoftwareRenderer } from "../src/engine/quality.js";
import { fetchOk } from "../src/engine/fetchOk.js";
import { createStateMachine } from "../src/engine/stateMachine.js";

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

test("software renderers are recognised, graphics cards are not", () => {
  for (const name of ["ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
    "llvmpipe (LLVM 15.0.7, 256 bits)", "Apple Software Renderer"]) assert.ok(isSoftwareRenderer(name), name);
  for (const name of ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0)", "Apple GPU", "Mali-G78", "WebKit WebGL", ""])
    assert.ok(!isSoftwareRenderer(name), name);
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

test("fetchOk tries again after dropouts and busy servers, not after a missing file", async () => {
  const run = async (answers) => {
    let calls = 0;
    const get = async () => { const a = answers[Math.min(calls++, answers.length - 1)]; if (a === 0) throw new TypeError("Failed to fetch"); return { ok: a === 200, status: a }; };
    try { return { status: (await fetchOk("/x", { get, wait: async () => {} })).status, calls }; } catch (err) { return { error: err.message, calls }; }
  };
  assert.deepEqual(await run([0, 503, 200]), { status: 200, calls: 3 });
  assert.deepEqual(await run([404]), { error: "/x: HTTP 404", calls: 1 });
  assert.deepEqual(await run([0]), { error: "Failed to fetch", calls: 5 });
});
