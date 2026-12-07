/**
 * A tiny software rasterizer. Low-poly characters at sprite sizes are a few thousand triangles
 * into a few thousand pixels, so the CPU is plenty fast, and it buys us three things a GPU path
 * wouldn't: identical output in Node and the browser (no WebGL in the CLI), bit-for-bit
 * reproducible sprites, and a G-buffer (normal + depth per pixel) for free.
 *
 * It writes a G-buffer, not colours: shading (pixel art or HD) is a separate pass in shade.ts.
 */
import type { MaterialDef, Texture } from '../bc';
import type { PosedPrimitive } from './skin';
import { applyView, type ViewTransform } from './views';

/** sRGB byte → linear float */
export const SRGB_TO_LIN = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});
const LIN_STEPS = 8192;
const LIN_TO_SRGB = new Uint8Array(LIN_STEPS + 1).map((_, i) => {
  const x = i / LIN_STEPS;
  const c = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(c * 255);
});
/** linear float → sRGB byte (table lookup: this runs for every pixel of every frame) */
export function linToSrgb(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 255 : LIN_TO_SRGB[(x * LIN_STEPS + 0.5) | 0];
}
export function hexToLin(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', ''), 16);
  return [SRGB_TO_LIN[(n >> 16) & 255], SRGB_TO_LIN[(n >> 8) & 255], SRGB_TO_LIN[n & 255]];
}

export interface GBuffer {
  w: number;
  h: number;
  /** view-space depth (bigger = closer), −Infinity where empty */
  depth: Float32Array;
  /** linear albedo, 3 per pixel */
  albedo: Float32Array;
  /** view-space normal, 3 per pixel */
  normal: Float32Array;
  /** linear emissive, 3 per pixel */
  emissive: Float32Array;
  /** material index, −1 where empty */
  mat: Int32Array;
  /** nearest transparent surface in front of the opaque one (glass), if any */
  tAlpha: Float32Array;
  tAlbedo: Float32Array;
  tNormal: Float32Array;
  tDepth: Float32Array;
}

export function newGBuffer(w: number, h: number): GBuffer {
  const n = w * h;
  return {
    w, h,
    depth: new Float32Array(n).fill(-Infinity),
    albedo: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    emissive: new Float32Array(n * 3),
    mat: new Int32Array(n).fill(-1),
    tAlpha: new Float32Array(n),
    tAlbedo: new Float32Array(n * 3),
    tNormal: new Float32Array(n * 3),
    tDepth: new Float32Array(n).fill(-Infinity),
  };
}

/** a material ready for the rasterizer */
export interface RMaterial {
  index: number;
  color: [number, number, number];
  emissive: [number, number, number];
  alpha: number;
  texture?: Texture;
  /** nearest-neighbour texture sampling (pixel-art face, crisp patterns) */
  nearest: boolean;
  /** clamp v instead of repeating it (the face wraps around the head in u only) */
  clampV: boolean;
}

export function prepareMaterials(materials: Record<string, MaterialDef>, faceTexture: Texture, smoothPatterns: boolean): Map<string, RMaterial> {
  const out = new Map<string, RMaterial>();
  let i = 0;
  for (const [key, m] of Object.entries(materials)) {
    const face = !!m.textured;
    out.set(key, {
      index: i++,
      color: hexToLin(m.color),
      emissive: m.emissive ? hexToLin(m.emissive) : [0, 0, 0],
      alpha: m.alpha ?? 1,
      texture: face ? faceTexture : m.texture,
      nearest: face || !smoothPatterns,
      clampV: face,
    });
  }
  return out;
}

function sample(m: RMaterial, u: number, v: number, out: Float32Array, o: number): void {
  const t = m.texture!;
  const W = t.width, H = t.height;
  const vv = m.clampV ? Math.min(1, Math.max(0, v)) : v - Math.floor(v);
  const uu = u - Math.floor(u);
  if (m.nearest) {
    const x = Math.min(W - 1, Math.floor(uu * W));
    const y = Math.min(H - 1, Math.floor(vv * H));
    const p = (y * W + x) * 4;
    out[o] = SRGB_TO_LIN[t.rgba[p]] * m.color[0];
    out[o + 1] = SRGB_TO_LIN[t.rgba[p + 1]] * m.color[1];
    out[o + 2] = SRGB_TO_LIN[t.rgba[p + 2]] * m.color[2];
    return;
  }
  // bilinear, repeating
  const fx = uu * W - 0.5, fy = vv * H - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W;
  const ya = m.clampV ? Math.min(H - 1, Math.max(0, y0)) : ((y0 % H) + H) % H;
  const yb = m.clampV ? Math.min(H - 1, Math.max(0, y0 + 1)) : (ya + 1) % H;
  const r = t.rgba;
  for (let c = 0; c < 3; c++) {
    const top = SRGB_TO_LIN[r[(ya * W + xa) * 4 + c]] * (1 - tx) + SRGB_TO_LIN[r[(ya * W + xb) * 4 + c]] * tx;
    const bot = SRGB_TO_LIN[r[(yb * W + xa) * 4 + c]] * (1 - tx) + SRGB_TO_LIN[r[(yb * W + xb) * 4 + c]] * tx;
    out[o + c] = (top * (1 - ty) + bot * ty) * m.color[c];
  }
}

/** where the frame sits: pixel = pivot + view·scale (image y grows downward) */
export interface Placement {
  pivotX: number;
  pivotY: number;
  /** pixels per metre */
  scale: number;
}

const tmpAlb = new Float32Array(3);

export function rasterize(gb: GBuffer, prims: PosedPrimitive[], mats: Map<string, RMaterial>, view: ViewTransform, pl: Placement): void {
  // opaque first, then transparent surfaces (which never write the opaque depth)
  const isClear = (p: PosedPrimitive) => (mats.get(p.material)?.alpha ?? 1) < 1;
  const order = [...prims.filter((p) => !isClear(p)), ...prims.filter(isClear)];
  const v = new Float64Array(3);
  for (const prim of order) {
    const mat = mats.get(prim.material);
    if (!mat) continue;
    const transparent = mat.alpha < 1;
    const n = prim.positions.length / 3;
    const sx = new Float64Array(n), sy = new Float64Array(n), sd = new Float64Array(n);
    const vn = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      applyView(view, prim.positions[i * 3], prim.positions[i * 3 + 1], prim.positions[i * 3 + 2], v);
      sx[i] = pl.pivotX + v[0] * pl.scale;
      sy[i] = pl.pivotY - v[1] * pl.scale;
      sd[i] = v[2];
      applyView(view, prim.normals[i * 3], prim.normals[i * 3 + 1], prim.normals[i * 3 + 2], vn, i * 3);
    }
    const idx = prim.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sy[b] - sy[a]) * (sx[c] - sx[a]);
      if (Math.abs(area) < 1e-12) continue;
      const minX = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c])));
      const maxX = Math.min(gb.w - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
      const minY = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c])));
      const maxY = Math.min(gb.h - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
      if (minX > maxX || minY > maxY) continue;
      const inv = 1 / area;
      // barycentrics are linear in x and y: w = A·x + B·y + C (sign-agnostic: we draw both
      // windings, the z-buffer sorts it out)
      const A0 = -(sy[c] - sy[b]) * inv, B0 = (sx[c] - sx[b]) * inv, C0 = (sx[b] * sy[c] - sy[b] * sx[c]) * inv;
      const A1 = -(sy[a] - sy[c]) * inv, B1 = (sx[a] - sx[c]) * inv, C1 = (sx[c] * sy[a] - sy[c] * sx[a]) * inv;
      for (let y = minY; y <= maxY; y++) {
        const py = y + 0.5;
        const r0 = B0 * py + C0, r1 = B1 * py + C1;
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5;
          const w0 = A0 * px + r0;
          if (w0 < 0) continue;
          const w1 = A1 * px + r1;
          if (w1 < 0) continue;
          const w2 = 1 - w0 - w1;
          if (w2 < 0) continue;
          const d = w0 * sd[a] + w1 * sd[b] + w2 * sd[c];
          const p = y * gb.w + x;
          if (d <= gb.depth[p]) continue;
          if (transparent && d <= gb.tDepth[p]) continue;
          let nx = w0 * vn[a * 3] + w1 * vn[b * 3] + w2 * vn[c * 3];
          let ny = w0 * vn[a * 3 + 1] + w1 * vn[b * 3 + 1] + w2 * vn[c * 3 + 1];
          let nz = w0 * vn[a * 3 + 2] + w1 * vn[b * 3 + 2] + w2 * vn[c * 3 + 2];
          // the inside of an open garment: light it like the side we're looking at
          if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
          const len = Math.hypot(nx, ny, nz) || 1;
          if (mat.texture) {
            const u = w0 * prim.uvs[a * 2] + w1 * prim.uvs[b * 2] + w2 * prim.uvs[c * 2];
            const vv = w0 * prim.uvs[a * 2 + 1] + w1 * prim.uvs[b * 2 + 1] + w2 * prim.uvs[c * 2 + 1];
            sample(mat, u, vv, tmpAlb, 0);
          } else {
            tmpAlb[0] = mat.color[0]; tmpAlb[1] = mat.color[1]; tmpAlb[2] = mat.color[2];
          }
          if (transparent) {
            gb.tDepth[p] = d;
            gb.tAlpha[p] = mat.alpha;
            gb.tAlbedo.set(tmpAlb, p * 3);
            gb.tNormal[p * 3] = nx / len; gb.tNormal[p * 3 + 1] = ny / len; gb.tNormal[p * 3 + 2] = nz / len;
          } else {
            gb.depth[p] = d;
            gb.mat[p] = mat.index;
            gb.albedo.set(tmpAlb, p * 3);
            gb.normal[p * 3] = nx / len; gb.normal[p * 3 + 1] = ny / len; gb.normal[p * 3 + 2] = nz / len;
            gb.emissive[p * 3] = mat.emissive[0]; gb.emissive[p * 3 + 1] = mat.emissive[1]; gb.emissive[p * 3 + 2] = mat.emissive[2];
            // an opaque surface in front of a transparent one hides it
            if (gb.tDepth[p] <= d) { gb.tDepth[p] = -Infinity; gb.tAlpha[p] = 0; }
          }
        }
      }
    }
  }
}
