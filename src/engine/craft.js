// The survey drone's flight model, in metres, seconds, kilograms and radians. No scene knowledge.
// Forces only: rotor thrust along the body's up axis, gravity, quadratic drag 1/2 rho v^2 CdA against the air
// (wind included), ground effect near the terrain, light turbulence low over it, soft bounds. Attitude follows a
// PD controller towards a desired pitch and roll (auto-levelling), so a first-time pilot cannot lose control.
// Axes: y up, forward is -z at yaw 0. Pitch > 0 noses down (accelerates forward), roll > 0 dips right (moves +x).
const G = 9.81, RHO = 1.225;

export const CRAFT = {
  mass: 1.4,          // kg
  cdA: 0.045,         // m^2, drag coefficient times frontal area
  maxThrust: 4.2,     // times weight
  maxTilt: 0.95,      // rad, chase mode
  freeTilt: 0.5,      // rad, free flight at full stick
  attOmega: 11,       // rad/s, attitude response (critically damped)
  chaseOmega: 2.6,    // rad/s, position response in chase mode
  chaseZeta: 0.8,     // < 1: overshoots slightly, then settles
  chaseReach: 9,      // m, position error beyond this is treated as this (caps the approach speed)
  climbRate: 6,       // m/s at full throttle in free flight
  brake: 0.09,        // rad of tilt per m/s, free flight with the stick centred: the craft brakes to a hover
  rotorR: 0.35,       // m, for ground effect
  radius: 0.45,       // m, collision sphere
  bounce: 0.3,        // restitution on terrain
  yawRate: 1.3,       // rad/s per unit roll stick in free flight (coordinated turns)
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// smooth value noise for turbulence: deterministic in time
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const noise1 = (t) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u - 0.5; };

export function createCraft(opts = {}) {
  const c = { ...CRAFT, ...opts };
  const s = {
    p: [0, 0, 0], v: [0, 0, 0],
    pitch: 0, roll: 0, yaw: 0, wp: 0, wr: 0, wy: 0, // angles and their rates
    thrust: 0,      // 0..1 of max, for rotor speed and sound
    t: 0, grounded: false,
  };
  let impact = 0; // strongest impact speed since the last read (m/s)

  // Thrust direction for a pitch and roll in the yaw frame, rotated to world.
  function up(pitch, roll, yaw) {
    const lx = Math.sin(roll) * Math.cos(pitch), lz = -Math.sin(pitch) * Math.cos(roll), ly = Math.cos(pitch) * Math.cos(roll);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    return [lx * cy + lz * sy, ly, -lx * sy + lz * cy];
  }
  // world vector to the yaw frame (x right, z back)
  function toLocal(v, yaw) { const cy = Math.cos(yaw), sy = Math.sin(yaw); return [v[0] * cy - v[2] * sy, v[1], v[0] * sy + v[2] * cy]; }

  function attitude(h, pd, rd, yd) {
    const k = c.attOmega * c.attOmega, d = 2 * c.attOmega;
    s.wp += (k * (pd - s.pitch) - d * s.wp) * h; s.pitch += s.wp * h;
    s.wr += (k * (rd - s.roll) - d * s.wr) * h; s.roll += s.wr * h;
    let dy = yd - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.wy += (k * 0.25 * dy - d * 0.5 * s.wy) * h; s.yaw += s.wy * h;
  }

  return {
    state: s, config: c,
    place(p, v = [0, 0, 0]) { s.p = [...p]; s.v = [...v]; s.pitch = s.roll = s.wp = s.wr = s.wy = 0; },
    takeImpact() { const i = impact; impact = 0; return i; },
    // One fixed step. env: { mode: "chase" | "free" | "parked", target: { p, v, a } (chase), input: { pitch, roll, throttle }
    // (free), wind: [x, y, z] m/s, ground(x, z) -> terrain height in m, bounds: { min: [x, y, z], max: [x, y, z] } }
    step(h, env) {
      s.t += h;
      const m = c.mass, wind = env.wind || [0, 0, 0];
      const gy = env.ground ? env.ground(s.p[0], s.p[2]) : -1e9;
      const alt = s.p[1] - gy;
      const air = [s.v[0] - wind[0], s.v[1] - wind[1], s.v[2] - wind[2]];
      const sp = Math.hypot(...air);
      const drag = air.map((a) => (-0.5 * RHO * c.cdA * sp * a) / m);
      let pd = 0, rd = 0, yd = s.yaw, T = 0; // desired pitch, roll, yaw; thrust in N

      if (env.mode === "free") {
        const inp = env.input || { pitch: 0, roll: 0, throttle: 0 };
        const vl = toLocal(s.v, s.yaw);
        // stick sets the tilt; centred, the craft tilts against its own drift and brakes to a hover
        pd = Math.abs(inp.pitch) > 0 ? -inp.pitch * c.freeTilt : clamp(vl[2] * c.brake, -c.freeTilt, c.freeTilt);
        rd = Math.abs(inp.roll) > 0 ? inp.roll * c.freeTilt : clamp(-vl[0] * c.brake, -c.freeTilt, c.freeTilt);
        yd = s.yaw - inp.roll * c.yawRate * h * 8;
        const vyT = inp.throttle * c.climbRate;
        const tilt = Math.cos(s.pitch) * Math.cos(s.roll);
        T = (m * (G + 3 * (vyT - s.v[1]))) / Math.max(0.3, tilt);
      } else {
        // chase: a damped spring towards the target with its acceleration fed forward
        const tg = env.target;
        const k = c.chaseOmega * c.chaseOmega, d = 2 * c.chaseZeta * c.chaseOmega;
        // the position error is capped, so a far target means a steady approach speed, not a flat-out lunge
        const e = [0, 1, 2].map((i) => tg.p[i] - s.p[i]), en = Math.hypot(...e), cap = en > c.chaseReach ? c.chaseReach / en : 1;
        const ad = [0, 1, 2].map((i) => (tg.a ? tg.a[i] : 0) + k * e[i] * cap + d * ((tg.v ? tg.v[i] : 0) - s.v[i]) - drag[i]);
        const F = [m * ad[0], m * (ad[1] + G), m * ad[2]];
        if (F[1] < 0.2 * m * G) F[1] = 0.2 * m * G; // never ask for negative lift
        const fl = toLocal(F, s.yaw);
        const fh = Math.hypot(fl[0], fl[2]);
        const tilt = Math.min(Math.atan2(fh, fl[1]), c.maxTilt), dir = Math.atan2(fl[0], -fl[2]);
        pd = tilt * Math.cos(dir); rd = tilt * Math.sin(dir);
        // altitude first: at the tilt limit, thrust only as much as holds the wanted vertical force
        T = Math.atan2(fh, fl[1]) > c.maxTilt ? F[1] / Math.cos(c.maxTilt) : Math.hypot(...F);
        // nose into the direction of travel, gently, within 0.6 rad of straight ahead
        if (Math.hypot(s.v[0], s.v[2]) > 3) yd = clamp(Math.atan2(-s.v[0], -s.v[2]), -0.6, 0.6);
        else yd = 0;
      }
      attitude(h, clamp(pd, -c.maxTilt, c.maxTilt), clamp(rd, -c.maxTilt, c.maxTilt), yd);

      // ground effect: more thrust per watt within a rotor diameter or so of the ground
      const ge = alt > c.rotorR ? 1 / (1 - Math.min(0.24, (c.rotorR / (4 * alt)) ** 2)) : 1.3;
      T = clamp(T, 0, c.maxThrust * m * G);
      s.thrust = T / (c.maxThrust * m * G);
      const u = up(s.pitch, s.roll, s.yaw);
      // turbulence: a few metres over the terrain the air is rougher
      const rough = Math.max(0, 1 - alt / 4) * 1.6;
      const turb = [noise1(s.t * 1.7) * rough, noise1(s.t * 1.3 + 31) * rough * 0.6, noise1(s.t * 1.9 + 57) * rough];
      const acc = [0, 1, 2].map((i) => (u[i] * T * ge) / m + drag[i] + turb[i] - (i === 1 ? G : 0));
      // soft bounds: a spring past each face
      if (env.bounds) for (let i = 0; i < 3; i++) {
        const lo = env.bounds.min[i], hi = env.bounds.max[i];
        if (s.p[i] < lo) acc[i] += (lo - s.p[i]) * 8 - s.v[i] * 2;
        if (s.p[i] > hi) acc[i] += (hi - s.p[i]) * 8 - s.v[i] * 2;
      }
      for (let i = 0; i < 3; i++) { s.v[i] += acc[i] * h; s.p[i] += s.v[i] * h; }

      // terrain: a soft bounce, never a crash
      s.grounded = false;
      if (s.p[1] - c.radius < gy) {
        s.p[1] = gy + c.radius;
        if (s.v[1] < 0) { impact = Math.max(impact, -s.v[1]); s.v[1] = -s.v[1] * c.bounce; s.v[0] *= 0.75; s.v[2] *= 0.75; }
        s.grounded = true;
      }
      if (!s.p.every(Number.isFinite) || !s.v.every(Number.isFinite)) { s.p = [...(env.target ? env.target.p : [0, 2, 0])]; s.v = [0, 0, 0]; }
    },
  };
}
