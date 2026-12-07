/**
 * Character + clips + view → sprite frames.
 *
 * Every frame of a character shares one cell size and one pivot (the point under the character
 * at floor level, where the 3D origin is), so frames can be swapped without anything jumping.
 * Scale is set in pixels per 1.8 m of human, not "fit the sprite to the cell", so a hobbit is
 * smaller than a troll and a whole crowd rendered with the same settings shares one world scale.
 */
import type { Character, Clip } from '../bc';
import { newGBuffer, prepareMaterials, rasterize } from './raster';
import { DEFAULT_SHADE, shadeFrame, type Frame, type ShadeOptions } from './shade';
import { skinCharacter } from './skin';
import { applyView, DIRECTIONS, VIEWS, viewTransform, type DirName, type ViewId } from './views';

/** the reference adult that --height-px is measured against */
export const REFERENCE_HEIGHT = 1.8;

export interface SpriteOptions {
  view: ViewId;
  /** override the view's camera elevation (degrees) */
  elevation?: number;
  /** override the view's directions */
  dirs?: DirName[];
  /** clip names (as in BadCharacters) */
  clips: string[];
  /** sampling rate; pixel art usually wants 8–12, HD 15–30 */
  fps: number;
  /** pixels for a 1.8 m human: 32, 48 and 64 are classic pixel sizes, 128–256 for HD */
  heightPx: number;
  /** a fixed cell size (pixels) instead of the tightest one that fits every frame */
  cell?: [number, number];
  shade: ShadeOptions;
  /** clips this character doesn't have (weapon clips on an unarmed one): 'error' (default) or quietly 'skip' */
  missingClips?: 'error' | 'skip';
}

export const DEFAULT_SPRITES: SpriteOptions = {
  view: 'side',
  clips: ['Idle', 'Walk', 'Run'],
  fps: 12,
  heightPx: 48,
  shade: DEFAULT_SHADE,
};

export interface Cell {
  w: number;
  h: number;
  /** pivot in pixels from the cell's top-left: where the character's floor origin is */
  pivotX: number;
  pivotY: number;
  /** pixels per metre */
  ppm: number;
}

export interface Animation {
  /** e.g. "Walk_E" */
  name: string;
  clip: string;
  dir: DirName;
  loop: boolean;
  /** milliseconds each frame is shown */
  durations: number[];
  frames: Frame[];
  /** where the character ends up, metres (traversal clips such as Vault), in BadCharacters' frame */
  travel?: [number, number, number];
}

export interface SpriteSet {
  name: string;
  view: ViewId;
  elevation: number;
  dirs: DirName[];
  cell: Cell;
  fps: number;
  shade: ShadeOptions;
  animations: Animation[];
}

export function findClips(ch: Character, names: string[], missing: 'error' | 'skip' = 'error'): Clip[] {
  const byName = new Map(ch.clips.map((c) => [c.name.toLowerCase(), c]));
  if (missing === 'skip') {
    const found = names.map((n) => byName.get(n.toLowerCase())).filter((c): c is Clip => !!c);
    if (!found.length) throw new Error(`this character has none of the clips ${names.join(', ')}`);
    return found;
  }
  return names.map((n) => {
    const c = byName.get(n.toLowerCase());
    if (!c) {
      const near = ch.clips.filter((x) => x.name.toLowerCase().includes(n.toLowerCase().slice(0, 4))).slice(0, 6).map((x) => x.name);
      throw new Error(`no clip "${n}"${near.length ? ` (did you mean ${near.join(', ')}?)` : ''}`);
    }
    return c;
  });
}

/** sample times for a clip: loops don't repeat their first frame at the end */
export function sampleTimes(clip: Clip, fps: number): { times: number[]; ms: number[] } {
  if (clip.duration <= 0) return { times: [0], ms: [1000 / fps] };
  if (clip.loop) {
    const n = Math.max(1, Math.round(clip.duration * fps));
    const dt = clip.duration / n;
    return { times: Array.from({ length: n }, (_, i) => i * dt), ms: Array(n).fill(dt * 1000) };
  }
  const n = Math.max(1, Math.round(clip.duration * fps));
  const dt = clip.duration / n;
  return { times: Array.from({ length: n + 1 }, (_, i) => i * dt), ms: Array(n + 1).fill(dt * 1000) };
}

export function renderSprites(ch: Character, opts: SpriteOptions): SpriteSet {
  const preset = VIEWS[opts.view];
  const elevation = opts.elevation ?? preset.elevation;
  const dirs = opts.dirs?.length ? opts.dirs : preset.directions;
  const clips = findClips(ch, opts.clips, opts.missingClips);
  const o = opts.shade;
  const ss = o.look === 'hd' ? Math.max(1, o.aa | 0) : 1;
  const ppm = opts.heightPx / REFERENCE_HEIGHT;
  const views = dirs.map((d) => viewTransform(DIRECTIONS[d], elevation));

  // pass 1: bounds of every frame in every direction (view-space metres)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const v = new Float64Array(3);
  const samples = clips.map((c) => sampleTimes(c, opts.fps));
  clips.forEach((clip, ci) => {
    for (const t of samples[ci].times) {
      const posed = skinCharacter(ch, clip.sample(t));
      for (const vt of views)
        for (const p of posed)
          for (let i = 0; i < p.positions.length; i += 3) {
            applyView(vt, p.positions[i], p.positions[i + 1], p.positions[i + 2], v);
            if (v[0] < minX) minX = v[0];
            if (v[0] > maxX) maxX = v[0];
            if (v[1] < minY) minY = v[1];
            if (v[1] > maxY) maxY = v[1];
          }
    }
  });

  // cell: tight around everything, plus room for the outline; integer pivot so nothing shimmers
  const margin = (o.outline === 'none' ? 0 : o.look === 'pixel' ? 1 : Math.ceil(o.outlineWidth)) + 1;
  let cell: Cell;
  if (opts.cell) {
    const [w, h] = opts.cell;
    cell = { w, h, pivotX: Math.floor(w / 2), pivotY: h - margin - Math.ceil(Math.max(0, -minY) * ppm), ppm };
  } else {
    const left = Math.ceil(-minX * ppm), right = Math.ceil(maxX * ppm);
    const top = Math.ceil(maxY * ppm), bottom = Math.ceil(Math.max(0, -minY) * ppm);
    cell = { w: left + right + 2 * margin, h: top + bottom + 2 * margin, pivotX: margin + left, pivotY: margin + top, ppm };
  }

  // pass 2: render
  const mats = prepareMaterials(ch.materials, ch.texture, o.look === 'hd', o.look === 'pixel' && o.faceDetail !== false);
  const animations: Animation[] = [];
  clips.forEach((clip, ci) => {
    const { times, ms } = samples[ci];
    const posed = times.map((t) => skinCharacter(ch, clip.sample(t)));
    dirs.forEach((dir, di) => {
      const frames = posed.map((prims) => {
        const gb = newGBuffer(cell.w * ss, cell.h * ss);
        // sample at the centre of each output pixel's sub-grid
        rasterize(gb, prims, mats, views[di], { pivotX: cell.pivotX * ss, pivotY: cell.pivotY * ss, scale: ppm * ss });
        return shadeFrame(gb, o);
      });
      animations.push({
        name: `${clip.name}_${dir}`,
        clip: clip.name,
        dir,
        loop: clip.loop,
        durations: ms.map((x) => Math.round(x)),
        frames,
        ...(clip.travel ? { travel: clip.travel as [number, number, number] } : {}),
      });
    });
  });

  return { name: ch.recipe.name, view: opts.view, elevation, dirs, cell, fps: opts.fps, shade: o, animations };
}
