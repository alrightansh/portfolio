// The flight's states. Camera, UI and audio react to changes here (on), never to raw input.
//   boot -> hero -> cruise <-> freeFlight -> approach -> inspect -> depart -> cruise
const EDGES = {
  boot: ["hero"],
  hero: ["cruise"],
  cruise: ["hero", "freeFlight", "approach"],
  freeFlight: ["cruise", "approach"],
  approach: ["inspect", "cruise", "depart"],
  inspect: ["depart"],
  depart: ["cruise", "approach", "hero"],
};
export const STATES = Object.keys(EDGES);

export function createStateMachine(initial = "boot") {
  let state = initial, since = 0;
  const subs = new Set();
  return {
    get state() { return state; },
    get since() { return since; }, // seconds in the current state (advanced by update)
    can: (to) => EDGES[state].includes(to),
    // Moves if the edge exists; returns whether it moved. Listeners get (to, from).
    go(to) {
      if (to === state) return false;
      if (!EDGES[state].includes(to)) return false;
      const from = state; state = to; since = 0;
      subs.forEach((f) => f(to, from));
      return true;
    },
    on(f) { subs.add(f); return () => subs.delete(f); },
    update(dt) { since += dt; },
  };
}
