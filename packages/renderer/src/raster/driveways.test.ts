import type { Quarter } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { DriveKind, DRIVES, driveways, type House } from './driveways';
import { buildingsNear } from './road-lines';
import { DRIVE_CODE, ROAD_STRIDE } from './road-records';
import type { TilePoint } from './tile-space';

/** A unit is a quarter of a meter. */
const UNIT = 0.25;
const box = (x: number, y: number, wide: number, tall: number): TilePoint[] =>
  [[x, y], [x + wide, y], [x + wide, y + tall], [x, y + tall], [x, y]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
const street = { line: [{ x: 0, y: 200 }, { x: 4000, y: 200 }], half: 3 }; // prettier-ignore
/** One of 10 by 10 m, so far (m) from the street's edge, south of it. */
const house = (far: number, more: Partial<House> = {}, x = 500): House => ({
  ...{ ring: box(x, 200 + (3 + far) / UNIT, 40, 40), quarter: 'estate', seed: 0 },
  ...more,
});
const drives = (houses: House[], others: TilePoint[][] = []) =>
  driveways(
    houses,
    [street],
    buildingsNear([...houses.map(({ ring }) => [ring]), ...others.map((ring) => [ring])], UNIT),
    UNIT,
    DRIVE_CODE,
  );

describe('driveways', () => {
  it('go straight from the wall to the edge of the street, to one side of the front', () => {
    const records = drives([house(6)])!;
    expect(records).toHaveLength(ROAD_STRIDE);
    const [ax, ay, bx, by, half, kind, code] = records;
    expect([ay! * UNIT, by! * UNIT]).toEqual([50 + 3 + 6, 50 + 3]);
    expect(ax).toBeCloseTo(bx!);
    expect(Math.abs(ax! - 520) * UNIT).toBeCloseTo(5 * DRIVES.aside);
    expect([half, kind, code]).toEqual([Math.fround(DRIVES.half), DriveKind.concrete, DRIVE_CODE]);
  });

  it('are left out where the street is too near or too far, or a house stands in the way', () => {
    expect(drives([house(1)])).toBeUndefined();
    expect(drives([house(DRIVES.long[1] + 1)])).toBeUndefined();
    expect(drives([house(10)], [box(500, 200 + 6 / UNIT, 40, 12)])).toBeUndefined();
  });

  it('are for no hut and no hall, and as many as the quarter has', () => {
    expect(drives([house(6, { ring: box(500, 236, 16, 16) })])).toBeUndefined();
    expect(drives([house(6, { ring: box(500, 236, 200, 60) })])).toBeUndefined();
    const count = (quarter: Quarter) => {
      const row = Array.from({ length: 64 }, (_, i) => house(6, { quarter, seed: i * 16 }, 60 * i));
      return (drives(row)?.length ?? 0) / ROAD_STRIDE / row.length;
    };
    expect(count('center')).toBe(0);
    expect(count('estate')).toBeGreaterThan(2 * count('town'));
    expect(count('town')).toBeGreaterThan(count('waterside'));
  });
});
