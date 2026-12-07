/** Renders off the main thread: the page stays responsive while HD sheets supersample. */
import type { CharacterRecipe } from '../bc';
import { makeSheet, type SheetOptions } from '../pipeline';

self.onmessage = (e: MessageEvent<{ id: number; recipe: CharacterRecipe; opts: SheetOptions; base: string }>) => {
  const { id, recipe, opts, base } = e.data;
  try {
    const t = performance.now();
    const { sheet, files } = makeSheet(recipe, opts, base);
    const set = sheet.set;
    // only what the page needs: frames for the preview, files for the zip and the sheet view
    (self as unknown as Worker).postMessage({ id, ms: performance.now() - t, set, files, pages: sheet.pages.map((p) => ({ w: p.w, h: p.h })) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error).message });
  }
};
