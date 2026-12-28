/** The trees that let their leaves aside for the mouse, or for a tap (touch/parting.ts). */

import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { classId } from '../classes';
import { metersPerCssPx } from '../passes';
import type { FeatureInfo } from '../raster/geometry';
import { liftOf, raisedOf, type Tilt } from '../tilt';
import type { Parting, PartedTree } from '../touch/parting';
import type { TouchedGround } from '../touch/ground';
import { isMark } from './claims';
import { cellDev } from './picture';
import type { AtlasState } from './state';
import { cssSize, onScreen, pictureOf, tiltSeen } from './view';

type Point = readonly [number, number];

/** Which trees those are, and what they were looked up by. */
export class PartingState {
  trees: Parting | undefined;
  /** What the last pick found under the mouse or a tap, by its feature index. */
  under = 0;
  /** How often the crowns have changed, as one opened or closed. */
  changes = 0;
  /** The mouse or the tap, the map and what is seen there: with all of them the same, so are the trees. */
  by: readonly unknown[] = [];
}

/** Once a frame, before it is drawn. `still`: nothing moves by itself, and the leaves neither. */
export const stepParting = (atlas: AtlasState, now: number, still: boolean) => {
  const { parting, pointer, camera, cells, picture, modules, travel, answers, reads } = atlas;
  const { trees } = parting;
  if (!trees) return;
  if (pointer.mouseAt) trees.forget();
  // Once they draw themselves: the cells' own crowns are whole (drawings/trees.ts).
  const looks =
    camera.zoom >= modules.touch!.TOUCH_ZOOM &&
    picture.still?.crowned === false &&
    !travel.flight &&
    !answers.clouds?.shown;
  const held = trees.held(now);
  const at = looks ? (pointer.mouseAt ?? held) : undefined;
  const { width, height } = atlas.canvas;
  const { classRead } = reads;
  const by = [at, camera, cells.crownTiles, atlas.tilt, width, height, parting.under, modules.tiltRead?.copies, classRead]; // prettier-ignore
  let opens = false;
  if (by.some((one, i) => one !== parting.by[i])) {
    parting.by = by;
    opens = trees.look(at && sceneAt(atlas, held));
  }
  const moved = still && trees.moves;
  const closed = trees.step(now, still);
  if (opens || closed) {
    parting.changes++;
    pointer.cursorCrownDirty = true;
  }
  if (opens || closed || moved) atlas.drawDirty = true;
};

/** What there is where the mouse is, or where a tap still `held` was. */
const sceneAt = (atlas: AtlasState, held: Point | undefined) => {
  const { camera, cells, parting, pointer, source } = atlas;
  const shown = viewportFor(camera, cssSize(atlas));
  const { width, height } = cssSize(atlas);
  const [wide] = asciiBox(camera.zoom, atlas.dpr);
  const point = pointer.mouseAt ?? onScreen(atlas, held!);
  const at = pointer.mouseAt ? shown.unproject(pointer.mouseAt) : held!;
  const tilt = leaning(atlas);
  const seen = tilt && atlas.modules.tiltRead!.at(point);
  const under = tilt ? undefined : source.feature(parting.under);
  return {
    at,
    tiles: cells.crownTiles,
    character: (metersPerCssPx(camera) * wide) / atlas.dpr,
    tilt,
    middle: shown.unproject([width / 2, height / 2]),
    covered: ({ high }: Pick<PartedTree, 'high'>) =>
      tilt ? standsBefore(seen, high) : isRoof(under, high),
    waits: !!tilt && !seen,
    woods: inWood(atlas, at),
  };
};

/** How the map leans, once it is drawn so. */
const leaning = (atlas: AtlasState): Tilt | undefined =>
  atlas.modules.tiltRead?.leans ? tiltSeen(atlas) : undefined;

/** Whether a roof covers a tree so high (shaders/cell.ts): heights are whole meters there, and equal ones favor it. */
const isRoof = (feature: FeatureInfo | undefined, high: number) =>
  !!feature?.height &&
  feature.class.startsWith('building') &&
  Math.max(1, Math.round(feature.height)) >= high - 0.01;

type Seen = { built: boolean; thing: boolean; high: number } | undefined;
/** The same on a map that leans, as shaders/tilt.ts `behindHouse` has it. */
const standsBefore = (seen: Seen, high: number) =>
  !!seen && (seen.built || seen.thing) && seen.high > raisedOf(high);

/** So far into a street the crowns of a wood beside it reach at most, m. */
const WOOD_REACH = 8;
const WOODS: readonly number[] = [classId('trees'), classId('shrubs')];
/** Whether a wood is at a place or that close to it, as the classes on screen were last read. */
const inWood = (atlas: AtlasState, at: Point) => {
  const read = atlas.reads.classRead;
  if (!read) return false;
  const [col, row] = read.toCell(...at);
  const cell = cellDev(atlas);
  const perPx = metersPerCssPx(atlas.camera) / atlas.dpr;
  const [across, down] = [WOOD_REACH / (cell.w * perPx), WOOD_REACH / (cell.h * perPx)];
  const from = (middle: number, reach: number) => Math.max(0, Math.floor(middle - reach));
  const right = Math.min(read.width - 1, Math.floor(col - read.left + across)),
    bottom = Math.min(read.height - 1, Math.floor(row - read.top + down));
  for (let y = from(row - read.top, down); y <= bottom; y++)
    for (let x = from(col - read.left, across); x <= right; x++)
      if (WOODS.includes(read.texels[4 * (y * read.width + x)]!)) return true;
  return false;
};

/** The open tree at a point of the canvas, and where on the ground, CSS px, that point of its crown is. */
export type OpenTree = { tree: PartedTree; foot: Point };
export const openTreeAt = (atlas: AtlasState, point: Point): OpenTree | undefined => {
  const { trees } = atlas.parting;
  if (!trees?.crowns.length) return undefined;
  const tilt = leaning(atlas);
  const seen = tilt && atlas.modules.tiltRead!.at(point);
  const perPx = metersPerCssPx(pictureOf(atlas).camera);
  let nearest: OpenTree | undefined,
    least = 1;
  for (const tree of trees.crowns) {
    if (standsBefore(seen, tree.high)) continue;
    const trunk = onScreen(atlas, tree.at);
    const [x, y] = tilt ? liftOf(tilt, trunk, tree.raised) : [0, 0];
    const foot = [point[0] - x, point[1] - y] as const;
    const off = (Math.hypot(foot[0] - trunk[0], foot[1] - trunk[1]) * perPx) / tree.radius;
    if (off < least) [nearest, least] = [{ tree, foot }, off];
  }
  return nearest;
};

/**
 * Whether what lies where an open tree is answers for itself, and the tree doesn't: a roof that covers
 * that part of the crown, or a statue or another mark with facts.
 */
export const isUnder = (
  atlas: AtlasState,
  { high }: Pick<PartedTree, 'high'>,
  feature: FeatureInfo | null | undefined,
) => !!feature && (isMark(atlas, feature) || (!leaning(atlas) && isRoof(feature, high)));

/** What was clicked, from what the cells have there: `over` it all the open tree, unless that `isUnder` it. */
export const orItsTree = (
  atlas: AtlasState,
  open: OpenTree | undefined,
  at: Point,
  clicked: TouchedGround | undefined,
  feature: FeatureInfo | null,
) =>
  open && !isUnder(atlas, open.tree, feature)
    ? { over: true, clicked: atlas.modules.touch!.crownGround(at, open.tree), feature: null }
    : { over: false, clicked, feature };

/** What is seen at a point of a map that leans: of an open tree still its crown. */
export const seenAt = (atlas: AtlasState, point: Point, open = openTreeAt(atlas, point)) => {
  const seen = atlas.modules.tiltRead?.at(point);
  if (!seen || !open) return seen;
  return { built: false, leaves: true, thing: false, foot: open.foot, high: open.tree.raised };
};
