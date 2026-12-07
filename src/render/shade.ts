/**
 * G-buffer → finished sprite frames. Two looks:
 *
 *  - pixel: rendered at the final resolution, one sample per pixel (no anti-aliasing, so no mush),
 *    banded "cel" lighting with cool shadows and warm lights, inner lines where a closer part
 *    overlaps a farther one, and a 1-pixel outer outline.
 *  - hd: rendered supersampled (aa × aa samples per pixel) and averaged down: smooth lighting with
 *    a rim light, soft edges and an optional outline of any thickness.
 *
 * Every frame also yields a normal map (for 2D lights, e.g. Godot's CanvasTexture or Unity's
 * 2D renderer) and a depth map (for 2.5D tricks: depth-aware lights, fog, sorting, outlines).
 */
import { linToSrgb, type GBuffer } from './raster';

export type Look = 'pixel' | 'hd';
export type OutlineMode = 'none' | 'dark' | 'black';

export interface ShadeOptions {
  look: Look;
  /** pixel look: number of light bands (2 = hard cel, 3 = classic, 4+ = softer) */
  bands: number;
  /** view-space light direction (x right, y up, z towards the viewer), normalised for you */
  light: [number, number, number];
  /** 0 … 1: how dark the unlit side gets (pixel and hd) */
  ambient: number;
  /** 'dark' = a darker version of the colour it surrounds (selective outline), 'black' = near-black */
  outline: OutlineMode;
  /** outline thickness in output pixels (the pixel look always uses 1) */
  outlineWidth: number;
  /** pixel look: lines where a part passes in front of another (metres of depth jump; 0 = off) */
  innerLines: number;
  /** hd look: samples per pixel along each axis */
  aa: number;
  /** pixel look: keep eyes and mouths at small sizes (each pixel shows the face texel that stands out most) */
  faceDetail: boolean;
  /** normal map green channel: 'up' = OpenGL convention (Godot, Unity), 'down' = DirectX */
  normalY: 'up' | 'down';
  /** depth map: metres of depth either side of the pivot that 0 … 255 spans */
  depthRange: number;
}

export const DEFAULT_SHADE: ShadeOptions = {
  look: 'pixel',
  bands: 3,
  light: [-0.5, 0.75, 0.6],
  ambient: 0.35,
  outline: 'dark',
  outlineWidth: 1,
  innerLines: 0.12,
  aa: 4,
  faceDetail: true,
  normalY: 'up',
  depthRange: 1.5,
};

export interface Frame {
  w: number;
  h: number;
  color: Uint8Array;
  normal: Uint8Array;
  depth: Uint8Array;
}

const OUTLINE_BLACK = [26, 20, 32];
const COOL = [0.82, 0.88, 1.12];
const WARM = [1.06, 1.0, 0.9];
const NO_TINT = [1, 1, 1];
const tintBuf = [1, 1, 1];

/** lit linear colour → sRGB bytes */
function lightPixel(o: ShadeOptions, L: number[], alb: Float32Array, nor: Float32Array, i: number, emis: Float32Array | null, out: number[]): void {
  const ndl = nor[i * 3] * L[0] + nor[i * 3 + 1] * L[1] + nor[i * 3 + 2] * L[2];
  let k: number;
  let tint: number[];
  if (o.look === 'pixel') {
    const b = Math.max(2, o.bands | 0);
    // half-Lambert, cut into b flat bands
    const t = Math.min(1, Math.max(0, ndl * 0.5 + 0.5));
    const q = Math.min(b - 1, Math.floor(t * b)) / (b - 1);
    k = o.ambient + (1.1 - o.ambient) * q;
    // cool shadows, warm light: the oldest trick in the pixel artist's book
    const src = q < 0.5 ? COOL : WARM;
    const amt = q < 0.5 ? 1 - 2 * q : 2 * q - 1;
    for (let c = 0; c < 3; c++) tintBuf[c] = 1 + (src[c] - 1) * amt;
    tint = tintBuf;
  } else {
    const wrap = Math.max(0, (ndl + 0.35) / 1.35);
    const rim = Math.pow(1 - Math.max(0, nor[i * 3 + 2]), 3) * 0.22;
    k = o.ambient + (1.05 - o.ambient) * wrap + rim;
    tint = NO_TINT;
  }
  for (let c = 0; c < 3; c++) out[c] = alb[i * 3 + c] * k * tint[c] + (emis ? emis[i * 3 + c] : 0);
}

function encodeNormal(o: ShadeOptions, nx: number, ny: number, nz: number, out: Uint8Array, p: number, a = 255) {
  out[p] = Math.round((nx * 0.5 + 0.5) * 255);
  out[p + 1] = Math.round(((o.normalY === 'up' ? ny : -ny) * 0.5 + 0.5) * 255);
  out[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
  out[p + 3] = a;
}

/** shade every pixel of a G-buffer at its own resolution (no outline yet) → float RGBA (sRGB 0…255) */
function shadeBuffer(gb: GBuffer, o: ShadeOptions): Float32Array {
  const L = normalize(o.light);
  const n = gb.w * gb.h;
  const rgba = new Float32Array(n * 4);
  const a: number[] = [0, 0, 0];
  const b: number[] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const opaque = gb.mat[i] >= 0;
    const ta = gb.tAlpha[i];
    if (!opaque && ta <= 0) continue;
    if (opaque) lightPixel(o, L, gb.albedo, gb.normal, i, gb.emissive, a);
    else a[0] = a[1] = a[2] = 0;
    if (ta > 0) {
      lightPixel(o, L, gb.tAlbedo, gb.tNormal, i, null, b);
      for (let c = 0; c < 3; c++) a[c] = opaque ? a[c] * (1 - ta) + b[c] * ta : b[c];
    }
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = linToSrgb(a[c]);
    rgba[i * 4 + 3] = opaque ? 255 : Math.round(ta * 255);
  }
  return rgba;
}

export function shadeFrame(gb: GBuffer, o: ShadeOptions): Frame {
  return o.look === 'pixel' ? shadePixelArt(gb, o) : shadeHD(gb, o);
}

// ───────────────────────────────────────────────────────────── pixel ──
function shadePixelArt(gb: GBuffer, o: ShadeOptions): Frame {
  const { w, h } = gb;
  const n = w * h;
  const f = shadeBuffer(gb, o);
  const color = new Uint8Array(n * 4);
  for (let i = 0; i < n * 4; i++) color[i] = f[i];
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && gb.depth[y * w + x] > -Infinity;
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // inner lines: a pixel whose neighbour is clearly in front of it gets darkened
  if (o.innerLines > 0) {
    const mark = new Uint8Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (!solid(x, y)) continue;
        for (const [dx, dy] of N4) {
          if (!solid(x + dx, y + dy)) continue;
          if (gb.depth[(y + dy) * w + x + dx] - gb.depth[p] > o.innerLines) { mark[p] = 1; break; }
        }
      }
    for (let p = 0; p < n; p++) if (mark[p]) for (let c = 0; c < 3; c++) color[p * 4 + c] = Math.round(color[p * 4 + c] * 0.55);
  }

  const normal = new Uint8Array(n * 4);
  const depth = new Uint8Array(n * 4);
  for (let p = 0; p < n; p++) {
    if (color[p * 4 + 3] === 0) continue;
    const opaque = gb.mat[p] >= 0;
    const nb = opaque ? gb.normal : gb.tNormal;
    encodeNormal(o, nb[p * 3], nb[p * 3 + 1], nb[p * 3 + 2], normal, p * 4);
    writeDepth(o, opaque ? gb.depth[p] : gb.tDepth[p], depth, p * 4);
  }

  // outer outline, one pixel wide, never on top of the sprite itself
  if (o.outline !== 'none') {
    const add: [number, number[]][] = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (color[p * 4 + 3] !== 0) continue;
        let k = 0;
        const sum = [0, 0, 0];
        let d = -Infinity;
        for (const [dx, dy] of N4) {
          const qx = x + dx, qy = y + dy;
          if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
          const q = qy * w + qx;
          if (color[q * 4 + 3] < 128) continue;
          for (let c = 0; c < 3; c++) sum[c] += color[q * 4 + c];
          d = Math.max(d, gb.depth[q]);
          k++;
        }
        if (!k) continue;
        add.push([p, o.outline === 'black' ? OUTLINE_BLACK : sum.map((s) => Math.round((s / k) * 0.3 + 8))]);
        writeDepth(o, d, depth, p * 4);
        encodeNormal(o, 0, 0, 1, normal, p * 4);
      }
    for (const [p, c] of add) {
      color[p * 4] = c[0]; color[p * 4 + 1] = c[1]; color[p * 4 + 2] = c[2]; color[p * 4 + 3] = 255;
    }
  }
  return { w, h, color, normal, depth };
}

function writeDepth(o: ShadeOptions, d: number, out: Uint8Array, p: number) {
  const v = d === -Infinity ? 0 : Math.max(1, Math.min(255, Math.round(128 + (d / o.depthRange) * 127)));
  out[p] = out[p + 1] = out[p + 2] = v;
  out[p + 3] = 255;
}

// ──────────────────────────────────────────────────────────────── hd ──
function shadeHD(gb: GBuffer, o: ShadeOptions): Frame {
  const s = Math.max(1, o.aa | 0);
  const W = gb.w, H = gb.h;
  const w = Math.floor(W / s), h = Math.floor(H / s);
  const f = shadeBuffer(gb, o);

  // outline: dilate the silhouette by outlineWidth output pixels (in supersampled pixels)
  if (o.outline !== 'none' && o.outlineWidth > 0) {
    const r = o.outlineWidth * s;
    const r2 = r * r;
    const alpha = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) alpha[i] = f[i * 4 + 3];
    const oc = new Float32Array(W * H * 3);
    const near = new Float32Array(W * H);
    // cheap square dilation first (separable), so the disk search only runs next to the sprite
    const rowMax = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (alpha[y * W + x] >= 128) for (let k = Math.max(0, x - r); k <= Math.min(W - 1, x + r); k++) rowMax[y * W + k] = 1;
    const box = new Uint8Array(W * H);
    for (let x = 0; x < W; x++)
      for (let y = 0; y < H; y++)
        if (rowMax[y * W + x]) for (let k = Math.max(0, y - r); k <= Math.min(H - 1, y + r); k++) box[k * W + x] = 1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (alpha[p] >= 128 || !box[p]) continue;
        let found = -1;
        let best = Infinity;
        for (let dy = -r; dy <= r && best > 0; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const d2 = dx * dx + dy * dy;
            if (d2 > r2 || d2 >= best) continue;
            const qx = x + dx, qy = y + dy;
            if (qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
            const q = qy * W + qx;
            if (alpha[q] >= 128) { best = d2; found = q; }
          }
        if (found < 0) continue;
        near[p] = 1;
        for (let c = 0; c < 3; c++) oc[p * 3 + c] = o.outline === 'black' ? OUTLINE_BLACK[c] : f[found * 4 + c] * 0.3 + 8;
      }
    for (let p = 0; p < W * H; p++) {
      if (!near[p]) continue;
      // outline goes behind anything semi-transparent already there
      const a0 = f[p * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) f[p * 4 + c] = f[p * 4 + c] * a0 + oc[p * 3 + c] * (1 - a0);
      f[p * 4 + 3] = 255;
    }
  }

  const n = w * h;
  const color = new Uint8Array(n * 4);
  const normal = new Uint8Array(n * 4);
  const depth = new Uint8Array(n * 4);
  const ss = s * s;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, nx = 0, ny = 0, nz = 0, cov = 0, d = -Infinity;
      for (let sy = 0; sy < s; sy++)
        for (let sx = 0; sx < s; sx++) {
          const q = (y * s + sy) * W + x * s + sx;
          const qa = f[q * 4 + 3] / 255;
          r += f[q * 4] * qa; g += f[q * 4 + 1] * qa; b += f[q * 4 + 2] * qa; a += qa;
          if (gb.mat[q] >= 0) {
            nx += gb.normal[q * 3]; ny += gb.normal[q * 3 + 1]; nz += gb.normal[q * 3 + 2];
            cov++;
            d = Math.max(d, gb.depth[q]);
          }
        }
      const p = (y * w + x) * 4;
      if (a <= 0) continue;
      color[p] = Math.round(r / a); color[p + 1] = Math.round(g / a); color[p + 2] = Math.round(b / a);
      color[p + 3] = Math.round((a / ss) * 255);
      if (cov) {
        const len = Math.hypot(nx, ny, nz) || 1;
        encodeNormal(o, nx / len, ny / len, nz / len, normal, p, color[p + 3]);
        writeDepth(o, d, depth, p);
        depth[p + 3] = color[p + 3];
      } else {
        encodeNormal(o, 0, 0, 1, normal, p, color[p + 3]);
      }
    }
  return { w, h, color, normal, depth };
}

function normalize(v: number[]): number[] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
