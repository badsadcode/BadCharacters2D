import { describe, expect, it } from 'vitest';
import { factionMember, handWeaponFrame, randomRecipe, worldPose, type Quat, type V3 } from '../src/bc';
import { characterFor, makeSprites } from '../src/pipeline';
import { skinCharacter } from '../src/render/skin';
import { DEFAULT_SHADE } from '../src/render/shade';
import { DEFAULT_SPRITES } from '../src/render/sprites';

function rot(q: Quat, v: V3): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

const marine = factionMember(4, 'usmc_modern', 'stylized');

describe('BadGun weapons', () => {
  it('a faction rifleman gets his gun as extra primitives, all riding the right hand', () => {
    const plain = characterFor(marine, true, false);
    const armed = characterFor(marine);
    const gun = armed.primitives.filter((p) => p.group === 'weapon');
    expect(armed.weapon).toBeDefined();
    expect(gun.length).toBeGreaterThan(3);
    expect(armed.primitives.length).toBe(plain.primitives.length + gun.length);
    const hand = armed.skeleton.index.RightHand;
    for (const p of gun) for (let i = 0; i < p.mesh.joints.length; i += 4) {
      expect(p.mesh.joints[i]).toBe(hand);
      expect(p.mesh.weights[i]).toBe(1);
    }
  });

  it('no weapon asked for: no weapon drawn', () => {
    expect(characterFor(marine, true, false).primitives.some((p) => p.group === 'weapon')).toBe(false);
  });

  it('aiming, the left palm is on the gun (skinned weapon, the core\'s aim clip)', () => {
    for (const [f, seed] of [['usmc_modern', 4], ['vc', 1], ['ww2_us', 2]] as const) {
      const ch = characterFor(factionMember(seed, f, 'stylized'));
      const sk = ch.skeleton;
      const pose = ch.clips.find((c) => c.name === 'RifleAim')!.sample(0.5);
      const gun = skinCharacter(ch, pose).filter((_, i) => ch.primitives[i].group === 'weapon');
      const { pos, rot: r } = worldPose(sk, pose);
      // the core puts the palm (80 % of the hand frame offset), not the wrist, on the handguard
      const off = handWeaponFrame(sk, 1).offset.map((x) => x * 0.8) as V3;
      const o = rot(r[sk.index.LeftHand], off);
      const L = pos[sk.index.LeftHand];
      const palm = [L[0] + o[0], L[1] + o[1], L[2] + o[2]];
      let best = Infinity;
      for (const p of gun) for (let i = 0; i < p.positions.length; i += 3) best = Math.min(best, Math.hypot(p.positions[i] - palm[0], p.positions[i + 1] - palm[1], p.positions[i + 2] - palm[2]));
      expect(best, `${f}: palm to nearest gun vertex`).toBeLessThan(0.05);
    }
  });

  it('anyone can be handed a gun, and it shows up in the sprites', () => {
    const rc = randomRecipe(42, 'stylized', 'explorer');
    const opts = { ...DEFAULT_SPRITES, view: 'side' as const, clips: ['Idle'], fps: 1, heightPx: 96, shade: { ...DEFAULT_SHADE, look: 'pixel' as const } };
    const count = (r: typeof rc) => {
      const s = makeSprites(r, { ...opts, clips: [r.weapon ? 'RifleAim' : 'Idle'] });
      const f = s.animations[0].frames[0];
      let n = 0;
      for (let p = 3; p < f.color.length; p += 4) if (f.color[p]) n++;
      return { n, w: s.cell.w };
    };
    const armed = count({ ...rc, weapon: { archetype: 'rifle', style: 'modern', seed: 7 } });
    const bare = count(rc);
    // a levelled rifle sticks out in front: a wider cell and more pixels
    expect(armed.w).toBeGreaterThan(bare.w);
    expect(armed.n).toBeGreaterThan(bare.n);
  });
});
