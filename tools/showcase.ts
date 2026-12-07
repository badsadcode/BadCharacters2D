/**
 * docs/showcase.png: a line-up of characters, pixel art on top (shown 3× bigger), HD below.
 *   npm run showcase
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { factionMember, randomRecipe, type CharacterRecipe } from '../src/bc';
import { makeSprites } from '../src/pipeline';
import { DEFAULT_SHADE } from '../src/render/shade';
import { DEFAULT_SPRITES } from '../src/render/sprites';
import type { Frame } from '../src/render/shade';
import { encodePng } from '../src/export/png';

const cast: CharacterRecipe[] = [
  randomRecipe(42, 'stylized', 'explorer'),
  factionMember(3, 'pirates', 'chibi'),
  randomRecipe(7, 'blocky', 'knight', 'orc'),
  randomRecipe(11, 'heroic', 'wizard', 'elf'),
  factionMember(4, 'usmc_modern', 'realistic', 'human'),
  randomRecipe(9, 'stocky', 'worker', 'dwarf'),
  randomRecipe(4, 'voxel', 'zombie', 'skeleton'),
];

// the armed ones aim their BadGun weapon, everybody else walks
const grab = (rc: CharacterRecipe, look: 'pixel' | 'hd', dir: 'SE' | 'E'): Frame =>
  makeSprites(rc, {
    ...DEFAULT_SPRITES,
    view: dir === 'E' ? 'side' : 'iso',
    dirs: [dir],
    clips: [rc.weapon ? 'RifleReadyWalk' : 'Walk'],
    fps: 8,
    heightPx: look === 'pixel' ? 48 : 150,
    shade: { ...DEFAULT_SHADE, look, outlineWidth: look === 'hd' ? 2 : 1, aa: 4 },
  }).animations[0].frames[2];

const rows: { frames: Frame[]; zoom: number }[] = [
  { frames: cast.map((rc) => grab(rc, 'pixel', 'E')), zoom: 3 },
  { frames: cast.map((rc) => grab(rc, 'pixel', 'SE')), zoom: 3 },
  { frames: cast.map((rc) => grab(rc, 'hd', 'SE')), zoom: 1 },
];
const pad = 16;
const colW = Math.max(...rows.flatMap((r) => r.frames.map((f) => f.w * r.zoom)));
const W = pad + cast.length * (colW + pad);
const rowH = rows.map((r) => Math.max(...r.frames.map((f) => f.h * r.zoom)));
const H = pad + rowH.reduce((s, h) => s + h + pad, 0);
const img = new Uint8Array(W * H * 4);
for (let i = 0; i < W * H; i++) img.set([21, 18, 31, 255], i * 4);
let y0 = pad;
rows.forEach((r, ri) => {
  r.frames.forEach((f, ci) => {
    const x0 = pad + ci * (colW + pad) + Math.floor((colW - f.w * r.zoom) / 2);
    const top = y0 + rowH[ri] - f.h * r.zoom;
    for (let y = 0; y < f.h * r.zoom; y++)
      for (let x = 0; x < f.w * r.zoom; x++) {
        const s = (Math.floor(y / r.zoom) * f.w + Math.floor(x / r.zoom)) * 4;
        const a = f.color[s + 3] / 255;
        if (!a) continue;
        const d = ((top + y) * W + x0 + x) * 4;
        for (let c = 0; c < 3; c++) img[d + c] = Math.round(f.color[s + c] * a + img[d + c] * (1 - a));
      }
  });
  y0 += rowH[ri] + pad;
});
mkdirSync('docs', { recursive: true });
writeFileSync('docs/showcase.png', encodePng(W, H, img));
console.log(`docs/showcase.png ${W}×${H}`);
