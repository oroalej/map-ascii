/** Blocks of 160 m with houses all along the rows, whose garages look onto the street. */
import type { Gatherer } from '../simulate';
import { grid, homePm, serviceTown, type House, type Streets } from './service';

const ROWS = [140, 300, 460],
  HOUSES: House[] = ROWS.flatMap((row) =>
    Array.from({ length: 30 }, (_, i) => 60 + 16 * i).flatMap((x): House[] =>
      ROWS.some((column) => Math.abs(x + 5 - column) < 16)
        ? []
        : [
            [x, row + 10, 10, 9],
            [x, row - 19, 10, 9],
          ],
    ),
  );

/** That town late at night, with nobody about. */
export function housedRows(more: Streets = []) {
  const t = serviceTown([...grid(-20, 620, 160), ...more], [100, 100, 500, 500], undefined, HOUSES);
  t.env = { rain: 0, minutes: 23 * 60, today: 20_000 };
  return t;
}

/** Somebody who stands about at a place in a tile, m, and has better to do than to step aside. */
export const standerAt = (x: number, y: number): Gatherer => {
  const [tx, ty] = [x * homePm, y * homePm];
  return {
    ...{ place: 'monument', behavior: 'gather', cx: tx, cy: ty, inner: 0, outer: 25 * homePm },
    ...{ x: tx, y: ty, hx: 1, hy: 0, tx, ty, speed: 0.8 * homePm, pause: 1000, walked: 0, rank: 0 },
    walker: {
      ...{ figure: 'adult', shirt: 0, umbrella: 0.1, canopy: 0 },
      ...{ lateral: 0, back: 0, step: 0 },
    },
    ...{ rx: 0, ry: 0, sign: 1, buys: {} },
  };
};
