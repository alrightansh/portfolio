// Actions, not keys. Mouse, touch, keyboard and gamepad all write the same actions:
//   pitch, roll, throttle in -1..1 (after dead zone and response curve); interact, exit as one-frame presses.
// Nothing here knows about the scene. Call poll() once per frame, read state, then call endFrame().
const KEYS = {
  pitch: { up: ["KeyS", "ArrowDown"], down: ["KeyW", "ArrowUp"] },
  roll: { up: ["KeyD", "ArrowRight"], down: ["KeyA", "ArrowLeft"] },
  throttle: { up: ["Space", "ShiftLeft"], down: ["ControlLeft", "KeyC"] },
};
export function shape(v, dead = 0.12, expo = 1.6) {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  return Math.sign(v) * Math.pow(Math.min(1, (a - dead) / (1 - dead)), expo);
}

export function createInput(target = window, { dead = 0.12, expo = 1.6 } = {}) {
  const down = new Set();
  const state = { pitch: 0, roll: 0, throttle: 0, interact: false, exit: false, active: false, source: "none" };
  const stick = { id: null, x0: 0, y0: 0, x: 0, y: 0 }; // touch: a virtual stick wherever the finger lands
  let enabled = false, pressInteract = false, pressExit = false, lastUse = 0;
  const used = (src) => { state.source = src; lastUse = performance.now(); };

  const onKey = (e) => {
    if (!enabled) return;
    if (e.type === "keydown") {
      if (e.code === "Escape") pressExit = true;
      if (e.code === "Enter" || e.code === "KeyE") pressInteract = true;
      down.add(e.code);
    } else down.delete(e.code);
    if (Object.values(KEYS).some((k) => k.up.includes(e.code) || k.down.includes(e.code))) { e.preventDefault(); used("keyboard"); }
  };
  const onPointer = (e) => {
    if (!enabled || e.pointerType !== "touch") return;
    if (e.type === "pointerdown" && stick.id === null) { stick.id = e.pointerId; stick.x0 = stick.x = e.clientX; stick.y0 = stick.y = e.clientY; used("touch"); }
    else if (e.pointerId === stick.id && e.type === "pointermove") { stick.x = e.clientX; stick.y = e.clientY; }
    else if (e.pointerId === stick.id) stick.id = null;
  };
  const types = ["keydown", "keyup"], ptypes = ["pointerdown", "pointermove", "pointerup", "pointercancel"];
  types.forEach((t) => target.addEventListener(t, onKey));
  ptypes.forEach((t) => target.addEventListener(t, onPointer));
  const blur = () => down.clear();
  target.addEventListener("blur", blur);

  const axis = (k) => (KEYS[k].up.some((c) => down.has(c)) ? 1 : 0) - (KEYS[k].down.some((c) => down.has(c)) ? 1 : 0);
  return {
    state,
    get idleSeconds() { return (performance.now() - lastUse) / 1000; },
    enable(on) { enabled = on; lastUse = performance.now(); if (!on) { down.clear(); stick.id = null; } },
    poll() {
      let p = axis("pitch"), r = axis("roll"), t = axis("throttle");
      if (stick.id !== null) {
        const R = 60; // px for full deflection
        r += shape((stick.x - stick.x0) / R, dead, expo);
        p += shape((stick.y - stick.y0) / R, dead, expo);
      }
      const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
      for (const g of pads || []) {
        if (!g) continue;
        const gr = shape(g.axes[0] || 0, dead, expo), gp = shape(g.axes[1] || 0, dead, expo), gt = shape(-(g.axes[3] || 0), dead, expo);
        if (gr || gp || gt || g.buttons.some((b) => b.pressed)) used("gamepad");
        r += gr; p += gp; t += gt;
        if (g.buttons[0] && g.buttons[0].pressed) pressInteract = true;
        if (g.buttons[1] && g.buttons[1].pressed) pressExit = true;
      }
      const clamp = (v) => Math.max(-1, Math.min(1, v));
      state.pitch = clamp(p); state.roll = clamp(r); state.throttle = clamp(t);
      state.interact = pressInteract; state.exit = pressExit;
      state.active = enabled && (state.pitch !== 0 || state.roll !== 0 || state.throttle !== 0);
      if (state.active) lastUse = performance.now(); // a held key or stick is use, not idling
      return state;
    },
    endFrame() { pressInteract = pressExit = false; },
    dispose() {
      types.forEach((t) => target.removeEventListener(t, onKey));
      ptypes.forEach((t) => target.removeEventListener(t, onPointer));
      target.removeEventListener("blur", blur);
    },
  };
}
