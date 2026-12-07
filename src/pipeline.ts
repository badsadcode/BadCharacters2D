/**
 * The whole trip in one call: recipe → 3D character → sprite frames → sheet files.
 * Used by the CLI and the viewer; also the entry point for anyone scripting BadCharacters2D.
 */
import { generateCharacter, type Character, type CharacterRecipe } from './bc';
import { limitColors } from './render/palette';
import { withWeapon } from './render/weapon';
import { renderSprites, type SpriteOptions, type SpriteSet } from './render/sprites';
import { godotSpriteFrames } from './export/godot';
import { packSheet, sheetFiles, type MapKind, type Sheet, type SheetFile } from './export/sheet';

export interface SheetOptions extends SpriteOptions {
  /** pixel look: limit the whole set to this many colours (0 = unlimited) */
  colors?: number;
  /** hold hand props (staff, bow, cutlass…) as in the 3D viewer (default true) */
  props?: boolean;
  /** draw the recipe's BadGun weapon in the right hand (default true) */
  weapon?: boolean;
  /** which maps to write */
  maps?: MapKind[];
  /** also write a Godot 4 SpriteFrames .tres */
  godot?: boolean;
  /** largest page, pixels */
  maxSize?: number;
}

/** the 3D character the sprites are made from: hand props and the BadGun weapon on, unless asked otherwise */
export function characterFor(rc: CharacterRecipe, props = true, weapon = true): Character {
  const recipe: CharacterRecipe = { ...rc, mesh: { ...rc.mesh, exportProps: props } };
  // no weapon wanted: drop it from the recipe, so the outfit's own hand prop comes back as in the 3D app
  if (!weapon) delete recipe.weapon;
  const ch = generateCharacter(recipe);
  return weapon ? withWeapon(ch) : ch;
}

export function makeSprites(rc: CharacterRecipe, o: SheetOptions): SpriteSet {
  const set = renderSprites(characterFor(rc, o.props ?? true, o.weapon ?? true), o);
  if (o.colors && o.shade.look === 'pixel') limitColors(set, o.colors);
  return set;
}

export function makeSheet(rc: CharacterRecipe, o: SheetOptions, base: string): { sheet: Sheet; files: SheetFile[] } {
  const sheet = packSheet(makeSprites(rc, o), o.maxSize ?? 4096);
  const files = sheetFiles(sheet, base, o.maps ?? ['color', 'normal']);
  if (o.godot) files.push({ name: `${base}.tres`, data: godotSpriteFrames(sheet, base) });
  return { sheet, files };
}
