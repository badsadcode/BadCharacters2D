/**
 * The BadCharacters2D studio page: pick a character and a camera, watch every direction animate,
 * download the sheets. All rendering happens in a worker (worker.ts) with the same pipeline as
 * the CLI, so what you see here is exactly what the files contain.
 */
import './style.css';
import { zipSync } from 'fflate';
import { CLIP_CATEGORIES, clipCategory, factionMember, FACTIONS, generateCharacter, RACES, randomRecipe, STYLES, THEMES, WEAPON_ARCHETYPES, WEAPON_STYLES, type CharacterRecipe, type RaceId, type StyleId, type WeaponArchetype } from '../bc';
import type { SheetOptions } from '../pipeline';
import type { MapKind, SheetFile } from '../export/sheet';
import { DEFAULT_SHADE, type Look } from '../render/shade';
import type { SpriteSet } from '../render/sprites';
import { ALL_DIRS, VIEWS, type DirName, type ViewId } from '../render/views';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ─────────────────────────────────────────────────────────── state ──
const state = {
  source: 'theme' as 'theme' | 'faction' | 'file',
  theme: 'explorer',
  faction: 'pirates',
  style: 'stylized' as StyleId,
  race: 'human' as RaceId,
  seed: 42,
  fileRecipe: null as CharacterRecipe | null,
  view: 'side' as ViewId,
  elevation: VIEWS.side.elevation,
  dirs: [...VIEWS.side.directions] as DirName[],
  look: 'pixel' as Look,
  height: { pixel: 48, hd: 160 } as Record<Look, number>,
  fps: { pixel: 10, hd: 15 } as Record<Look, number>,
  outline: 'dark' as 'dark' | 'black' | 'none',
  bands: 3,
  colors: 0,
  inner: true,
  faceDetail: true,
  outlineWidth: 2,
  props: true,
  /** 'recipe' = whatever the character comes with (a faction's gun, or nothing), 'none', or a BadGun archetype */
  weapon: 'recipe' as 'recipe' | 'none' | WeaponArchetype,
  weaponStyle: 'modern',
  weaponSeed: 7,
  clips: ['Idle', 'Walk', 'Run'],
  map: 'color' as MapKind,
  zoom: 4,
  anim: 'Walk',
  light: false,
};

// ───────────────────────────────────────────────────────── controls ──
function fill(sel: HTMLSelectElement, entries: [string, string][], value: string) {
  sel.innerHTML = entries.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
  sel.value = value;
}
fill($('theme'), Object.entries(THEMES).map(([k, t]) => [k, t.label]), state.theme);
fill($('faction'), Object.entries(FACTIONS).map(([k, f]) => [k, f.label]), state.faction);
fill($('style'), Object.entries(STYLES).map(([k, s]) => [k, s.label]), state.style);
fill($('race'), Object.entries(RACES).map(([k, r]) => [k, r.label]), state.race);

fill($('weapon'), [['recipe', 'as rolled (factions are armed)'], ['none', 'nothing'], ...WEAPON_ARCHETYPES.map((a): [string, string] => [a, a])], state.weapon);
fill($('wstyle'), WEAPON_STYLES.map((s) => [s, s]), state.weaponStyle);

// every clip, grouped like BadCharacters' animation browser; weapon clips only exist on armed
// characters, so a long gun and a pistol add theirs
const base = randomRecipe(1, 'stylized', 'casual');
const seen = new Set<string>();
const allClips = [
  base,
  { ...base, weapon: { archetype: 'rifle' as const, style: 'modern', seed: 1 } },
  { ...base, weapon: { archetype: 'pistol' as const, style: 'modern', seed: 1 } },
].flatMap((r) => generateCharacter(r).clips).filter((c) => !seen.has(c.name) && !!seen.add(c.name));
const clipSel = $<HTMLSelectElement>('clips');
clipSel.innerHTML = CLIP_CATEGORIES.map((c) => {
  const names = allClips.filter((x) => clipCategory(x.name) === c.id).map((x) => x.name);
  return names.length ? `<optgroup label="${c.icon} ${c.label}">${names.map((n) => `<option value="${n}">${n}</option>`).join('')}</optgroup>` : '';
}).join('');
const syncClips = () => {
  for (const o of clipSel.options) o.selected = state.clips.includes(o.value);
  $('clip-count').textContent = `${state.clips.length} picked`;
};
clipSel.addEventListener('change', () => {
  state.clips = [...clipSel.selectedOptions].map((o) => o.value);
  if (!state.clips.length) state.clips = ['Idle'];
  syncClips();
  schedule();
});

$('view').innerHTML = (Object.keys(VIEWS) as ViewId[]).map((v) => `<button class="chip" data-v="${v}">${VIEWS[v].label}</button>`).join('');
$('look').innerHTML = `<button class="chip" data-l="pixel">👾 Pixel art</button><button class="chip" data-l="hd">🖼 HD</button>`;
// directions laid out like a compass, as seen on screen (N = facing away, up the screen)
const compass: (DirName | '')[] = ['NW', 'N', 'NE', 'W', '', 'E', 'SW', 'S', 'SE'];
$('dirs').innerHTML = compass.map((d) => (d ? `<button class="mini" data-d="${d}">${d}</button>` : `<button class="mini mid"></button>`)).join('');
$('zoom').innerHTML = [1, 2, 3, 4, 6, 8].map((z) => `<button data-z="${z}">${z}×</button>`).join('');

function syncUi() {
  $<HTMLSelectElement>('source').value = state.source;
  document.querySelectorAll<HTMLElement>('[data-src]').forEach((el) => (el.style.display = el.dataset.src!.split(' ').includes(state.source) ? '' : 'none'));
  document.querySelectorAll<HTMLElement>('[data-look]').forEach((el) => (el.style.display = el.dataset.look === state.look ? '' : 'none'));
  document.querySelectorAll<HTMLElement>('#view .chip').forEach((b) => b.classList.toggle('on', b.dataset.v === state.view));
  document.querySelectorAll<HTMLElement>('#look .chip').forEach((b) => b.classList.toggle('on', b.dataset.l === state.look));
  document.querySelectorAll<HTMLElement>('#dirs [data-d]').forEach((b) => b.classList.toggle('on', state.dirs.includes(b.dataset.d as DirName)));
  document.querySelectorAll<HTMLElement>('#zoom button').forEach((b) => b.classList.toggle('on', +b.dataset.z! === state.zoom));
  document.querySelectorAll<HTMLElement>('#map button').forEach((b) => b.classList.toggle('on', b.dataset.map === state.map));
  $('view-blurb').textContent = VIEWS[state.view].blurb;
  const range = (id: string, v: number, text: string) => { $<HTMLInputElement>(id).value = String(v); $(`${id}-out`).textContent = text; };
  range('elevation', state.elevation, `${state.elevation}°`);
  range('height', state.height[state.look], `${state.height[state.look]}px`);
  range('fps', state.fps[state.look], String(state.fps[state.look]));
  range('bands', state.bands, String(state.bands));
  range('colors', state.colors, state.colors ? String(state.colors) : '∞');
  range('owidth', state.outlineWidth, `${state.outlineWidth}px`);
  $<HTMLSelectElement>('outline').value = state.outline;
  $<HTMLInputElement>('inner').checked = state.inner;
  $<HTMLInputElement>('facedetail').checked = state.faceDetail;
  $<HTMLInputElement>('props').checked = state.props;
  $<HTMLInputElement>('seed').value = String(state.seed);
  $<HTMLSelectElement>('weapon').value = state.weapon;
  $<HTMLSelectElement>('wstyle').value = state.weaponStyle;
  $<HTMLInputElement>('wseed').value = String(state.weaponSeed);
  const armed = state.weapon !== 'recipe' && state.weapon !== 'none';
  document.querySelectorAll<HTMLElement>('[data-weapon]').forEach((el) => (el.style.display = armed ? '' : 'none'));
  $('weapon-hint').textContent = state.weapon === 'none' ? '' : 'Pick Rifle… or Pistol… clips under Weapons to aim it; other clips just carry it in the hand.';
  $('app').querySelector('.viewport')!.classList.toggle('light', state.light);
  syncClips();
}

const on = (id: string, ev: string, fn: (e: Event) => void) => $(id).addEventListener(ev, (e) => { fn(e); syncUi(); schedule(); });
on('source', 'change', (e) => (state.source = (e.target as HTMLSelectElement).value as typeof state.source));
on('theme', 'change', (e) => (state.theme = (e.target as HTMLSelectElement).value));
on('faction', 'change', (e) => (state.faction = (e.target as HTMLSelectElement).value));
on('style', 'change', (e) => (state.style = (e.target as HTMLSelectElement).value as StyleId));
on('race', 'change', (e) => (state.race = (e.target as HTMLSelectElement).value as RaceId));
on('seed', 'change', (e) => (state.seed = +(e.target as HTMLInputElement).value | 0));
on('dice', 'click', () => (state.seed = Math.floor(Math.random() * 1e6)));
on('elevation', 'input', (e) => (state.elevation = +(e.target as HTMLInputElement).value));
on('height', 'input', (e) => (state.height[state.look] = +(e.target as HTMLInputElement).value));
on('fps', 'input', (e) => (state.fps[state.look] = +(e.target as HTMLInputElement).value));
on('bands', 'input', (e) => (state.bands = +(e.target as HTMLInputElement).value));
on('colors', 'input', (e) => (state.colors = +(e.target as HTMLInputElement).value));
on('owidth', 'input', (e) => (state.outlineWidth = +(e.target as HTMLInputElement).value));
on('outline', 'change', (e) => (state.outline = (e.target as HTMLSelectElement).value as typeof state.outline));
on('inner', 'change', (e) => (state.inner = (e.target as HTMLInputElement).checked));
on('facedetail', 'change', (e) => (state.faceDetail = (e.target as HTMLInputElement).checked));
on('props', 'change', (e) => (state.props = (e.target as HTMLInputElement).checked));
on('weapon', 'change', (e) => (state.weapon = (e.target as HTMLSelectElement).value as typeof state.weapon));
on('wstyle', 'change', (e) => (state.weaponStyle = (e.target as HTMLSelectElement).value));
on('wseed', 'change', (e) => (state.weaponSeed = +(e.target as HTMLInputElement).value | 0));
on('wdice', 'click', () => (state.weaponSeed = Math.floor(Math.random() * 1e6)));
on('view', 'click', (e) => {
  const v = (e.target as HTMLElement).dataset.v as ViewId | undefined;
  if (!v) return;
  state.view = v;
  state.elevation = VIEWS[v].elevation;
  state.dirs = [...VIEWS[v].directions];
});
on('look', 'click', (e) => {
  const l = (e.target as HTMLElement).dataset.l as Look | undefined;
  if (!l) return;
  state.look = l;
  state.zoom = l === 'pixel' ? 4 : 1;
});
on('dirs', 'click', (e) => {
  const d = (e.target as HTMLElement).dataset.d as DirName | undefined;
  if (!d) return;
  state.dirs = state.dirs.includes(d) ? state.dirs.filter((x) => x !== d) : ALL_DIRS.filter((x) => x === d || state.dirs.includes(x));
  if (!state.dirs.length) state.dirs = [d];
});
$('file').addEventListener('change', async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    state.fileRecipe = JSON.parse(await f.text());
    schedule();
  } catch {
    status('✖ not a .badchar.json recipe');
  }
});
// preview-only controls: no re-render
$('zoom').addEventListener('click', (e) => { const z = (e.target as HTMLElement).dataset.z; if (z) { state.zoom = +z; syncUi(); buildStage(); } });
$('map').addEventListener('click', (e) => { const m = (e.target as HTMLElement).dataset.map as MapKind; if (m) { state.map = m; syncUi(); buildStage(); } });
$('anim').addEventListener('change', (e) => { state.anim = (e.target as HTMLSelectElement).value; buildStage(); });
$('bg').addEventListener('click', () => { state.light = !state.light; syncUi(); });
$('render').addEventListener('click', () => render());

// ─────────────────────────────────────────────────────────── render ──
function recipe(): CharacterRecipe | null {
  const rc =
    state.source === 'file' ? state.fileRecipe
    : state.source === 'faction' ? factionMember(state.seed, state.faction, state.style, state.race)
    : randomRecipe(state.seed, state.style, state.theme, state.race);
  if (!rc) return null;
  if (state.weapon === 'none' || state.weapon === 'recipe') return rc;
  return { ...rc, weapon: { archetype: state.weapon, style: state.weaponStyle, seed: state.weaponSeed } };
}

function options(): SheetOptions {
  const look = state.look;
  return {
    view: state.view,
    elevation: state.elevation,
    dirs: state.dirs,
    clips: state.clips,
    fps: state.fps[look],
    heightPx: state.height[look],
    colors: state.colors,
    props: state.props,
    weapon: state.weapon !== 'none',
    missingClips: 'skip',
    maps: ['color', 'normal', 'depth'],
    godot: true,
    shade: {
      ...DEFAULT_SHADE,
      look,
      bands: state.bands,
      outline: state.outline,
      outlineWidth: look === 'hd' ? state.outlineWidth : 1,
      innerLines: look === 'pixel' && state.inner ? DEFAULT_SHADE.innerLines : 0,
      faceDetail: state.faceDetail,
    },
  };
}

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let jobId = 0;
let current: { set: SpriteSet; files: SheetFile[]; base: string } | null = null;
const status = (s: string) => ($('status').textContent = s);

let timer = 0;
function schedule() {
  clearTimeout(timer);
  timer = window.setTimeout(render, 250);
}

function render() {
  const rc = recipe();
  if (!rc) { status('pick a recipe file'); return; }
  const opts = options();
  const base = `${slug(rc.name)}_${opts.view}_${opts.shade.look}`;
  $('who').textContent = `${rc.name} · ${STYLES[rc.style]?.label ?? rc.style} · ${RACES[rc.body.race ?? 'human']?.label ?? ''}`;
  const id = ++jobId;
  status('rendering…');
  $<HTMLButtonElement>('download').disabled = true;
  worker.postMessage({ id, recipe: rc, opts, base });
  worker.onmessage = (e) => {
    if (e.data.id !== jobId) return; // a newer render is on its way
    if (e.data.error) { status(`✖ ${e.data.error}`); return; }
    current = { set: e.data.set, files: e.data.files, base };
    const n = current.set.animations.reduce((s, a) => s + a.frames.length, 0);
    status(`${n} frames · ${current.set.cell.w}×${current.set.cell.h} · ${Math.round(e.data.ms)} ms`);
    $<HTMLButtonElement>('download').disabled = false;
    showSheet(e.data.pages);
    buildStage();
  };
}

// ──────────────────────────────────────────────────────────── stage ──
let raf = 0;
function buildStage() {
  cancelAnimationFrame(raf);
  const stage = $('stage');
  if (!current) { stage.innerHTML = '<p class="empty">rendering…</p>'; return; }
  const set = current.set;
  const clipsNow = [...new Set(set.animations.map((a) => a.clip))];
  if (!clipsNow.includes(state.anim)) state.anim = clipsNow.includes('Walk') ? 'Walk' : clipsNow[0];
  fill($('anim'), clipsNow.map((c) => [c, c]), state.anim);
  const anims = set.animations.filter((a) => a.clip === state.anim);
  stage.innerHTML = '';
  const players = anims.map((a) => {
    const fig = document.createElement('figure');
    const cv = document.createElement('canvas');
    cv.width = set.cell.w;
    cv.height = set.cell.h;
    cv.style.width = `${set.cell.w * state.zoom}px`;
    cv.style.height = `${set.cell.h * state.zoom}px`;
    fig.append(cv);
    const cap = document.createElement('figcaption');
    cap.textContent = a.dir;
    fig.append(cap);
    stage.append(fig);
    const ctx = cv.getContext('2d')!;
    const images = a.frames.map((f) => new ImageData(new Uint8ClampedArray(f[state.map]), f.w, f.h));
    return { a, ctx, images };
  });
  const t0 = performance.now();
  const tick = (now: number) => {
    for (const p of players) {
      const total = p.a.durations.reduce((s, d) => s + d, 0);
      let t = now - t0;
      t = p.a.loop ? t % total : Math.min(t % (total + 600), total - 1); // one-shots: play, hold, repeat
      let i = 0;
      while (i < p.a.durations.length - 1 && t >= p.a.durations[i]) t -= p.a.durations[i++];
      p.ctx.clearRect(0, 0, set.cell.w, set.cell.h);
      p.ctx.putImageData(p.images[i], 0, 0);
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

const urls: string[] = [];
function showSheet(pages: { w: number; h: number }[]) {
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  const pngs = current!.files.filter((f) => f.name.endsWith('.png') && !/_[nd]\.png$/.test(f.name));
  $('sheet-info').textContent = `· ${pages.map((p) => `${p.w}×${p.h}`).join(', ')}`;
  $('pages').innerHTML = '';
  for (const f of pngs) {
    const url = URL.createObjectURL(new Blob([f.data as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
    urls.push(url);
    const img = document.createElement('img');
    img.src = url;
    img.title = f.name;
    $('pages').append(img);
  }
}

$('download').addEventListener('click', () => {
  if (!current) return;
  const entries: Record<string, Uint8Array> = {};
  for (const f of current.files) entries[f.name] = typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data;
  const rc = recipe();
  if (rc) entries[`${current.base}.badchar.json`] = new TextEncoder().encode(JSON.stringify(rc, null, 2));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zipSync(entries) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }));
  a.download = `${current.base}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

syncUi();
render();
