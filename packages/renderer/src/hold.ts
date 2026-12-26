/**
 * Keeps a grid still while the camera zooms. The map's cells and its characters are pinned to the ground,
 * by pixels counted from the corner of the world, and a hundredth of a zoom level moves those by many
 * screens. So each frame of a zoom had the grids in another place, and everything scattered over them by
 * a die (the grass, the ground, a roof's worn sheets) was thrown anew: the whole picture boiled. Held, the
 * characters in the middle of the screen stay where they are, and only what they show changes.
 */
import { project } from './camera';
import { screenCorner, type Slip, type View } from './grid';

export type HeldGrid = {
  camera: View['camera'];
  dpr: number;
  /** The size of one of its cells, device px. */
  box: readonly [number, number];
  /** Where on it the middle of the screen is, device px. */
  middle: readonly [number, number];
  slip: Slip;
};

/** Where a grid of such a `box` is held in this view, after where it was held in the one before. */
export function holdGrid(
  view: Pick<View, 'camera' | 'dpr' | 'width' | 'height'>,
  box: readonly [number, number],
  before?: HeldGrid,
): HeldGrid {
  const { camera, dpr, width, height } = view;
  const corner = screenCorner(view);
  const middle = [corner[0] + Math.floor(width / 2), corner[1] + Math.floor(height / 2)] as const;
  let slip: Slip = [0, 0];
  if (before?.dpr === dpr) {
    slip = before.slip;
    if (before.camera.zoom !== camera.zoom || before.box[0] !== box[0]) {
      const was = project(before.camera.lng, before.camera.lat, camera.zoom);
      const is = project(camera.lng, camera.lat, camera.zoom);
      const held = (i: 0 | 1) =>
        Math.round(
          (before.middle[i] / before.box[i]) * box[i] + (is[i] - was[i]) * dpr - middle[i],
        );
      // Somewhere else altogether there is nothing to hold on to.
      const far = Math.hypot(is[0] - was[0], is[1] - was[1]) * dpr > Math.max(width, height);
      slip = far ? [0, 0] : [held(0), held(1)];
    }
  }
  return { camera, dpr, box, middle: [middle[0] + slip[0], middle[1] + slip[1]], slip };
}
