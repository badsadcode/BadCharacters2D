/**
 * The one door into BadCharacters (3D), vendored read-only as a git submodule in
 * vendor/BadCharacters. Everything this repo needs from the 3D generator is re-exported here,
 * so if a path or name changes upstream, this is the only file to fix.
 *
 * Rule: we never modify the submodule. If the 3D core is missing something, we build it on our
 * side of this door.
 */
export { generateCharacter } from '../vendor/BadCharacters/src/core/character';
export type { Character, MaterialDef, Primitive } from '../vendor/BadCharacters/src/core/character';
export { randomRecipe, STYLES, THEMES } from '../vendor/BadCharacters/src/core/recipe';
export type { CharacterRecipe, StyleId } from '../vendor/BadCharacters/src/core/recipe';
export { RACES } from '../vendor/BadCharacters/src/core/races';
export type { RaceId } from '../vendor/BadCharacters/src/core/races';
export { FACTIONS, factionMember } from '../vendor/BadCharacters/src/core/factions';
export { worldPose } from '../vendor/BadCharacters/src/core/anim';
export type { Clip, Pose } from '../vendor/BadCharacters/src/core/anim';
export type { Skeleton } from '../vendor/BadCharacters/src/core/skeleton';
export type { Texture } from '../vendor/BadCharacters/src/core/face';
export { clipCategory, CLIP_CATEGORIES } from '../vendor/BadCharacters/src/core/categories';
export { Rng } from '../vendor/BadCharacters/src/core/rng';
export type { V3, Quat } from '../vendor/BadCharacters/src/core/math';

// weapons: BadGun GLBs are read with the core's own glTF reader and attached with its hand frame
export { handWeaponFrame } from '../vendor/BadCharacters/src/core/hold';
export { dir3, meshInstances, mul4, normalMatrix, parseGlb, point, readAccessor, trs } from '../vendor/BadCharacters/src/rigger/glb';
export type { Gltf } from '../vendor/BadCharacters/src/rigger/glb';
export type { MeshData } from '../vendor/BadCharacters/src/core/loft';
export { WEAPON_ARCHETYPES, WEAPON_STYLES } from '../vendor/BadCharacters/src/weapons/badgun';
export type { WeaponArchetype, WeaponRecipe } from '../vendor/BadCharacters/src/weapons/badgun';
