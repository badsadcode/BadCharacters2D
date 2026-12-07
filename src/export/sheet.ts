/**
 * SpriteSet → sprite sheets + data. Layout is deliberately boring: each animation (clip ×
 * direction) starts a new row, frames run left to right (wrapping onto more rows when long), every
 * cell is the same size. Animations that don't fit under maxSize spill onto the next page.
 *
 * The data file is Aseprite's JSON (array form): Phaser, Godot importers, Unity importers, LÖVE
 * libraries, Defold tools and many others read it. Our extras live under meta.badcharacters2d.
 */
import type { SpriteSet } from '../render/sprites';
import { encodePng } from './png';

export type MapKind = 'color' | 'normal' | 'depth';

export interface Page {
  index: number;
  w: number;
  h: number;
  /** one RGBA image per map */
  maps: Record<MapKind, Uint8Array>;
  /** animation rows on this page */
  rows: { anim: number; y: number }[];
}

export interface FrameRef {
  anim: number;
  frame: number;
  page: number;
  x: number;
  y: number;
}

export interface Sheet {
  set: SpriteSet;
  pages: Page[];
  frames: FrameRef[];
}

export function packSheet(set: SpriteSet, maxSize = 4096): Sheet {
  const { w: cw, h: ch } = set.cell;
  const perRow = Math.max(1, Math.floor(maxSize / cw));
  const rowsPerPage = Math.max(1, Math.floor(maxSize / ch));
  const pages: Page[] = [];
  const frames: FrameRef[] = [];
  set.animations.forEach((a, ai) => {
    // long animations wrap onto more rows; an animation never straddles two pages
    const rows = Math.ceil(a.frames.length / perRow);
    if (rows > rowsPerPage) throw new Error(`${a.name} needs ${rows} rows, more than a ${maxSize}px page holds: lower --fps or --height-px, or raise --max-size`);
    let page = pages[pages.length - 1];
    const used = page ? page.h / ch : 0;
    if (!page || used + rows > rowsPerPage) {
      page = { index: pages.length, w: 0, h: 0, maps: {} as Page['maps'], rows: [] };
      pages.push(page);
    }
    const y0 = page.h;
    page.rows.push({ anim: ai, y: y0 });
    page.w = Math.max(page.w, Math.min(a.frames.length, perRow) * cw);
    page.h = y0 + rows * ch;
    const pi = page.index;
    a.frames.forEach((_, fi) => frames.push({ anim: ai, frame: fi, page: pi, x: (fi % perRow) * cw, y: y0 + Math.floor(fi / perRow) * ch }));
  });
  for (const page of pages) {
    for (const kind of ['color', 'normal', 'depth'] as MapKind[]) page.maps[kind] = new Uint8Array(page.w * page.h * 4);
    for (const fr of frames.filter((f) => f.page === page.index)) {
      const src = set.animations[fr.anim].frames[fr.frame];
      for (const kind of ['color', 'normal', 'depth'] as MapKind[]) {
        const dst = page.maps[kind];
        const s = src[kind];
        for (let y = 0; y < src.h; y++) dst.set(s.subarray(y * src.w * 4, (y + 1) * src.w * 4), ((fr.y + y) * page.w + fr.x) * 4);
      }
    }
  }
  return { set, pages, frames };
}

export const pageFile = (base: string, sheet: Sheet, page: number, kind: MapKind) =>
  `${base}${sheet.pages.length > 1 ? `_${page}` : ''}${kind === 'color' ? '' : kind === 'normal' ? '_n' : '_d'}.png`;

export interface SheetFile {
  name: string;
  data: Uint8Array | string;
}

/** all the files for one sheet: PNG pages (+ normal / depth maps) and one Aseprite JSON per page */
export function sheetFiles(sheet: Sheet, base: string, maps: MapKind[] = ['color', 'normal']): SheetFile[] {
  const out: SheetFile[] = [];
  const set = sheet.set;
  for (const page of sheet.pages) {
    for (const kind of maps) out.push({ name: pageFile(base, sheet, page.index, kind), data: encodePng(page.w, page.h, page.maps[kind]) });
    const fr = sheet.frames.filter((f) => f.page === page.index);
    const tags: { name: string; from: number; to: number; direction: string }[] = [];
    const frames = fr.map((f, i) => {
      const a = set.animations[f.anim];
      if (f.frame === 0) tags.push({ name: a.name, from: i, to: i + a.frames.length - 1, direction: 'forward' });
      return {
        filename: `${a.name}_${String(f.frame).padStart(3, '0')}`,
        frame: { x: f.x, y: f.y, w: set.cell.w, h: set.cell.h },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: set.cell.w, h: set.cell.h },
        sourceSize: { w: set.cell.w, h: set.cell.h },
        duration: a.durations[f.frame],
      };
    });
    const json = {
      frames,
      meta: {
        app: 'https://github.com/badsadcode/BadCharacters2D',
        version: '0.1.0',
        image: pageFile(base, sheet, page.index, 'color'),
        format: 'RGBA8888',
        size: { w: page.w, h: page.h },
        scale: '1',
        frameTags: tags,
        badcharacters2d: {
          character: set.name,
          view: set.view,
          elevation: set.elevation,
          directions: set.dirs,
          look: set.shade.look,
          fps: set.fps,
          /** pixel in each cell where the character's floor origin sits */
          pivot: { x: set.cell.pivotX, y: set.cell.pivotY },
          pixelsPerMetre: +set.cell.ppm.toFixed(4),
          maps: Object.fromEntries(maps.map((k) => [k, pageFile(base, sheet, page.index, k)])),
          normalY: set.shade.normalY,
          /** depth map: 128 = the pivot's depth, ±127 = ±depthRange metres (towards / away from the viewer) */
          depthRange: set.shade.depthRange,
          animations: set.animations
            .filter((_, i) => page.rows.some((r) => r.anim === i))
            .map((a) => ({ name: a.name, clip: a.clip, direction: a.dir, loop: a.loop, frames: a.frames.length, ...(a.travel ? { travel: a.travel } : {}) })),
        },
      },
    };
    out.push({ name: `${base}${sheet.pages.length > 1 ? `_${page.index}` : ''}.json`, data: JSON.stringify(json, null, 1) });
  }
  return out;
}
