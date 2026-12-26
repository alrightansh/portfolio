import { test } from "node:test";
import assert from "node:assert/strict";
import { createPhysics } from "../src/engine/physics.js";

test("a ball dropped on a heightfield comes to rest on it", async () => {
  const ph = await createPhysics();
  const { R, world } = ph;
  const n = 8, H = 2; // a flat 2 m high field, 9 x 9 samples over 20 m
  ph.heightfield(n, n, new Float32Array((n + 1) * (n + 1)).fill(1), { x: 20, y: H, z: 20 });
  const ball = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 10, 0));
  world.createCollider(R.ColliderDesc.ball(0.5).setRestitution(0.2), ball);
  for (let i = 0; i < 600; i++) ph.step(1 / 60);
  const y = ball.translation().y;
  assert.ok(Math.abs(y - (H + 0.5)) < 0.05, `rest height ${y}`);
  ph.dispose();
});
