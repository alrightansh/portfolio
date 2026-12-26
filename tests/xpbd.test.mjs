import { test } from "node:test";
import assert from "node:assert/strict";
import { createXpbd, rope, catenarySag } from "../src/engine/xpbd.js";

function hang(span, L, n = 40) {
  const sim = createXpbd({ substeps: 20, damping: 2 });
  const ids = rope(sim, [0, 0, 0], [span, 0, 0], L, n, 1.5, 0);
  for (let i = 0; i < 1200; i++) sim.step(1 / 60); // 20 s to settle
  return { sim, ids };
}

test("rope keeps its length", () => {
  const { sim, ids } = hang(50, 52);
  let len = 0;
  for (let i = 1; i < ids.length; i++) { const a = sim.x[ids[i - 1]], b = sim.x[ids[i]]; len += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  assert.ok(Math.abs(len - 52) / 52 < 0.005, `length ${len}`);
});

test("rope sags like a catenary", () => {
  const span = 50, L = 52;
  const { sim, ids } = hang(span, L);
  const sag = -Math.min(...ids.map((i) => sim.x[i][1]));
  const expect = catenarySag(span, L);
  assert.ok(Math.abs(sag - expect) / expect < 0.03, `sag ${sag.toFixed(3)} m, catenary ${expect.toFixed(3)} m`);
});

test("catenary sag formula: known case", () => {
  // span 100 m, length 102 m: sag about 8.7 m (parabolic approximation sqrt(3 * span * (L - span) / 8) = 8.66 m)
  const s = catenarySag(100, 102);
  assert.ok(s > 8.5 && s < 8.9, String(s));
});
