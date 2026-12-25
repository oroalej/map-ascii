import type { LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import { fromUtm, toUtm } from './utm';

it('finds places on the grid that Sentinel-2 uses, and back', () => {
  // By PROJ (EPSG:32651).
  const places: [LngLat, LngLat][] = [
    [
      [123.1859, 13.6246],
      [520107.677, 1506217.25],
    ],
    [
      [123.3765, 13.6744],
      [540715.382, 1511748.667],
    ],
    [
      [120.2, 18.4],
      [204165.22, 2036723.9],
    ],
  ];
  for (const [place, there] of places) {
    const at = toUtm(place, 51);
    expect(at[0]).toBeCloseTo(there[0], 2);
    expect(at[1]).toBeCloseTo(there[1], 2);
    const back = fromUtm(at, 51);
    expect(back[0]).toBeCloseTo(place[0], 8);
    expect(back[1]).toBeCloseTo(place[1], 8);
  }
});
