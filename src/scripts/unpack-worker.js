// Decodes the .pack files written by tools/pack/pack_assets.py off the main thread: gunzip, then undo the zigzag
// deltas across byte planes. Points come back interleaved (pos u16 xyz, col u8 rgb) as the stop's shader wants them.
const unzz = (z) => (z >>> 1) ^ -(z & 1);

async function gunzip(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function points(u, n) {
  const pos = new Uint16Array(3 * n), col = new Uint8Array(3 * n), code = u.slice(9 * n, 10 * n);
  for (let k = 0; k < 3; k++) {
    const lo = 3 * k * n, mid = lo + n, hi = mid + n;
    let v = 0;
    for (let i = 0; i < n; i++) { v += unzz(u[lo + i] | (u[mid + i] << 8) | (u[hi + i] << 16)); pos[3 * i + k] = v; }
  }
  for (let k = 0; k < 3; k++) { const o = (10 + k) * n; for (let i = 0; i < n; i++) col[3 * i + k] = u[o + i]; }
  return { pos, col, code };
}

function dem(u, w, h) {
  const out = new Uint16Array(w * h), n = w * h;
  for (let y = 0; y < h; y++) {
    let v = 0;
    for (let x = 0, i = y * w; x < w; x++, i++) { v += unzz(u[i] | (u[n + i] << 8)); out[i] = v; }
  }
  return out;
}

self.onmessage = async ({ data: { id, url, kind, n, w, h } }) => {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const u = await gunzip(await res.arrayBuffer());
    if (kind === "points") {
      if (u.length !== 13 * n) throw new Error(`${url}: ${u.length} bytes, expected ${13 * n}`);
      const r = points(u, n);
      self.postMessage({ id, result: r }, [r.pos.buffer, r.col.buffer, r.code.buffer]);
    } else {
      if (u.length !== 2 * w * h) throw new Error(`${url}: ${u.length} bytes, expected ${2 * w * h}`);
      const r = dem(u, w, h);
      self.postMessage({ id, result: r }, [r.buffer]);
    }
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
