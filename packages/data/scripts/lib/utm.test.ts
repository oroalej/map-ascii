import { expect, it } from 'vitest';
import { fromUtm, toUtm } from './utm';

it('puts a place on the grid, and finds it again', () => {
  // By PROJ, EPSG:32651, 32751 and 32631.
  for (const [lng, lat, zone, south, x, y] of [
    [123.19, 13.62, 51, false, 520_551.5476, 1_505_708.8691],
    [123, 0, 51, false, 500_000, 0],
    [125.6, -33.2, 51, true, 742_365.2671, 6_323_528.3267],
    [0.4, 60.1, 31, false, 355_440.8682, 6_665_392.1511],
  ] as const) {
    const [east, north] = toUtm([lng, lat], { zone, south });
    expect(east).toBeCloseTo(x, 2);
    expect(north).toBeCloseTo(y, 2);
    const back = fromUtm([east, north], { zone, south });
    expect(back[0]).toBeCloseTo(lng, 7);
    expect(back[1]).toBeCloseTo(lat, 7);
  }
});
