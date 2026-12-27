/**
 * What the poles, lamps and billboards of the streets shade once the map leans and they stand up (poles.ts): a thin
 * line over the ground, long when the sun is low, and up a wall that is in its way
 * (shaders/drawings/clouds.ts). Laid out with what whoever moves shades (shade.ts).
 */
import { LONE_LAMP } from '../life/config';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { shadowFall } from '../sunlight';
import type { DrawingFrame } from './frame';
import { POLE } from './poles';
import { casters, SHADE, sunShade } from './shade';

type Part = { from: number; to: number; wide: number };
type Standing = { at: readonly [number, number]; parts: readonly Part[] };
/** How wide half of a post, a cross arm and the head of a lamp are, characters: a post makes one line. */
const HALF = { post: 0.5, arm: 0.8, head: 0.9 } as const;

const UTILITY: readonly Part[] = [
  { from: 0, to: POLE.top, wide: HALF.post },
  { from: POLE.arm - 0.3, to: POLE.arm + 0.3, wide: HALF.arm },
];

const standing = new WeakMap<readonly StreetFixture[], readonly Standing[]>();
/** What stands there of a list of hardware, which is the same one until something changes. */
export function posts(fixtures: readonly StreetFixture[]): readonly Standing[] {
  let all = standing.get(fixtures);
  if (!all) {
    all = fixtures.flatMap((fixture): Standing[] => {
      if (fixture.kind === 'utility-pole') {
        return [{ at: fixture.pole.at, parts: UTILITY }];
      }
      if (fixture.kind !== 'streetlight') return [];
      const { base, tip, style, state } = fixture;
      // Nothing stands where a lamp is gone, but for a lantern (poles.ts).
      if (state === LampState.dead && style !== 'lantern') return [];
      const high = style === 'lantern' ? POLE.lantern : style === 'bulb' ? LONE_LAMP.high : POLE.post; // prettier-ignore
      const post = { from: 0, to: high, wide: HALF.post };
      const head = { from: high, to: high + 0.5, wide: HALF.head };
      return style === 'lantern'
        ? [{ at: base, parts: [post, head] }]
        : [
            { at: base, parts: [post] },
            { at: tip, parts: [head] },
          ];
    });
    standing.set(fixtures, all);
  }
  return all;
}

/**
 * A billboard: where its middle is, the way along it, how far it goes to each side, and its posts do;
 * how high up those begin, and its lower and upper edge are, m.
 */
export type Board = {
  at: readonly [number, number];
  along: readonly [number, number];
  half: number;
  posts: number;
  foot: number;
  low: number;
  top: number;
  /** A bare frame, which shades with its posts alone. */
  empty?: boolean | undefined;
};

const M_PER_DEGREE = 111_320;
/** Where the two posts of one are, lng and lat. */
export const postsOf = ({ at, along, posts }: Pick<Board, 'at' | 'along' | 'posts'>) =>
  [-posts, posts].map((by): readonly [number, number] => [
    at[0] + (along[0] * by) / (M_PER_DEGREE * Math.cos((at[1] * Math.PI) / 180)),
    at[1] - (along[1] * by) / M_PER_DEGREE,
  ]);

/** Adds what those shade that are in the view, or so near to it that their shadow comes in. */
export function castPosts(frame: DrawingFrame) {
  const { shown, fixtures, boards = [], view, grid, placement, box, offset, slots, metersPerPx, sun } = frame; // prettier-ignore
  if (sunShade(view.camera, frame) <= 0) return;
  const falls = Math.max(shadowFall(sun, !!shown)[2], SHADE.least);
  const [across, down] = [metersPerPx * box[0], metersPerPx * box[1]];
  /** Where a place is in characters, if a shadow so long, m, comes into the view from there. */
  const placed = (at: readonly [number, number], long: number) => {
    const [col, row] = placement.toCell(...at);
    const x = (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0];
    const y = (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1];
    const [aside, off] = [long / across, long / down];
    return x > -aside && y > -off && x < slots[0] + aside && y < slots[1] + off ? { x, y } : undefined; // prettier-ignore
  };
  // On a flat map a pole is no more than its foot, but a board is as large as a house.
  for (const { at, parts } of shown ? posts(fixtures) : []) {
    const spot = placed(at, falls * POLE.top);
    if (!spot) continue;
    for (const { from, to, wide } of parts)
      casters.add(-1, 0, spot.x, spot.y, wide, 0, 0, HALF.post, from, to);
  }
  for (const { at, along, half, posts: apart, foot, low, top, empty } of boards) {
    const spot = placed(at, falls * top + half);
    if (!spot) continue;
    const { x, y } = spot;
    const [right, under] = [along[0] / across, along[1] / down];
    if (!empty) casters.add(-1, 0, x, y, right * half, under * half, -along[1] * HALF.post, along[0] * HALF.post, low, top); // prettier-ignore
    for (const by of [-apart, apart])
      casters.add(
        -1,
        0,
        x + right * by,
        y + under * by,
        HALF.post,
        0,
        0,
        HALF.post,
        foot,
        empty ? top : low,
      );
  }
}
