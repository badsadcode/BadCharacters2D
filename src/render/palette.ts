/**
 * Optional colour limit for pixel art: one shared palette for every frame of a sprite set
 * (median cut over all opaque pixels), so colours never flicker between frames. Outline pixels
 * take part like any other colour.
 */
import type { SpriteSet } from './sprites';

type RGB = [number, number, number];

export function medianCut(colors: Map<number, number>, n: number): RGB[] {
  type Box = { px: [number, number, number, number][] };
  const all: Box['px'] = [...colors.entries()].map(([k, c]) => [(k >> 16) & 255, (k >> 8) & 255, k & 255, c]);
  if (!all.length) return [];
  const boxes: Box[] = [{ px: all }];
  const range = (b: Box, ch: number) => {
    let lo = 255, hi = 0;
    for (const p of b.px) { if (p[ch] < lo) lo = p[ch]; if (p[ch] > hi) hi = p[ch]; }
    return hi - lo;
  };
  while (boxes.length < n) {
    // split the box with the widest channel (weighted towards boxes with many pixels)
    let best = -1, bestScore = 0, bestCh = 0;
    boxes.forEach((b, i) => {
      if (b.px.length < 2) return;
      const w = Math.log2(1 + b.px.reduce((s, p) => s + p[3], 0));
      for (let ch = 0; ch < 3; ch++) {
        const s = range(b, ch) * w;
        if (s > bestScore) { bestScore = s; best = i; bestCh = ch; }
      }
    });
    if (best < 0) break;
    const b = boxes[best];
    b.px.sort((p, q) => p[bestCh] - q[bestCh]);
    const total = b.px.reduce((s, p) => s + p[3], 0);
    let acc = 0, cut = 1;
    for (let i = 0; i < b.px.length - 1; i++) { acc += b.px[i][3]; if (acc >= total / 2) { cut = i + 1; break; } }
    boxes.splice(best, 1, { px: b.px.slice(0, cut) }, { px: b.px.slice(cut) });
  }
  return boxes.map((b) => {
    const t = b.px.reduce((s, p) => s + p[3], 0);
    return [0, 1, 2].map((ch) => Math.round(b.px.reduce((s, p) => s + p[ch] * p[3], 0) / t)) as RGB;
  });
}

/** limit a sprite set's colour maps to n colours, in place; returns the palette */
export function limitColors(set: SpriteSet, n: number): RGB[] {
  const hist = new Map<number, number>();
  for (const a of set.animations)
    for (const f of a.frames)
      for (let p = 0; p < f.color.length; p += 4) {
        if (f.color[p + 3] === 0) continue;
        const k = (f.color[p] << 16) | (f.color[p + 1] << 8) | f.color[p + 2];
        hist.set(k, (hist.get(k) ?? 0) + 1);
      }
  const pal = medianCut(hist, n);
  const memo = new Map<number, RGB>();
  const nearest = (k: number): RGB => {
    let hit = memo.get(k);
    if (hit) return hit;
    const r = (k >> 16) & 255, g = (k >> 8) & 255, b = k & 255;
    let best = Infinity;
    for (const c of pal) {
      // weighted RGB distance (eyes care more about green)
      const d = 2 * (c[0] - r) ** 2 + 4 * (c[1] - g) ** 2 + 3 * (c[2] - b) ** 2;
      if (d < best) { best = d; hit = c; }
    }
    memo.set(k, hit!);
    return hit!;
  };
  for (const a of set.animations)
    for (const f of a.frames)
      for (let p = 0; p < f.color.length; p += 4) {
        if (f.color[p + 3] === 0) continue;
        const c = nearest((f.color[p] << 16) | (f.color[p + 1] << 8) | f.color[p + 2]);
        f.color[p] = c[0]; f.color[p + 1] = c[1]; f.color[p + 2] = c[2];
      }
  return pal;
}
