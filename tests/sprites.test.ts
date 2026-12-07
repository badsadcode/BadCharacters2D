import { describe, expect, it } from 'vitest';
import { randomRecipe, worldPose, type Pose } from '../src/bc';
import { characterFor, makeSheet, makeSprites, type SheetOptions } from '../src/pipeline';
import { skinCharacter } from '../src/render/skin';
import { DEFAULT_SHADE } from '../src/render/shade';
import { DEFAULT_SPRITES, sampleTimes } from '../src/render/sprites';
import { applyView, DIRECTIONS, viewTransform } from '../src/render/views';
import { decodePng } from '../src/export/png';

const rc = randomRecipe(42, 'stylized', 'explorer');
const pixel: SheetOptions = { ...DEFAULT_SPRITES, clips: ['Idle', 'Walk'], fps: 8, heightPx: 48, shade: { ...DEFAULT_SHADE, look: 'pixel' } };
const REST: Pose = { rot: {}, hips: [0, 0, 0] };

describe('skinning', () => {
  it('the rest pose leaves every vertex where the 3D generator put it', () => {
    const ch = characterFor(rc);
    const posed = skinCharacter(ch, REST);
    posed.forEach((p, i) => {
      const src = ch.primitives[i].mesh.positions;
      for (let k = 0; k < src.length; k++) expect(Math.abs(p.positions[k] - src[k])).toBeLessThan(1e-5);
    });
  });
});

describe('views', () => {
  const fwd = (dir: keyof typeof DIRECTIONS, elev = 0) => {
    const out = new Float64Array(3);
    applyView(viewTransform(DIRECTIONS[dir], elev), 0, 0, 1, out);
    return [...out].map((x) => Math.round(x * 1000) / 1000 + 0);
  };
  it('faces where the direction says (x right, y up, d towards the viewer)', () => {
    expect(fwd('S')).toEqual([0, 0, 1]);
    expect(fwd('E')).toEqual([1, 0, 0]);
    expect(fwd('W')).toEqual([-1, 0, 0]);
    expect(fwd('N')).toEqual([0, 0, -1]);
  });
  it('looking down, things in front of the character sit lower on screen', () => {
    expect(fwd('S', 30)[1]).toBeLessThan(0);
    expect(fwd('N', 30)[1]).toBeGreaterThan(0);
  });
  it('2:1 isometric: a ground square projects half as tall as it is wide', () => {
    const t = viewTransform(45, 30);
    const a = new Float64Array(3), b = new Float64Array(3);
    applyView(t, 1, 0, 1, a); // the far-right corner of a ground diamond
    applyView(t, 1, 0, -1, b);
    const w = Math.abs(a[0] - (-a[0])), hgt = Math.abs(b[1] - (-b[1]));
    expect(hgt / w).toBeCloseTo(0.5, 5);
  });
});

describe('sprites', () => {
  const set = makeSprites(rc, pixel);

  it('one animation per clip × direction, all cells the same size', () => {
    expect(set.animations.map((a) => a.name)).toEqual(['Idle_E', 'Walk_E']);
    for (const a of set.animations) for (const f of a.frames) expect([f.w, f.h]).toEqual([set.cell.w, set.cell.h]);
  });

  it('loops do not repeat their first frame', () => {
    const walk = characterFor(rc).clips.find((c) => c.name === 'Walk')!;
    const { times } = sampleTimes(walk, 8);
    expect(times[times.length - 1]).toBeLessThan(walk.duration - 1e-6);
  });

  it('the feet stand on the pivot', () => {
    const f = set.animations[0].frames[0];
    let lowest = -1;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) if (f.color[(y * f.w + x) * 4 + 3]) lowest = y;
    // the soles (plus the 1 px outline) end at the floor line
    expect(Math.abs(lowest - set.cell.pivotY)).toBeLessThanOrEqual(2);
  });

  it('facing E in side view, the toes point right', () => {
    const ch = characterFor(rc);
    const { pos } = worldPose(ch.skeleton, REST);
    const t = viewTransform(DIRECTIONS.E, 0);
    const foot = new Float64Array(3), toes = new Float64Array(3);
    applyView(t, ...pos[ch.skeleton.index.LeftFoot], foot);
    applyView(t, ...pos[ch.skeleton.index.LeftToes], toes);
    expect(toes[0]).toBeGreaterThan(foot[0]);
  });

  it('pixel art is crisp: alpha is all or nothing', () => {
    for (const a of set.animations) for (const f of a.frames) for (let p = 3; p < f.color.length; p += 4) expect(f.color[p] === 0 || f.color[p] === 255).toBe(true);
  });

  it('is deterministic: same recipe and options, same bytes', () => {
    const again = makeSprites(rc, pixel);
    expect(Buffer.from(again.animations[1].frames[3].color).equals(Buffer.from(set.animations[1].frames[3].color))).toBe(true);
  });

  it('normal maps face the viewer on average', () => {
    const f = set.animations[0].frames[0];
    let z = 0, n = 0;
    for (let p = 0; p < f.normal.length; p += 4) if (f.color[p + 3]) { z += f.normal[p + 2]; n++; }
    expect(z / n).toBeGreaterThan(170);
  });

  it('a colour limit is respected across the whole set', () => {
    const lim = makeSprites(rc, { ...pixel, colors: 12 });
    const seen = new Set<number>();
    for (const a of lim.animations) for (const f of a.frames) for (let p = 0; p < f.color.length; p += 4) if (f.color[p + 3]) seen.add((f.color[p] << 16) | (f.color[p + 1] << 8) | f.color[p + 2]);
    expect(seen.size).toBeLessThanOrEqual(12);
  });

  it('hd is anti-aliased and uses the same pivot logic', () => {
    const hd = makeSprites(rc, { ...pixel, clips: ['Idle'], fps: 2, heightPx: 96, shade: { ...DEFAULT_SHADE, look: 'hd', aa: 3 } });
    const f = hd.animations[0].frames[0];
    let partial = 0;
    for (let p = 3; p < f.color.length; p += 4) if (f.color[p] > 0 && f.color[p] < 255) partial++;
    expect(partial).toBeGreaterThan(20);
  });

  it('every view renders, with the right number of directions', () => {
    for (const [view, n] of [['side', 1], ['iso', 8], ['topdown', 4]] as const) {
      const s = makeSprites(rc, { ...pixel, view, clips: ['Idle'], fps: 1 });
      expect(s.animations.length).toBe(n);
    }
  });
});

describe('sheet files', () => {
  const { sheet, files } = makeSheet(rc, { ...pixel, godot: true, maps: ['color', 'normal', 'depth'] }, 'pip');
  const byName = Object.fromEntries(files.map((f) => [f.name, f.data]));

  it('writes the sheet, its maps, the JSON and the Godot resource', () => {
    expect(Object.keys(byName).sort()).toEqual(['pip.json', 'pip.png', 'pip.tres', 'pip_d.png', 'pip_n.png']);
  });

  it('the PNG holds exactly the frames', () => {
    const png = decodePng(byName['pip.png'] as Uint8Array);
    expect([png.w, png.h]).toEqual([sheet.pages[0].w, sheet.pages[0].h]);
    const fr = sheet.frames[5];
    const src = sheet.set.animations[fr.anim].frames[fr.frame];
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++)
        for (let c = 0; c < 4; c++) expect(png.rgba[((fr.y + y) * png.w + fr.x + x) * 4 + c]).toBe(src.color[(y * src.w + x) * 4 + c]);
  });

  it('the JSON is Aseprite-shaped, with a tag per animation', () => {
    const j = JSON.parse(byName['pip.json'] as string);
    expect(j.frames.length).toBe(sheet.frames.length);
    expect(j.meta.frameTags.map((t: { name: string }) => t.name)).toEqual(['Idle_E', 'Walk_E']);
    const walk = j.meta.frameTags[1];
    expect(walk.to - walk.from + 1).toBe(sheet.set.animations[1].frames.length);
    expect(j.meta.badcharacters2d.pivot).toEqual({ x: sheet.set.cell.pivotX, y: sheet.set.cell.pivotY });
  });

  it('the Godot SpriteFrames lists every animation and frame', () => {
    const t = byName['pip.tres'] as string;
    expect(t).toContain('&"Walk_E"');
    expect(t.match(/\[sub_resource type="AtlasTexture"/g)!.length).toBe(sheet.frames.length);
    expect(t).toContain(`load_steps=${sheet.frames.length + 2}`);
  });

  it('long animations wrap onto more rows instead of failing', () => {
    const { sheet: s } = makeSheet(rc, { ...pixel, clips: ['Idle'], fps: 30, maxSize: 512 }, 'x');
    expect(s.pages.every((p) => p.w <= 512 && p.h <= 512)).toBe(true);
    expect(s.frames.length).toBe(90);
  });
});
