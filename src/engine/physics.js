// Rigid bodies and collision with Rapier (WASM), loaded only when first needed (about 2 MB unpacked).
// Heightfield colliders come from the same elevation grid the terrain is drawn from, so what you see is what you hit.
let rapier = null;
export async function loadPhysics() {
  if (!rapier) {
    const mod = await import("@dimforge/rapier3d-compat");
    rapier = mod.default || mod;
    await rapier.init();
  }
  return rapier;
}

// gravity in m/s^2. Returns { R, world, step(dt), heightfield(...), dispose() }.
export async function createPhysics({ gravity = { x: 0, y: -9.81, z: 0 } } = {}) {
  const R = await loadPhysics();
  const world = new R.World(gravity);
  return {
    R, world,
    step(dt) { world.timestep = dt; world.step(); },
    // heights: Float32Array of (rows+1) x (cols+1) samples, row-major, in metres; scale: {x, y, z} world size.
    heightfield(rows, cols, heights, scale, at = { x: 0, y: 0, z: 0 }) {
      const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(at.x, at.y, at.z));
      return world.createCollider(R.ColliderDesc.heightfield(rows, cols, heights, scale), body);
    },
    dispose() { world.free(); },
  };
}
