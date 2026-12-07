# BadCharacters2D

**The same people, one dimension fewer.**
*Bad Ideas Works: We Create Worlds. Badly. Now also flat.*

BadCharacters2D turns [BadCharacters](https://github.com/badsadcode/BadCharacters)' procedural 3D
characters into **2D and 2.5D sprite sheets**: pixel art or HD, side-on, isometric or top-down,
with normal and depth maps for 2D lighting. Every style, race, theme, faction and all 200-odd
animations of the 3D generator come along for free, and the same seed gives the same person in
both repos (3D cutscenes, 2D gameplay, one character).

![Showcase: seven characters, pixel art side view, pixel art isometric, HD isometric](docs/showcase.png)

- **App:** `npm install && npm run dev`
- **Plan / roadmap:** [`docs/PLAN.md`](docs/PLAN.md)

```bash
git clone --recurse-submodules https://github.com/badsadcode/BadCharacters2D
# already cloned? git submodule update --init --recursive
```

## What you get

| | |
|---|---|
| Views | **Side** (1 direction: flip in your engine), **Isometric** (2:1, camera 30° down, 8 directions), **Top-down** (45° three-quarter view, 4 directions). Any elevation from 0° to 90°, any set of the 8 directions |
| Looks | **Pixel art**: one sample per pixel (no mush), faces that survive small sizes (see below), banded lighting with cool shadows and warm lights, inner lines where a limb passes in front of the body, 1 px selective outline, optional shared palette limit (`--colors 16`). **HD**: supersampled, smooth light with a rim, soft edges, outline of any width |
| Maps | colour, **normal** (OpenGL/green-up by default, `--normal-y down` for DirectX) and **depth** per frame, on matching sheets |
| Scale | `--height-px` = pixels for a 1.8 m human, so a hobbit is smaller than a troll and a whole crowd shares one world scale |
| Pivot | every frame of a character shares one cell size and one pivot (the floor under the character), so nothing jumps between frames or animations |
| Characters | everything BadCharacters makes: 21 styles, 15 races, 25 themes, 14 factions, or your own `.badchar.json` |
| Weapons | **BadGun** guns in the hands: faction members carry theirs, and `--weapon rifle\|smg\|shotgun\|sniper\|lmg\|pistol\|crossbow` (`--weapon-style`, `--weapon-seed`) arms anyone. The core's aim / ready / run clips are rebuilt for each exact gun, so the trigger hand is on the grip and the support hand on the handguard |
| Animations | all of BadCharacters' clips (`npm run cli -- clips`): locomotion, combat, climbing, swimming, deaths, moods, everyday, tools… loops loop seamlessly, one-shots end on their last pose |
| Export | PNG sheets + **Aseprite-format JSON** (frame tags per animation: Phaser, Godot/Unity importers, LÖVE, Defold and friends read it) + optional **Godot 4 `SpriteFrames`** (`.tres`) |

## Command line

```bash
npm run cli -- sheet --theme explorer --style stylized --seed 42 --view iso --clips Idle,Walk,Run
npm run cli -- sheet --faction pirates --style chibi --view topdown --look hd --height-px 128 --godot
npm run cli -- sheet --recipe alden.badchar.json --view side --colors 16 --maps color,normal,depth
npm run cli -- sheet --faction usmc_modern --view iso --clips RifleReady,RifleAim,RifleRun,RifleCrouchWalk
npm run cli -- sheet --theme pirate --style chibi --weapon pistol --weapon-style steampunk --clips PistolAim,PistolReady
npm run cli -- batch --faction horde --count 20 --styles stylized,realistic --view iso --out out/zombies
npm run cli -- clips        # every clip, by category
npm run cli                 # all options
```

Output per character: `name.png` (+ `name_n.png`, `name_d.png`), `name.json`, and `name.tres` with
`--godot`. Big sets spill onto numbered pages (`name_0.png`, `name_1.png`…), each with its own JSON.

## In your engine

- **Godot 4:** drop the folder in, use the `.tres` as an `AnimatedSprite2D`'s Sprite Frames. To put the
  feet on the node's position, set the sprite's `offset` to `(cell.w / 2 − pivot.x, cell.h / 2 − pivot.y)`
  (pivot and cell size are in the JSON's `meta.badcharacters2d`). For 2D lights, make a `CanvasTexture`
  with the sheet as diffuse and `_n.png` as normal map.
- **Anything else:** read the Aseprite JSON. `meta.frameTags` names each animation `Clip_Dir`
  (`Walk_SE`), every frame has its `duration` in ms, and `meta.badcharacters2d` holds the pivot,
  pixels per metre, view, directions, loop flags and how to read the depth map (128 = the pivot's
  depth, ±127 = ±`depthRange` metres).

## How it works (short version)

BadCharacters' core is pure TypeScript with no 3D-engine dependency: recipe → skeleton, skinned mesh,
face texture and animation clips that are *functions of time*. BadCharacters2D vendors it as a git
submodule (read-only, never modified; everything goes through one door: [`src/bc.ts`](src/bc.ts)),
poses the mesh with the core's own forward kinematics, and draws it with a **small software
rasterizer** into a G-buffer (colour, normal, depth). The two looks are just two ways of shading that
buffer. No WebGL, so the browser and the command line produce byte-identical sprites, and the tests
can check them.

## Small faces

A face is a 128×64 pixel-art texture wrapped round the head. At 48 px the front of a head is about
7×8 screen pixels, so each pixel covers ~6 texels and plain sampling only shows a 2-texel eye when
it's lucky. BadCharacters2D finds the painted features of each face once (connected blobs that differ
from the skin: eyes, mouth, brows, scars) and, when a feature is smaller than a screen pixel's
footprint, draws it with its darkest texel ("ink") in exactly the one pixel its centre falls in. Bigger
features (a skull's sockets, a wide grin) show up anyway and are left to ordinary sampling, so nothing
swells into a blob.

## Commands

```bash
npm run dev        # the app
npm test           # views point the right way, feet on the pivot, crisp pixel alpha, palette limits, guns in the hands, small faces, PNG/JSON/Godot round trips
npm run build      # type-check + production build
npm run showcase   # regenerate docs/showcase.png
```

## Status (honest version)

| Area | State |
|---|---|
| Side / isometric / top-down, pixel / HD, normal + depth maps | ✅ working, tested |
| Aseprite JSON, Godot `.tres` | ✅ written and tested for shape; ⚠️ not yet loaded inside Godot (no editor in the build environment) |
| Hand props (staff, bow, cutlass…) | ✅ on by default (`--no-props` to leave them out) |
| BadGun weapons | ✅ drawn in every view and look; tested that the left palm sits on the gun while aiming. Moving parts (bolt, trigger) stay at rest. BadGun crossbows aim with the Rifle clips (the core's `CrossbowShoot` is for the outfit's own crossbow prop) |
| Faces at small sizes | ✅ pixel look keeps eyes and mouths down to 32 px (`--no-face-detail` for plain sampling); tested that each painted feature adds at most one pixel. Profile views are only as good as the 3D face texture's side |
| Speed | pixel art: about a second per character. HD with 4× supersampling: ~65 ms a frame (CPU), so big HD sets take a while |
| Paper-doll (cut-out, Skeleton2D) renderer | 🗓 planned, see [`docs/PLAN.md`](docs/PLAN.md) |
