/**
 * BadCharacters2D from the command line.
 *
 *   npm run cli -- sheet [options]      one character → sprite sheet(s) + JSON (+ normal/depth maps, Godot .tres)
 *   npm run cli -- batch [options]      many characters (a faction, a crowd) → one sheet each + manifest.json
 *   npm run cli -- clips                list every animation clip, by category
 *
 * Who (sheet and batch):
 *   --style stylized   --theme explorer   --race human   --seed 42
 *   --faction pirates [--role captain]   (a BadCharacters faction instead of a theme)
 *   --recipe my.badchar.json             (a recipe saved from the BadCharacters app)
 *   --weapon rifle [--weapon-style modern] [--weapon-seed 7]   (a BadGun weapon in anyone's hands:
 *                                        rifle, smg, shotgun, sniper, lmg, pistol, crossbow)
 *   --no-weapon                          (leave a faction member's gun out)
 *
 * How it looks:
 *   --view side|iso|topdown   --dirs S,E,N,W (override the view's directions)   --elevation 30
 *   --look pixel|hd           --height-px 48 (pixels for a 1.8 m human)
 *   --clips Idle,Walk,Run     --fps 12      --cell 64x64 (fixed cell; default: tight)
 *   --outline dark|black|none --outline-width 2 (hd)   --bands 3 (pixel)   --colors 16 (pixel palette limit)
 *   --inner-lines 0.12 (pixel, metres; 0 = off)   --aa 4 (hd supersampling)   --no-props
 *   --no-face-detail          (pixel: plain texture sampling; by default small eyes and mouths are kept)
 *
 * Output:
 *   --out out/sprites   --maps color,normal,depth   --normal-y up|down   --godot   --max-size 4096
 *
 * batch only:  --count 10  (member i uses seed + i·101, like BadCharacters' batch)
 *              --styles a,b  --races a,b  (picked per member)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FACTIONS, randomRecipe, RACES, Rng, STYLES, THEMES, WEAPON_ARCHETYPES, WEAPON_STYLES, factionMember, generateCharacter, clipCategory, type CharacterRecipe, type RaceId, type StyleId, type WeaponArchetype } from '../src/bc';
import { makeSheet, type SheetOptions } from '../src/pipeline';
import { DEFAULT_SHADE, type Look, type OutlineMode } from '../src/render/shade';
import { DEFAULT_SPRITES } from '../src/render/sprites';
import { parseDirs, VIEWS, type ViewId } from '../src/render/views';
import type { MapKind } from '../src/export/sheet';

const [cmd = 'help', ...args] = process.argv.slice(2);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function options(argv: string[]) {
  const o: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { o[k] = next; i++; } else o[k] = true;
  }
  return o;
}
type Opts = ReturnType<typeof options>;
const str = (o: Opts, k: string, d: string) => (typeof o[k] === 'string' ? (o[k] as string) : d);
const num = (o: Opts, k: string, d: number) => {
  if (typeof o[k] !== 'string') return d;
  const n = Number(o[k]);
  if (!Number.isFinite(n)) fail(`--${k} wants a number, got "${o[k]}"`);
  return n;
};
const list = (v: string | true | undefined) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}
function oneOf<T extends string>(v: string, allowed: readonly T[] | Record<T, unknown>, what: string): T {
  const keys = (Array.isArray(allowed) ? allowed : Object.keys(allowed)) as T[];
  if (!keys.includes(v as T)) fail(`unknown ${what} "${v}" (try: ${keys.join(', ')})`);
  return v as T;
}

function sheetOptions(o: Opts): SheetOptions {
  const look = oneOf<Look>(str(o, 'look', 'pixel'), ['pixel', 'hd'], 'look');
  const view = oneOf<ViewId>(str(o, 'view', 'side'), VIEWS, 'view');
  let cell: [number, number] | undefined;
  if (typeof o.cell === 'string') {
    const m = /^(\d+)x(\d+)$/.exec(o.cell);
    if (!m) fail('--cell wants WxH, e.g. 64x64');
    cell = [+m[1], +m[2]];
  }
  let dirs;
  try { dirs = typeof o.dirs === 'string' ? parseDirs(o.dirs) : undefined; } catch (e) { fail((e as Error).message); }
  const maps = (list(o.maps).length ? list(o.maps) : ['color', 'normal']).map((m) => oneOf<MapKind>(m, ['color', 'normal', 'depth'], 'map'));
  return {
    ...DEFAULT_SPRITES,
    view,
    dirs,
    elevation: typeof o.elevation === 'string' ? num(o, 'elevation', 0) : undefined,
    clips: list(o.clips).length ? list(o.clips) : DEFAULT_SPRITES.clips,
    fps: num(o, 'fps', look === 'hd' ? 15 : 10),
    heightPx: num(o, 'height-px', look === 'hd' ? 160 : 48),
    cell,
    colors: num(o, 'colors', 0),
    props: !o['no-props'],
    weapon: !o['no-weapon'],
    maps,
    godot: !!o.godot,
    maxSize: num(o, 'max-size', 4096),
    shade: {
      ...DEFAULT_SHADE,
      look,
      bands: num(o, 'bands', DEFAULT_SHADE.bands),
      outline: oneOf<OutlineMode>(str(o, 'outline', DEFAULT_SHADE.outline), ['dark', 'black', 'none'], 'outline'),
      outlineWidth: num(o, 'outline-width', look === 'hd' ? 2 : 1),
      innerLines: num(o, 'inner-lines', look === 'pixel' ? DEFAULT_SHADE.innerLines : 0),
      aa: num(o, 'aa', DEFAULT_SHADE.aa),
      faceDetail: !o['no-face-detail'],
      normalY: oneOf<'up' | 'down'>(str(o, 'normal-y', 'up'), ['up', 'down'], 'normal-y'),
    },
  };
}

function recipeFor(o: Opts, seed: number, style: StyleId, race: RaceId): CharacterRecipe {
  let rc: CharacterRecipe;
  if (typeof o.recipe === 'string') rc = JSON.parse(readFileSync(o.recipe, 'utf8')) as CharacterRecipe;
  else if (typeof o.faction === 'string') {
    oneOf(o.faction, FACTIONS, 'faction');
    rc = factionMember(seed, o.faction, style, race, typeof o.role === 'string' ? o.role : undefined);
  } else rc = randomRecipe(seed, style, oneOf(str(o, 'theme', 'casual'), THEMES, 'theme'), race);
  if (typeof o.weapon === 'string') {
    const archetype = oneOf<WeaponArchetype>(o.weapon, WEAPON_ARCHETYPES, 'weapon');
    const wstyle = oneOf(str(o, 'weapon-style', rc.weapon?.style ?? 'modern'), WEAPON_STYLES, 'weapon style');
    rc = { ...rc, weapon: { archetype, style: wstyle, seed: num(o, 'weapon-seed', seed) | 0 } };
  }
  return rc;
}

function write(dir: string, files: { name: string; data: Uint8Array | string }[]) {
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f.name), f.data);
}

function sheet(argv: string[]) {
  const o = options(argv);
  const so = sheetOptions(o);
  const style = oneOf<StyleId>(str(o, 'style', 'stylized'), STYLES, 'style');
  const race = oneOf<RaceId>(str(o, 'race', 'human'), RACES, 'race');
  const rc = recipeFor(o, num(o, 'seed', 1), style, race);
  const base = typeof o.name === 'string' ? o.name : `${slug(rc.name)}_${so.view}_${so.shade.look}`;
  const dir = str(o, 'out', 'out/sprites');
  const t = Date.now();
  let res;
  try { res = makeSheet(rc, so, base); } catch (e) { fail((e as Error).message); }
  write(dir, res.files);
  const s = res.sheet;
  console.log(`${rc.name}: ${s.set.animations.length} animations, ${s.frames.length} frames of ${s.set.cell.w}×${s.set.cell.h}, ${s.pages.length} page(s), ${Date.now() - t} ms`);
  for (const f of res.files) console.log(`  ${join(dir, f.name)}`);
}

function batch(argv: string[]) {
  const o = options(argv);
  const so = sheetOptions(o);
  const count = Math.max(1, num(o, 'count', 10) | 0);
  const seed0 = num(o, 'seed', 1) | 0;
  const dir = str(o, 'out', 'out/batch');
  const styles = (list(o.styles).length ? list(o.styles) : [str(o, 'style', 'stylized')]).map((s) => oneOf<StyleId>(s, STYLES, 'style'));
  const races = (list(o.races).length ? list(o.races) : [str(o, 'race', 'human')]).map((r) => oneOf<RaceId>(r, RACES, 'race'));
  const manifest: object[] = [];
  for (let i = 0; i < count; i++) {
    const seed = seed0 + i * 101;
    const r = new Rng(seed ^ 0x2d2d);
    const style = styles[Math.floor(r.next() * styles.length)];
    const race = races[Math.floor(r.next() * races.length)];
    const rc = recipeFor(o, seed, style, race);
    const base = `${String(i + 1).padStart(3, '0')}_${slug(rc.name)}`;
    const t = Date.now();
    let res;
    try { res = makeSheet(rc, so, base); } catch (e) { fail(`${rc.name}: ${(e as Error).message}`); }
    write(dir, res.files);
    if (o.recipes) writeFileSync(join(dir, `${base}.badchar.json`), JSON.stringify(rc, null, 2));
    const c = res.sheet.set.cell;
    manifest.push({ name: rc.name, seed, style, race, ...(rc.weapon && !o['no-weapon'] ? { weapon: rc.weapon } : {}), files: res.files.map((f) => f.name), cell: { w: c.w, h: c.h }, pivot: { x: c.pivotX, y: c.pivotY } });
    console.log(`${base}  ${style}/${race}  ${c.w}×${c.h}  ${Date.now() - t} ms`);
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ view: so.view, look: so.shade.look, heightPx: so.heightPx, clips: so.clips, characters: manifest }, null, 2));
  console.log(`${join(dir, 'manifest.json')}`);
}

function clips() {
  const ch = generateCharacter(randomRecipe(1, 'stylized', 'casual'));
  const by = new Map<string, string[]>();
  for (const c of ch.clips) {
    const k = clipCategory(c.name);
    by.set(k, [...(by.get(k) ?? []), `${c.name}${c.loop ? '' : '¹'}`]);
  }
  for (const [k, names] of by) console.log(`${k.padEnd(10)} ${names.join(' ')}`);
  console.log('\n¹ plays once (everything else loops)');
}

if (cmd === 'sheet') sheet(args);
else if (cmd === 'batch') batch(args);
else if (cmd === 'clips') clips();
else {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  console.log(src.slice(src.indexOf('/**') + 3, src.indexOf('*/')).replace(/^ \* ?/gm, ''));
}
