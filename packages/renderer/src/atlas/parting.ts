/** The trees that let their leaves aside for the mouse, or for a tap (touch/parting.ts). */

import { asciiBox } from '../ascii';
import { viewportFor } from '../camera';
import { liftOf } from '../tilt';
import { metersPerCssPx } from '../passes';
import type { Parting, PartedTree } from '../touch/parting';
import type { AtlasState } from './state';
import { cssSize, onScreen, pictureOf, tiltSeen } from './view';

/** Which trees those are, and what they were looked up by. */
export class PartingState {
  trees: Parting | undefined;
  /** The mouse or the tap, the camera, the tiles and the tilt: with all of them the same, so are the trees. */
  by: readonly unknown[] = [];
}

/** Once a frame, before it is drawn. `still`: nothing moves by itself, and the leaves neither. */
export const stepParting = (atlas: AtlasState, now: number, still: boolean) => {
  const { parting, pointer, camera, cells, picture, modules, travel, answers } = atlas;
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
  const by = [at, camera, cells.crownTiles, atlas.tilt, atlas.canvas.width, atlas.canvas.height];
  if (by.some((one, i) => one !== parting.by[i])) {
    parting.by = by;
    const shown = viewportFor(camera, cssSize(atlas));
    const { width, height } = cssSize(atlas);
    const [wide] = asciiBox(camera.zoom, atlas.dpr);
    const more = trees.look(
      at && {
        at: pointer.mouseAt ? shown.unproject(pointer.mouseAt) : held!,
        tiles: cells.crownTiles,
        character: (metersPerCssPx(camera) * wide) / atlas.dpr,
        tilt: tiltSeen(atlas),
        middle: shown.unproject([width / 2, height / 2]),
        behind: !!pointer.mouseAt && behindHouse(atlas, pointer.mouseAt),
        woods: woodsNear(atlas),
      },
    );
    if (more === 'tree') pointer.cursorCrownDirty = true;
    if (more === 'tree' || (more && still)) atlas.drawDirty = true;
  }
  if (!trees.step(now, still)) return;
  // One has closed: its crown is over what is there again.
  pointer.cursorCrownDirty = atlas.drawDirty = true;
};

const behindHouse = (atlas: AtlasState, point: readonly [number, number]) => {
  const seen = atlas.modules.tiltRead?.at(point);
  return !!seen?.built && !seen.leaves;
};

const woodsNear = ({ cells: { roadLayers } }: AtlasState) =>
  !!roadLayers && [...roadLayers.region, ...roadLayers.tiles].some(({ mesh }) => mesh.woods);

/** The open tree at a point of the canvas, and where on the ground, CSS px, that point of its crown is. */
export type OpenTree = { tree: PartedTree; foot: readonly [number, number] };
export const openTreeAt = (
  atlas: AtlasState,
  point: readonly [number, number],
): OpenTree | undefined => {
  const { trees } = atlas.parting;
  if (!trees?.crowns.length) return undefined;
  const tilt = tiltSeen(atlas);
  const perPx = metersPerCssPx(pictureOf(atlas).camera);
  let nearest: OpenTree | undefined,
    least = 1;
  for (const tree of trees.crowns) {
    const trunk = onScreen(atlas, tree.at);
    const [x, y] = tilt ? liftOf(tilt, trunk, tree.raised) : [0, 0];
    const foot = [point[0] - x, point[1] - y] as const;
    const off = (Math.hypot(foot[0] - trunk[0], foot[1] - trunk[1]) * perPx) / tree.radius;
    if (off < least) [nearest, least] = [{ tree, foot }, off];
  }
  return nearest;
};

/** What is seen at a point of a map that leans: of an open tree still its crown. */
export const seenAt = (
  atlas: AtlasState,
  point: readonly [number, number],
  open = openTreeAt(atlas, point),
) => {
  const seen = atlas.modules.tiltRead?.at(point);
  if (!seen || !open) return seen;
  return { built: false, leaves: true, thing: false, foot: open.foot, high: open.tree.raised };
};
