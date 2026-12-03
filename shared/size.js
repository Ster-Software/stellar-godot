// The size the embedded game gets in the Spel panel, in pixels, and how its picture sits there. Full bleed (the
// default): the game takes the panel's own box at the screen's pixel ratio and fills it. Fitted: the game keeps the
// project's own size (its viewport, as designed) and its picture is as large as fits, centred. Pure: the panel uses
// it, the tests check it.

const MIN_SIDE = 64;
/** The longest side the game renders at, so a big panel on a Retina screen doesn't cost a 4K picture. */
export const MAX_SIDE = 2048;

const capped = (width, height, scale = 1) => {
  const s = Math.min(scale, MAX_SIDE / Math.max(width, height));
  return { width: Math.round(width * s), height: Math.round(height * s) };
};

/**
 * The game's size: with `project` ({ width, height }, fitted) that size; else the panel's box of `box` CSS pixels at
 * `pixelRatio` (at most 2). Null while the box is too small for full bleed.
 */
export function gameSize(box, pixelRatio = 1, project = null) {
  if (project?.width > 0 && project?.height > 0) return capped(project.width, project.height);
  const width = box?.width || 0;
  const height = box?.height || 0;
  if (width < MIN_SIDE || height < MIN_SIDE) return null;
  return capped(width, height, Math.min(Math.max(pixelRatio, 1), 2));
}

/** A fitted picture's size in CSS pixels: as large as fits in `box` with the game's proportions; null while either is empty. */
export function fitPicture(box, screen) {
  if (!box?.width || !box?.height || !screen?.width || !screen?.height) return null;
  const scale = Math.min(box.width / screen.width, box.height / screen.height);
  return { width: Math.floor(screen.width * scale), height: Math.floor(screen.height * scale) };
}
