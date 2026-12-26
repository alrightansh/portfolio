// XPBD (extended position-based dynamics) for ropes and cloth: particles with inverse mass, distance constraints
// with compliance (m/N; 0 = rigid). Substepped: each step integrates, solves constraints once, then derives velocity.
// Units: metres, seconds, kilograms.
export function createXpbd({ gravity = [0, -9.81, 0], substeps = 8, damping = 0 } = {}) {
  const x = [], prev = [], v = [], w = [], cons = [];
  const api = {
    x, v, w, cons,
    // returns the particle index; mass 0 pins it in place
    add(px, py, pz, mass = 1) { x.push([px, py, pz]); prev.push([px, py, pz]); v.push([0, 0, 0]); w.push(mass > 0 ? 1 / mass : 0); return x.length - 1; },
    // distance constraint between a and b at rest length L (default: their current distance)
    link(a, b, compliance = 0, L) {
      cons.push({ a, b, L: L ?? Math.hypot(x[a][0] - x[b][0], x[a][1] - x[b][1], x[a][2] - x[b][2]), alpha: compliance });
    },
    pin(i, px, py, pz) { w[i] = 0; x[i] = [px, py, pz]; prev[i] = [px, py, pz]; v[i] = [0, 0, 0]; },
    // external acceleration per particle for this step (wind), optional
    step(dt, accel) {
      const h = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        for (let i = 0; i < x.length; i++) {
          prev[i][0] = x[i][0]; prev[i][1] = x[i][1]; prev[i][2] = x[i][2];
          if (!w[i]) continue;
          const a = accel ? accel(i) : null;
          for (let k = 0; k < 3; k++) { v[i][k] += h * (gravity[k] + (a ? a[k] : 0)); x[i][k] += h * v[i][k]; }
        }
        const a2 = 1 / (h * h);
        for (const c of cons) {
          const p = x[c.a], q = x[c.b], wsum = w[c.a] + w[c.b];
          if (!wsum) continue;
          const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], d = Math.hypot(dx, dy, dz) || 1e-9;
          const lambda = -(d - c.L) / (wsum + c.alpha * a2);
          const nx = dx / d, ny = dy / d, nz = dz / d;
          p[0] += w[c.a] * lambda * nx; p[1] += w[c.a] * lambda * ny; p[2] += w[c.a] * lambda * nz;
          q[0] -= w[c.b] * lambda * nx; q[1] -= w[c.b] * lambda * ny; q[2] -= w[c.b] * lambda * nz;
        }
        const keep = 1 - damping * h;
        for (let i = 0; i < x.length; i++) {
          if (!w[i]) continue;
          for (let k = 0; k < 3; k++) v[i][k] = ((x[i][k] - prev[i][k]) / h) * keep;
        }
      }
    },
  };
  return api;
}

// A rope of n segments from a to b, total length L (>= span gives sag). Endpoints pinned.
export function rope(sim, a, b, L, n, massPerMetre = 1, compliance = 0) {
  const ids = [];
  const seg = L / n;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const id = sim.add(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, (i === 0 || i === n) ? 0 : massPerMetre * seg);
    if (i) sim.link(ids[i - 1], id, compliance, seg);
    ids.push(id);
  }
  return ids;
}

// Catenary sag at mid span for a cable of length L hung between level supports `span` apart: solve
// L = 2a sinh(span / 2a) for a, then sag = a (cosh(span / 2a) - 1).
export function catenarySag(span, L) {
  if (L <= span) return 0;
  let lo = 1e-6, hi = 1e9;
  for (let i = 0; i < 200; i++) { const a = Math.sqrt(lo * hi); if (2 * a * Math.sinh(span / (2 * a)) > L) lo = a; else hi = a; }
  const a = Math.sqrt(lo * hi);
  return a * (Math.cosh(span / (2 * a)) - 1);
}
