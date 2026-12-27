// Quality tiers chosen by measured frame time, not by device name. Over budget for `downAfter` seconds steps down
// one tier; comfortably under (below `headroom` of the budget) for `upAfter` seconds steps back up.
// Browsers without GPU acceleration draw WebGL on the processor, through one of these renderers.
export const isSoftwareRenderer = (name) => /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name || "");

export const TIERS = ["low", "medium", "high"];

export function createQuality({ budgetMs = 1000 / 60, downAfter = 1, upAfter = 5, headroom = 0.75, start = "high", stallMs = 250, onChange } = {}) {
  let tier = TIERS.indexOf(start), over = 0, under = 0, ema = budgetMs;
  return {
    get tier() { return TIERS[tier]; },
    get emaMs() { return ema; },
    // frameMs: this frame's duration. Ignores stalls (hidden tab, a load) over stallMs.
    sample(frameMs) {
      if (!(frameMs > 0) || frameMs > stallMs) return TIERS[tier];
      ema += (frameMs - ema) * 0.1;
      const s = frameMs / 1000;
      if (ema > budgetMs * 1.15) { over += s; under = 0; }
      else if (ema < budgetMs * headroom) { under += s; over = 0; }
      else { over = Math.max(0, over - s); under = 0; }
      let next = tier;
      if (over >= downAfter && tier > 0) next = tier - 1;
      else if (under >= upAfter && tier < TIERS.length - 1) next = tier + 1;
      if (next !== tier) { tier = next; over = under = 0; if (onChange) onChange(TIERS[tier]); }
      return TIERS[tier];
    },
    set(t) { const i = TIERS.indexOf(t); if (i >= 0 && i !== tier) { tier = i; if (onChange) onChange(t); } },
  };
}
