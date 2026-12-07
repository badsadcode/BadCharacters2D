/**
 * Godot 4 SpriteFrames (.tres) for an AnimatedSprite2D / AnimatedSprite3D: one animation per
 * clip × direction, each frame an AtlasTexture region of the sheet. Texture paths are relative to
 * the .tres, so keep the PNGs next to it. Normal maps: make a CanvasTexture in Godot with the
 * sheet as diffuse and the _n sheet as normal (Godot reads OpenGL-style, green up: our default).
 */
import { pageFile, type Sheet } from './sheet';

export function godotSpriteFrames(sheet: Sheet, base: string): string {
  const set = sheet.set;
  const ext = sheet.pages.map((p) => ({ id: `${p.index + 1}_sheet`, path: pageFile(base.split('/').pop()!, sheet, p.index, 'color') }));
  const lines: string[] = [];
  const subs: string[] = [];
  const anims: string[] = [];
  let n = 0;
  set.animations.forEach((a, ai) => {
    const frames = sheet.frames.filter((f) => f.anim === ai);
    const items = frames.map((f) => {
      const id = `AtlasTexture_${++n}`;
      subs.push(`[sub_resource type="AtlasTexture" id="${id}"]\natlas = ExtResource("${ext[f.page].id}")\nregion = Rect2(${f.x}, ${f.y}, ${set.cell.w}, ${set.cell.h})\n`);
      // Godot frame duration is relative to 1 / speed
      const rel = (a.durations[f.frame] / 1000) * set.fps;
      return `{\n"duration": ${rel.toFixed(3)},\n"texture": SubResource("${id}")\n}`;
    });
    anims.push(`{\n"frames": [${items.join(', ')}],\n"loop": ${a.loop},\n"name": &"${a.name}",\n"speed": ${set.fps.toFixed(1)}\n}`);
  });
  lines.push(`[gd_resource type="SpriteFrames" load_steps=${ext.length + n + 1} format=3]\n`);
  for (const e of ext) lines.push(`[ext_resource type="Texture2D" path="${e.path}" id="${e.id}"]`);
  lines.push('');
  lines.push(...subs);
  lines.push(`[resource]\nanimations = [${anims.join(', ')}]\n`);
  return lines.join('\n');
}

/** where to put the AnimatedSprite2D so the character's feet sit on its node position */
export function godotOffset(sheet: Sheet): { x: number; y: number } {
  const c = sheet.set.cell;
  // AnimatedSprite2D is centred by default: offset moves the pivot onto the node's origin
  return { x: c.w / 2 - c.pivotX, y: c.h / 2 - c.pivotY };
}
