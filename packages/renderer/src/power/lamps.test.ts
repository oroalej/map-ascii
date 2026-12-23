import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { BLINK_MS, blinks, blinksDark, lampUnder, type LampFixture } from './lamps';

const lamp = (x: number, more: Partial<LampFixture> = {}): LampFixture => ({
  kind: 'streetlight',
  base: [x, 0],
  forward: [x, 1],
  right: [x + 1, 0],
  // Its head is over the street, five cells from its foot.
  tip: [x, 5],
  roadCenter: [x, 10],
  state: LampState.working,
  seed: 0,
  ...more,
});
const under = (fixtures: readonly StreetFixture[], x: number, y: number, daylight = 0) =>
  lampUnder(fixtures, [x, y], (lng, lat) => [lng, lat], [3, 2], daylight);

it('finds the nearest lamp by its head, and a lantern by its post', () => {
  const [a, b] = [lamp(0), lamp(5)];
  expect(under([a, b], 2, 5)).toBe(a);
  expect(under([a, b], 3, 5)).toBe(b);
  expect(under([a, b], 0, 6.5)).toBe(a);
  for (const [x, y] of [
    [0, 0],
    [0, 7.5],
    [-3.5, 5],
  ] as const)
    expect(under([a, b], x, y)).toBeUndefined();
  const lantern = lamp(0, { style: 'lantern' });
  expect(under([lantern], 0, 0)).toBe(lantern);
  expect(under([lantern], 0, 5)).toBeUndefined();
});

it('finds none that does not burn at this hour, or is broken', () => {
  const [early, late] = [lamp(0), lamp(0, { seed: 31 })];
  expect(under([early], 0, 5, 1)).toBeUndefined();
  expect(under([early], 0, 5, 0.6)).toBe(early);
  // Each comes on at its own moment of the dusk.
  expect(under([late], 0, 5, 0.6)).toBeUndefined();
  expect(under([late], 0, 5, 0.3)).toBe(late);
  expect(under([lamp(0, { state: LampState.dead })], 0, 5)).toBeUndefined();
});

it('blinks three times as it comes on, and then burns', () => {
  expect(blinksDark(0)).toBe(false);
  let changes = 0;
  for (let ms = 0; ms < 2000; ms++) if (blinksDark(ms) !== blinksDark(ms + 1)) changes++;
  expect(changes).toBe(6);
  expect(blinks(BLINK_MS)).toBe(blinks(Infinity));
  expect(blinksDark(BLINK_MS) || blinksDark(Infinity)).toBe(false);
});
