/**
 * Linear-blend skinning on the CPU: a character's rest mesh + a Pose → posed positions and normals.
 *
 * BadCharacters' rig is simple on purpose: every bone's rest rotation is identity and its rest
 * position is stored in world space, so a bone's inverse bind matrix is just "subtract its rest
 * position". A vertex therefore lands at
 *
 *     Σ weight_j · (bonePos_j + boneRot_j · (vertex − restPos_j))
 *
 * where bonePos / boneRot come from the 3D core's own forward kinematics (worldPose), so the
 * sprites move exactly like the exported GLB.
 */
import { worldPose, type Character, type Pose, type Quat, type V3 } from '../bc';

export interface PosedPrimitive {
  material: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** rotate v by unit quaternion q = [x, y, z, w] */
function rot(q: Quat, x: number, y: number, z: number): V3 {
  const [qx, qy, qz, qw] = q;
  // t = 2 · cross(q.xyz, v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
}

export function skinCharacter(ch: Character, pose: Pose): PosedPrimitive[] {
  const sk = ch.skeleton;
  const { pos, rot: brot } = worldPose(sk, pose);
  const rest = sk.bones.map((b) => b.world);
  return ch.primitives.map((prim) => {
    const m = prim.mesh;
    const n = m.positions.length / 3;
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const vx = m.positions[i * 3], vy = m.positions[i * 3 + 1], vz = m.positions[i * 3 + 2];
      const nx = m.normals[i * 3], ny = m.normals[i * 3 + 1], nz = m.normals[i * 3 + 2];
      let px = 0, py = 0, pz = 0, ox = 0, oy = 0, oz = 0, wsum = 0;
      for (let k = 0; k < 4; k++) {
        const w = m.weights[i * 4 + k];
        if (!w) continue;
        const j = m.joints[i * 4 + k];
        const r0 = rest[j];
        const q = brot[j];
        const p = rot(q, vx - r0[0], vy - r0[1], vz - r0[2]);
        px += w * (pos[j][0] + p[0]);
        py += w * (pos[j][1] + p[1]);
        pz += w * (pos[j][2] + p[2]);
        const nn = rot(q, nx, ny, nz);
        ox += w * nn[0];
        oy += w * nn[1];
        oz += w * nn[2];
        wsum += w;
      }
      if (wsum === 0) {
        // unskinned vertex (shouldn't happen): leave it at rest
        px = vx; py = vy; pz = vz; ox = nx; oy = ny; oz = nz;
      } else if (Math.abs(wsum - 1) > 1e-4) {
        px /= wsum; py /= wsum; pz /= wsum;
      }
      const len = Math.hypot(ox, oy, oz) || 1;
      P[i * 3] = px; P[i * 3 + 1] = py; P[i * 3 + 2] = pz;
      N[i * 3] = ox / len; N[i * 3 + 1] = oy / len; N[i * 3 + 2] = oz / len;
    }
    return { material: prim.material, positions: P, normals: N, uvs: Float32Array.from(m.uvs), indices: Uint32Array.from(m.indices) };
  });
}
