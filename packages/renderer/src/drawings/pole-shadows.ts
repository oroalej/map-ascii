/**
 * What the poles and lamps of the streets shade once the map leans and they stand up (poles.ts): a thin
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

/** Adds what those shade that are in the view, or so near to it that their shadow comes in. */
export function castPosts(frame: DrawingFrame) {
  const { shown, fixtures, view, grid, placement, box, offset, slots, metersPerPx, sun } = frame;
  if (!shown || sunShade(view.camera, frame) <= 0) return;
  const reach = (Math.max(shadowFall(sun, true)[2], SHADE.least) * POLE.top) / metersPerPx;
  const [aside, down] = [reach / box[0], reach / box[1]];
  for (const { at, parts } of posts(fixtures)) {
    const [col, row] = placement.toCell(...at);
    const x = (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0];
    const y = (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1];
    if (x > -aside && y > -down && x < slots[0] + aside && y < slots[1] + down)
      for (const { from, to, wide } of parts)
        casters.add(-1, 0, x, y, wide, 0, 0, HALF.post, from, to);
  }
}
