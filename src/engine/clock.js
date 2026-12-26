// Fixed-step clock: physics advances in exact steps of `step` seconds whatever the frame rate, at most `maxSub` steps
// per frame (a long stall drops the excess instead of spiralling). render() gets alpha, how far the frame sits
// between the last two physics states, for interpolation.
export function createClock({ step = 1 / 60, maxSub = 4 } = {}) {
  let acc = 0, steps = 0;
  return {
    step,
    get steps() { return steps; }, // total physics steps taken
    // dt: real seconds since the last frame. Calls fixed(step) 0..maxSub times; returns alpha in [0, 1).
    tick(dt, fixed) {
      acc += Math.max(0, dt);
      let n = 0;
      while (acc >= step && n < maxSub) { fixed(step); acc -= step; n++; steps++; }
      if (n === maxSub && acc >= step) acc %= step; // too far behind: drop whole steps, keep the phase
      return acc / step;
    },
    reset() { acc = 0; },
  };
}

// Frame-rate independent exponential approach: the fraction to move towards a target this frame, for a rate that
// was tuned as `perFrame60` per frame at 60 fps.
export const follow = (perFrame60, dt) => 1 - Math.pow(1 - perFrame60, dt * 60);
