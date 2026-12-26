// ?debug overlay: fps, CPU ms per frame, GPU ms (where the timer query exists), draw calls and triangles per frame,
// quality tier and flight state, plus live sliders for values registered with tune(). Loaded only with ?debug.
export function createDebug({ renderer, quality, machine }) {
  const el = document.createElement("div");
  el.className = "debug-panel";
  document.body.append(el);
  const out = document.createElement("pre"); el.append(out);
  const gl = renderer.getContext();
  const timer = gl.getExtension && gl.getExtension("EXT_disjoint_timer_query_webgl2");
  renderer.info.autoReset = false; // count every pass of a frame, reset once per frame here
  let frames = 0, acc = 0, fps = 0, cpu = 0, gpu = 0, calls = 0, tris = 0, t0 = 0, query = null, pending = [];
  let lastShown = 0;
  return {
    begin() {
      t0 = performance.now();
      renderer.info.reset();
      if (timer && !query) { query = gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
    },
    end(frameMs) {
      cpu += (performance.now() - t0 - cpu) * 0.1;
      calls = renderer.info.render.calls; tris = renderer.info.render.triangles;
      if (query) { gl.endQuery(timer.TIME_ELAPSED_EXT); pending.push(query); query = null; }
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) gpu += (gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 - gpu) * 0.1;
        gl.deleteQuery(q);
      }
      frames++; acc += frameMs;
      const now = performance.now();
      if (now - lastShown > 250) {
        fps = (frames * 1000) / Math.max(1, acc); frames = 0; acc = 0; lastShown = now;
        const mem = performance.memory ? `${(performance.memory.usedJSHeapSize / 1e6).toFixed(0)} MB` : "n/a";
        out.textContent = [`fps      ${fps.toFixed(0)}`, `cpu      ${cpu.toFixed(2)} ms`, `gpu      ${timer ? gpu.toFixed(2) + " ms" : "n/a"}`,
          `draws    ${calls}`, `tris     ${tris}`, `geo/tex  ${renderer.info.memory.geometries} / ${renderer.info.memory.textures}`,
          `heap     ${mem}`, `quality  ${quality.tier} (${quality.emaMs.toFixed(1)} ms)`, `state    ${machine.state}`].join("\n");
      }
    },
    // a live slider: obj[key] between min and max
    tune(label, obj, key, min, max, step = (max - min) / 100) {
      const row = document.createElement("label"); row.textContent = label;
      const input = Object.assign(document.createElement("input"), { type: "range", min, max, step, value: obj[key] });
      const val = document.createElement("span"); val.textContent = String(obj[key]);
      input.addEventListener("input", () => { obj[key] = Number(input.value); val.textContent = input.value; });
      row.append(input, val); el.append(row);
    },
  };
}
