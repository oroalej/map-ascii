/**
 * What stands in the streets and throws a shadow by night: posts of all kinds, and the trunks of trees up
 * to where their leaves begin (life/still-casters.ts), billboards and LED screens. Where the posts are is worked out again only
 * when the street hardware is another, and where the trunks are when the tiles are; both are put on the canvas once a frame
 * (lamp-shadows.ts).
 */
import { TREE_LOOKS } from '@atlas/shared';
import type { StreetFixture } from '../life/fixtures';
import { postsOf, tileAt, trunksOf, type Still } from '../life/still-casters';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import { treeLook } from '../species';
import type { TileId } from '../tiles';
import type { DrawingFrame } from './frame';
import { STRIDE } from './shade';

/** So far off the screen, m, something may stand whose shadow still comes onto it. */
const OUT = 30;
/** Half how thick a billboard and its posts are, m. */
const THICK = 0.25;

type Known = { tile: TileId; all: readonly Still[] };
/** While the lamps of a street come on one by one its hardware is another several times a second. */
type Posts = Known & { of: readonly StreetFixture[] };
type Trunks = Known & { species: unknown; of: readonly unknown[] };
let posts: Posts | undefined;
let trunks: Trunks | undefined;
function postsNow({ fixtures, view }: DrawingFrame): Posts {
  if (posts?.of === fixtures) return posts;
  const tile = tileAt(view.camera.lng, view.camera.lat);
  return (posts = { of: fixtures, tile, all: postsOf(fixtures, tile) });
}
function trunksNow({ layers: { tiles }, view, species }: DrawingFrame): Trunks {
  if (trunks && trunks.species === species && trunks.of.length === tiles.length && tiles.every(({ mesh }, i) => mesh.trees?.records === trunks!.of[i])) return trunks; // prettier-ignore
  const tile = tileAt(view.camera.lng, view.camera.lat);
  const palm = (seed: number, kind: number) =>
    TREE_LOOKS[treeLook(species, seed, kind).look] === 'palm';
  const of = tiles.map(({ mesh }) => mesh.trees?.records);
  return (trunks = { species, of, tile, all: trunksOf(tiles, tile, palm) });
}

/**
 * Those near the view, as `casters` are listed (shade.ts): the first `boards` of them are billboards and
 * LED screens with their posts, and the first `posts` are no trees.
 */
export type Stands = { list: Float32Array; count: number; boards: number; posts: number };
const now: Stands = { list: new Float32Array(512 * STRIDE), count: 0, boards: 0, posts: 0 };

/** One of them: its middle and how far it goes from there along and across, in characters, and from how high to how high, m. */
function stands(
  x: number,
  y: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  from: number,
  to: number,
) {
  // prettier-ignore
  let at = now.count++ * STRIDE;
  if (at + STRIDE > now.list.length) {
    const less = now.list;
    (now.list = new Float32Array(2 * less.length)).set(less);
  }
  const { list } = now;
  list[at++] = x;
  list[at++] = y;
  list[at++] = ax;
  list[at++] = ay;
  list[at++] = bx;
  list[at++] = by;
  list[at++] = from;
  list[at++] = to;
  list[at] = 0;
}

export function standingNow(frame: DrawingFrame): Stands {
  const { view, metersPerPx, placement, grid, box, offset, boards = [] } = frame;
  now.count = now.boards = now.posts = 0;
  const [east, south] = [view.width * metersPerPx, view.height * metersPerPx];
  const [across, down] = [metersPerPx * box[0], metersPerPx * box[1]];
  const toPx = (at: readonly [number, number]) => {
    const [col, row] = placement.toCell(...at);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY] as const;
  };
  const near = (px: number, py: number) =>
    Math.max(-px * metersPerPx, -py * metersPerPx, px * metersPerPx - east, py * metersPerPx - south) < OUT; // prettier-ignore
  for (const { at, along, half, posts, foot, low, top, empty } of boards) {
    const [px, py] = toPx(at);
    if (!near(px, py)) continue;
    const [x, y] = [(px + offset[0]!) / box[0], (py + offset[1]!) / box[1]];
    const [right, under] = [along[0] / across, along[1] / down];
    if (!empty) stands(x, y, right * half, under * half, (-along[1] * THICK) / across, (along[0] * THICK) / down, low, top); // prettier-ignore
    for (const by of [-posts, posts])
      stands(x + right * by, y + under * by, THICK / across, 0, 0, THICK / down, foot, empty ? top : low); // prettier-ignore
  }
  now.boards = now.count;
  const put = ({ tile, all }: Known) => {
    // Mercator has no turns in it: two corners of the tile say where all of it is.
    const place = placeIn(tile, toPx);
    for (const { x, y, half, to } of all) {
      const [px, py] = [x * place[0] + place[2], y * place[1] + place[3]];
      if (!near(px, py)) continue;
      stands((px + offset[0]!) / box[0], (py + offset[1]!) / box[1], half / across, 0, 0, half / down, 0, to); // prettier-ignore
    }
  };
  put(postsNow(frame));
  now.posts = now.count;
  put(trunksNow(frame));
  return now;
}

/** From the units of a tile to the canvas, px: scale and offset. */
function placeIn(
  tile: TileId,
  toPx: (at: [number, number]) => readonly [number, number],
): readonly [number, number, number, number] {
  const [a, b] = [CORNERS[0], CORNERS[1]].map(([x, y]) => toPx(tileToLngLat(tile, { x, y })));
  const [wide, tall] = [(b![0] - a![0]) / EXTENT, (b![1] - a![1]) / EXTENT];
  return [wide, tall, a![0], a![1]];
}
const CORNERS = [
  [0, 0],
  [EXTENT, EXTENT],
] as const;
