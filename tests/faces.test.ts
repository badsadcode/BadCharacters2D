import { describe, expect, it } from 'vitest';
import { randomRecipe, type CharacterRecipe } from '../src/bc';
import { characterFor, makeSprites } from '../src/pipeline';
import { findFeatures } from '../src/render/raster';
import { DEFAULT_SHADE } from '../src/render/shade';
import { DEFAULT_SPRITES } from '../src/render/sprites';

describe('face features', () => {
  it('finds each painted blob with its size and centre, and ignores faint marks', () => {
    const W = 32, H = 16;
    const rgba = new Uint8Array(W * H * 4);
    const paint = (x: number, y: number, c: number[]) => rgba.set([...c, 255], (y * W + x) * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) paint(x, y, [230, 190, 160]); // skin
    paint(10, 5, [20, 20, 30]); paint(11, 5, [20, 20, 30]); // left eye, 2×1
    paint(20, 5, [20, 20, 30]); paint(21, 5, [20, 20, 30]); // right eye
    for (let x = 12; x < 20; x++) for (let y = 10; y < 13; y++) paint(x, y, [120, 30, 40]); // mouth, 8×3
    paint(3, 3, [225, 180, 155]); // a freckle: too faint to count
    const F = findFeatures({ width: W, height: H, rgba });
    expect(F.w.length).toBe(3);
    const blobs = [...F.w].map((w, i) => ({ w, h: F.h[i], cx: F.cx[i], cy: F.cy[i] })).sort((a, b) => a.cx - b.cx || a.cy - b.cy);
    expect(blobs.map((b) => [b.w, b.h])).toContainEqual([8, 3]);
    expect(blobs.filter((b) => b.w === 2 && b.h === 1).map((b) => b.cx)).toEqual([11, 21]);
  });
});

/** pixels clearly darker than the skin around them (features), in the top 15 % of the first Idle frame (the head), facing the viewer */
function darkHeadPixels(rc: CharacterRecipe, px: number, faceDetail: boolean): number {
  const f = makeSprites(rc, { ...DEFAULT_SPRITES, view: 'side', dirs: ['S'], clips: ['Idle'], fps: 1, heightPx: px, shade: { ...DEFAULT_SHADE, look: 'pixel', faceDetail, innerLines: 0, outline: 'none' } }).animations[0].frames[0];
  let top = f.h;
  for (let p = 3; p < f.color.length; p += 4) if (f.color[p]) { top = Math.floor(p / 4 / f.w); break; }
  const lum: number[] = [];
  for (let y = top; y < top + f.h * 0.15; y++)
    for (let x = 0; x < f.w; x++) {
      const p = (y * f.w + x) * 4;
      if (f.color[p + 3]) lum.push(f.color[p] + f.color[p + 1] + f.color[p + 2]);
    }
  // the head's typical (median) brightness is its skin; features are much darker than that
  const skin = [...lum].sort((a, b) => a - b)[Math.floor(lum.length / 2)];
  return lum.filter((l) => l < skin * 0.75).length;
}

describe('faces at small pixel sizes', () => {
  it('a realistic face that used to vanish at 48 px keeps its eyes', () => {
    const rc = randomRecipe(5, 'realistic', 'casual');
    expect(darkHeadPixels(rc, 48, true)).toBeGreaterThanOrEqual(darkHeadPixels(rc, 48, false) + 2);
  });

  it('never bloats: each painted feature adds at most one pixel', () => {
    const cast = [randomRecipe(4, 'stylized', 'casual', 'skeleton'), randomRecipe(3, 'chibi', 'casual'), randomRecipe(8, 'voxel', 'zombie'), randomRecipe(9, 'stocky', 'worker', 'dwarf')];
    for (const rc of cast) {
      const blobs = findFeatures(characterFor(rc).texture).w.length;
      for (const px of [32, 48, 64])
        for (const dir of ['S', 'SE'] as const) {
          // outlines off: the selective outline takes its colour from its neighbours, so a rescued
          // eye at the edge of the head would also (correctly) tint the outline pixel beside it
          const frame = (faceDetail: boolean) => makeSprites(rc, { ...DEFAULT_SPRITES, view: 'side', dirs: [dir], clips: ['Idle'], fps: 1, heightPx: px, shade: { ...DEFAULT_SHADE, look: 'pixel', faceDetail, outline: 'none' } }).animations[0].frames[0].color;
          const on = frame(true), off = frame(false);
          let changed = 0;
          for (let p = 0; p < on.length; p += 4) if (on[p] !== off[p] || on[p + 1] !== off[p + 1] || on[p + 2] !== off[p + 2]) changed++;
          expect(changed, `${rc.name} ${px}px ${dir}`).toBeLessThanOrEqual(blobs);
        }
    }
  });

  it('hd and big sprites are untouched', () => {
    const rc = randomRecipe(5, 'realistic', 'casual');
    const hd = (fd: boolean) => makeSprites(rc, { ...DEFAULT_SPRITES, clips: ['Idle'], fps: 1, heightPx: 96, shade: { ...DEFAULT_SHADE, look: 'hd', aa: 2, faceDetail: fd } }).animations[0].frames[0].color;
    expect(Buffer.from(hd(true)).equals(Buffer.from(hd(false)))).toBe(true);
  });
});
