/**
 * The streams in a mountain's ravines (SPEC.md §4 "Hills with light and shade"), which no map has:
 * `<city>.hills.json` knows where water runs together there. They are creeks like all others
 * (creeks.ts), but of no tile: laid out once, all of them, so they are there from as far as the
 * mountain is.
 */
import { streamLine, type Hills, type Relief } from '@atlas/shared';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import type { LngLat } from '../wildlife/scene';
import { rapidsAt } from './brooks';
import type { Creek, LaidCreeks } from './creeks';
import { seedOf, spanOf, stepsAlong, type Step } from './ways';

export const RAVINES = {
  /** How far it is from one point of a stream to the next, m. */
  step: 12,
  /** How steep it is there is looked up at every so many of them: the relief knows no more. */
  looks: 5,
  /** The model knows its bed to some 30 m only: it winds so far to each side of that, m, once in so many m. */
  winds: 7,
  bend: 74,
  /** Its ends lie where they are, as others join it there: so many m from one it winds as elsewhere. */
  ends: 50,
  /** At least so much of it is rapids, 0-1: none of it lies still. */
  least: 0.35,
  /** How wide it gets on either side when it rains up there, in its own half width. */
  floods: 2.2,
  /** The tile that they are measured in, for want of one of their own. */
  zoom: 12,
} as const;

/** Moves each step to the side, for it to wind down its ravine. */
function winding(steps: readonly Step[], seed: number): Step[] {
  const long = steps.at(-1)!.along;
  const perLat = 1 / 111_320;
  const moved = steps.map((step): LngLat => {
    const free = Math.min(1, Math.min(step.along, long - step.along) / RAVINES.ends);
    const turn = (2 * Math.PI * step.along) / RAVINES.bend + seed;
    const off = RAVINES.winds * free * (0.65 * Math.sin(turn) + 0.35 * Math.sin(2.3 * turn + 1));
    const [lng, lat] = step.at;
    const perLng = perLat / Math.cos((lat * Math.PI) / 180);
    return [lng - step.south * off * perLng, lat - step.east * off * perLat];
  });
  return steps.map((step, i) => {
    const [a, b] = [moved[Math.max(0, i - 1)]!, moved[Math.min(moved.length - 1, i + 1)]!];
    const east = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180),
      south = a[1] - b[1];
    const far = Math.hypot(east, south) || 1;
    return { ...step, at: moved[i]!, east: east / far, south: south / far };
  });
}

export function ravinesOf(hills: Hills, relief: Relief | undefined): LaidCreeks {
  const [west, south, east, north] = hills.bounds;
  // Which tile the middle is in, by where it is in the one at the world's corner.
  const { x, y } = lngLatToTile({ z: RAVINES.zoom, x: 0, y: 0 }, (west + east) / 2, (south + north) / 2); // prettier-ignore
  const tile = { z: RAVINES.zoom, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
  const creeks = (hills.streams ?? []).map((stream): Creek => {
    const line = streamLine(hills, stream);
    const half = stream.half / 10,
      flood = RAVINES.floods * half;
    const seed = seedOf(line[0]!);
    const even = stepsAlong(line, RAVINES.step, () => ({ left: flood, right: flood, share: 0 }));
    const steps = winding(even, seed);
    let share: number = RAVINES.least;
    steps.forEach((step, i) => {
      if (relief && i % RAVINES.looks === 0)
        share = Math.max(RAVINES.least, rapidsAt(relief, step));
      step.share = share;
    });
    return { seed, start: 0, half, steps, box: spanOf(steps), risen: 0, fresh: true };
  });
  return { tile: { tile }, creeks, relief };
}
