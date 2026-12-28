// fetch for map data that must arrive: a dropped connection or a busy server (429, 5xx) is tried again after each of the
// waits below, about 15 s in all, so a short dropout does not cost the visitor a map. Other errors fail at once.
const WAITS_MS = [500, 1500, 4000, 9000];
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const worthRetrying = (status) => status === 429 || status >= 500;

export async function fetchOk(url, { get = fetch, wait = pause } = {}) {
  for (let i = 0; ; i++) {
    const last = i === WAITS_MS.length;
    try {
      const res = await get(url);
      if (res.ok) return res;
      if (last || !worthRetrying(res.status)) throw Object.assign(new Error(`${url}: HTTP ${res.status}`), { final: true });
    } catch (err) {
      if (last || err.final) throw err;
    }
    await wait(WAITS_MS[i]);
  }
}
