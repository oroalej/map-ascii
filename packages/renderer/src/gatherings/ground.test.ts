import type { RuntimeVenue } from '@atlas/shared';
import { expect, it } from 'vitest';
import { place, viewOf } from '../festive/stage.test-utils';
import { Stage } from '../scenes/stage';
import { drawTrack, wornAt } from './ground';
import { outOf, ovalOf } from './oval';

type Surface = 'rubber' | 'dirt' | 'concrete';
const venueOf = (surface: Surface): RuntimeVenue => ({
  id: surface,
  track: { center: [...place(100, 60)], bearing: 90, length_m: 164, width_m: 88, lanes: 5, lane_m: 1.2, ...(surface !== 'rubber' && { surface }) }, // prettier-ignore
  field: { center: [...place(100, 60)], length_m: 75, width_m: 46 },
});
/** What it draws of each character: on the lanes, and within them. */
function drawnOf(surface: Surface) {
  const stage = new Stage();
  const view = viewOf(300, 100, 0.7, 1.3);
  stage.open(view, 0);
  const venue = venueOf(surface);
  drawTrack(stage, venue, 0);
  const oval = ovalOf(venue.track);
  const found = { lanes: [0, 0], within: [0, 0], out: 0 };
  for (let row = 0; row < stage.rows; row++)
    for (let col = 0; col < stage.cols; col++) {
      // Its length lies across the screen.
      const [x, y] = [(col + 0.5) * stage.wide - 100, (row + 0.5) * stage.tall - 60];
      const out = outOf(oval, y, x);
      const has = stage.isFree(col, row) ? 0 : 1;
      if (out > oval.radius + 0.1) found.out += has;
      else {
        const part = out < oval.radius - oval.ring ? found.within : found.lanes;
        part[0]! += has;
        part[1]!++;
      }
    }
  const share = ([has, of]: number[]) => has! / of!;
  return { lanes: share(found.lanes), within: share(found.within), out: found.out };
}

it('draws a track of rubber with a mown pitch, and leaves a school the grass that the map has there', () => {
  const rubber = drawnOf('rubber');
  expect(Math.min(rubber.lanes, rubber.within)).toBeGreaterThan(0.97);
  expect(rubber.out).toBe(0);
  const concrete = drawnOf('concrete');
  expect(concrete.lanes).toBe(rubber.lanes);
  expect(concrete.within).toBeLessThan(0.3);
  // Earth has ragged edges, and is worn bare here and there within.
  const dirt = drawnOf('dirt');
  expect(dirt.out).toBe(0);
  expect(dirt.lanes).toBeGreaterThan(0.8);
  expect(dirt.lanes).toBeLessThan(0.97);
  expect(dirt.within).toBeGreaterThan(0.01);
  expect(dirt.within).toBeLessThan(0.3);
});

it('has a field worn the most before its goals and in its middle', () => {
  const [goal, middle, wing] = [wornAt(0, 35, 75), wornAt(0, 0, 75), wornAt(20, 18, 75)];
  expect(Math.min(goal, middle)).toBeGreaterThan(0.5);
  expect(wing).toBe(0);
  expect(wornAt(0, -35, 75)).toBe(goal);
});
