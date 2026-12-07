# BadCharacters2D: the plan

*Where we are, where we're going, and why it's built this way. Written for Tom, Noor and whichever
AI inherits this mess.*

## The idea

Don't build a second character generator. BadCharacters (3D) already knows how to make people: 21
styles, 15 races, factions, 200+ procedural animations, all as a pure function of a recipe. A 2D game
needs the same people, drawn differently. So BadCharacters2D is **a set of 2D renderers on top of the
3D core**, which comes in as a git submodule and is never modified.

## Ground rules

1. **The 3D repo is read-only.** `vendor/BadCharacters` is a submodule pinned to a commit. Updating it
   is `git submodule update --remote`, followed by `npm test`. If we need something the core doesn't
   offer, we build it on our side.
2. **One door.** Everything from the core is imported through `src/bc.ts`. If the core moves a file or
   renames a function, that's the only file to fix.
3. **Engine-agnostic first.** The primary output is plain PNG + JSON in a format half the world already
   reads (Aseprite's). Engine adapters (Godot `.tres` today) are thin extras on top.
4. **What you see is what you get.** The viewer runs the exact pipeline the CLI runs, in a worker.
5. **Deterministic.** Same recipe + options = same bytes, in Node and in the browser. No GPU in the
   loop for that reason.

## Architecture

```
recipe ──► generateCharacter (3D core) ──► weapon.ts (BadGun GLB → skinned primitives on RightHand)
                                              │
                                   skin.ts (pose at time t, core's FK)
                                              │
                         views.ts (yaw + elevation per direction)
                                              │
                                  raster.ts (G-buffer: albedo, normal, depth, glass)
                                              │
                          shade.ts ── pixel: bands, inner lines, 1 px outline
                                   └─ hd: supersample, rim light, soft outline
                                              │
                    sprites.ts (all frames, shared cell + pivot) ── palette.ts (optional)
                                              │
                    export/sheet.ts (pages + Aseprite JSON) ── export/godot.ts ── export/png.ts
```

## Phases

### Phase 1: Photo Booth ✅ (this commit)
Pre-rendered sprites from the 3D characters: side, isometric, top-down; pixel art and HD; normal and
depth maps; Aseprite JSON and Godot SpriteFrames; CLI with batch/factions; viewer page; tests.

### Phase 2: polish the Photo Booth
- ✅ **BadGun weapons in the hands.** `src/render/weapon.ts` reads the weapon GLB the core builds with
  the core's own glTF reader, bakes it into the rest pose through the same `handWeaponFrame()` the
  core's exporter uses, and weights it 100 % to `RightHand`: from there it's ordinary skinned
  geometry. Faction guns by default, `--weapon` for anyone. Not done: BadGun's moving parts (bolt,
  trigger, magazine) stay at rest; a muzzle-flash frame would be fun.
- ✅ **Small-size faces.** Feature-aware sampling in `raster.ts`: the face texture's painted blobs are
  found once (`findFeatures`), and any blob smaller than a pixel's texel footprint is drawn, in its
  darkest texel, by the one pixel its centre falls in. General (every eye/mouth style, scars, skulls)
  instead of stamping eyes at sockets. Possible next step: the same idea for clothing patterns.
- **Godot import check.** Load the `.tres` in a real Godot 4 project and fix whatever it complains about.
  Then maybe a Unity importer script (it reads Aseprite JSON via packages already) and a Phaser example.
- **Speed.** HD supersampling is the slow part: tile-based rasterizing or rendering frames in parallel
  workers (one per direction).
- **Trimmed / packed atlases** as an option for when texture memory matters more than simplicity.
- **Shadow sprites:** a soft ground blob or a projected silhouette per frame for isometric/top-down.

### Phase 3: Paper Doll (native 2D cut-out rig)
For side-scrollers that want runtime outfit swaps and smooth motion at any frame rate:
- body parts as 2D superellipse shapes (the 2D cousin of the core's rounded-box loft rings), one
  sprite per bone and garment layer;
- the 3D clips projected to 2D: sample the pose, project joint positions onto the view plane, derive
  2D bone angles; limbs swinging out of the plane squash instead of rotate;
- export: Godot `Skeleton2D` + `Polygon2D` scene, and Spine / DragonBones JSON for everyone else;
- 2.5D mode: parts as quads with small depth offsets for parallax.

The honest limit: cut-out rigs shine side-on. Front/back and isometric views stay with the Photo Booth.

### Ideas jar (Noor-approved, Sage-feared)
- A "wrongness" slider. (It's called BadCharacters for a reason.)
- Pre-baked hit flashes and dissolve frames for deaths.
- Palette files (`.gpl`, Lospec hex) so a whole crowd matches a game's palette.
- Crowd sheets: N characters sharing one atlas.
