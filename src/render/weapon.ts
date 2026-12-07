/**
 * BadGun weapons in the sprites.
 *
 * The 3D core builds a character's weapon as a separate GLB and, when exporting, parents it rigidly
 * under the RightHand bone with handWeaponFrame() (export/gltf.ts). We do the same thing in mesh
 * form: read the GLB with the core's own glTF reader, bake every part into the character's rest
 * pose through that same hand frame, and weight it 100 % to RightHand. The result is a few more
 * ordinary skinned primitives, so skinning, every view and both looks handle guns unchanged, and
 * the weapon clips the core rebuilt for this exact gun (RifleAim, RifleReady…) line up with it.
 */
import {
  dir3, handWeaponFrame, meshInstances, mul4, normalMatrix, parseGlb, point, readAccessor, trs,
  type Character, type Gltf, type MaterialDef, type Primitive, type Texture,
} from '../bc';
import { decodePng } from '../export/png';
import { linToSrgb } from './raster';

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((c) => linToSrgb(c).toString(16).padStart(2, '0')).join('');

/** glTF material → BadCharacters MaterialDef (colour factors are linear in glTF, sRGB hex here) */
function material(g: Gltf, index: number | undefined, textures: Map<number, Texture>): { def: MaterialDef; texCoord: number } {
  const m = index === undefined ? {} : g.json.materials?.[index] ?? {};
  const pbr = m.pbrMetallicRoughness ?? {};
  const f: number[] = pbr.baseColorFactor ?? [1, 1, 1, 1];
  const def: MaterialDef = {
    name: `Weapon_${m.name ?? index ?? 'default'}`,
    color: hex(f[0], f[1], f[2]),
    metallic: pbr.metallicFactor ?? 1,
    roughness: pbr.roughnessFactor ?? 1,
    ...(f[3] < 1 ? { alpha: f[3] } : {}),
  };
  if (m.emissiveFactor && m.emissiveFactor.some((c: number) => c > 0)) {
    // emissive strength can push past 1: a glowing sight is just "fully lit" in a sprite
    const e = m.emissiveFactor as number[];
    def.emissive = hex(Math.min(1, e[0]), Math.min(1, e[1]), Math.min(1, e[2]));
  }
  let texCoord = 0;
  const bt = pbr.baseColorTexture;
  if (bt) {
    texCoord = bt.texCoord ?? 0;
    const src = g.json.textures?.[bt.index]?.source;
    if (src !== undefined) {
      if (!textures.has(src)) {
        const img = g.json.images[src];
        const bv = g.json.bufferViews[img.bufferView];
        const png = g.bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
        const d = decodePng(png);
        textures.set(src, { width: d.w, height: d.h, rgba: d.rgba });
      }
      def.texture = textures.get(src);
    }
  }
  return { def, texCoord };
}

/**
 * The character with its BadGun weapon added as skinned primitives on the right hand.
 * Returns the character unchanged when it has no weapon.
 */
export function withWeapon(ch: Character): Character {
  if (!ch.weapon) return ch;
  const sk = ch.skeleton;
  const hand = sk.index.RightHand;
  const fr = handWeaponFrame(sk, -1);
  const hw = sk.bones[hand].world;
  // weapon space → the character's rest pose: hand position + grip offset, then the grip rotation
  const attach = trs([hw[0] + fr.offset[0], hw[1] + fr.offset[1], hw[2] + fr.offset[2]], fr.rot);

  const g = parseGlb(ch.weapon.glb);
  const textures = new Map<number, Texture>();
  const materials: Record<string, MaterialDef> = { ...ch.materials };
  const primitives: Primitive[] = [...ch.primitives];
  const matKeys = new Map<string, string>();

  for (const inst of meshInstances(g)) {
    const M = mul4(attach, inst.world);
    const N = normalMatrix(M);
    for (const p of g.json.meshes[inst.mesh].primitives) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION === undefined) continue; // triangles only
      const { def, texCoord } = material(g, p.material, textures);
      const key = `weapon.${p.material ?? 'default'}.${texCoord}`;
      if (!matKeys.has(key)) { matKeys.set(key, key); materials[key] = def; }

      const pos = readAccessor(g, p.attributes.POSITION);
      const nor = p.attributes.NORMAL !== undefined ? readAccessor(g, p.attributes.NORMAL) : null;
      const uvA = p.attributes[`TEXCOORD_${texCoord}`];
      const uv = uvA !== undefined ? readAccessor(g, uvA) : null;
      const n = pos.count;
      const mesh = { positions: [] as number[], normals: [] as number[], uvs: [] as number[], joints: [] as number[], weights: [] as number[], indices: [] as number[] };
      for (let i = 0; i < n; i++) {
        mesh.positions.push(...point(M, pos.data, i * 3));
        mesh.normals.push(...(nor ? dir3(N, nor.data, i * 3) : [0, 1, 0]));
        mesh.uvs.push(uv ? uv.data[i * 2] : 0, uv ? uv.data[i * 2 + 1] : 0);
        mesh.joints.push(hand, 0, 0, 0);
        mesh.weights.push(1, 0, 0, 0);
      }
      if (p.indices !== undefined) mesh.indices = Array.from(readAccessor(g, p.indices).data);
      else mesh.indices = Array.from({ length: n }, (_, i) => i);
      primitives.push({ material: key, mesh, group: 'weapon' });
    }
  }
  return { ...ch, primitives, materials };
}
