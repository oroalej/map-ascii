import { LABEL_GAP, LabelRank, labelVisibility, type LabelCandidate } from './labels';
import { LATER_NAMES, LATER_SETTLED, type NameRules } from './label-names';
import { KEEP_OVERHANG } from './label-stability';
import { screenArea, type GridPlacement, type View } from './grid';
import type { LabelArea } from './labels';
import type { TileLabel } from './raster/geometry';

/** Includes partially visible cells when reporting text actually on screen. */
export function labelScreenArea(view: View, grid: GridPlacement['grid']) {
  const { w, h } = view.labelDev;
  return {
    left: grid.shiftX / w,
    top: grid.shiftY / h,
    right: (grid.shiftX + view.width) / w,
    bottom: (grid.shiftY + view.height) / h,
  };
}

/** Prepare identically for copy collection, focus eligibility and overlay placement. */
export function labelCandidate(
  label: TileLabel,
  view: View,
  placement: GridPlacement,
  area: LabelArea = screenArea(view, placement.grid, view.labelDev),
  names?: NameRules,
): LabelCandidate | undefined {
  const { zoom } = view.camera;
  const full = labelVisibility(label.band, zoom);
  if (full <= 0) return;
  const waits = zoom >= LABEL_GAP.min && names?.waits(label) === true;
  const vis = waits ? Math.min(full, labelVisibility(LATER_NAMES, zoom)) : full;
  let [col, row] = placement.toCell(...(names?.anchor(label, zoom) ?? [label.lng, label.lat]));
  // No slot extends farther than the text's length plus its anchor offset and retention
  // margin. Keep near-edge anchors for exact slot checks; reject only impossible reaches.
  // A street's name goes on by up to half its own length more, to keep within its run.
  const reach = 1.5 * label.text.length + 4 + KEEP_OVERHANG;
  if (
    col < area.left - reach ||
    col >= area.right + reach ||
    row < area.top - reach ||
    row >= area.bottom + reach
  )
    return;
  let runCells: number | undefined;
  if (label.run) {
    const a = placement.toCell(...label.run[0]),
      b = placement.toCell(...label.run[1]);
    const { w, h } = view.labelDev;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    runCells = Math.hypot(dx, (dy * h) / w);
    // As near to its own place as the whole of it is over the street, and in the middle of a short one.
    const half = Math.min(0.5, (0.5 * (label.text.length + 2)) / runCells);
    const own = ((col - a[0]) * dx + ((row - a[1]) * dy * h * h) / (w * w)) / runCells ** 2;
    const at = Math.min(1 - half, Math.max(half, own));
    [col, row] = [a[0] + dx * at, a[1] + dy * at];
  }
  // Letters along a street needn't keep to the cells, in which they would hop as the map zooms.
  const along = label.angle !== undefined;
  return {
    id: label.id,
    text: label.text,
    rank:
      waits && zoom < LATER_SETTLED && label.rank === LabelRank.landmark
        ? LabelRank.landmarkLater
        : label.rank,
    vis,
    ...(waits && { selectedVis: full }),
    col: along ? col - 0.5 : Math.floor(col),
    row: along ? row - 0.5 : Math.floor(row),
    mode: along ? 'rotated' : 'beside',
    angle: label.angle,
    runCells,
  };
}
