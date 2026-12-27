import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import type { Sight } from '../street-heads';
import { BLINK_MS, blinks, blinksDark, lampUnder, type LampFixture } from './lamps';

const lamp = (x: number, more: Partial<LampFixture> = {}): LampFixture => ({
  kind: 'streetlight',
  base: [x, 0],
  forward: [x, 1],
  right: [x + 1, 0],
  // Its head is over the street, 50 px from its foot.
  tip: [x, 50],
  roadCenter: [x, 100],
  state: LampState.working,
  seed: 0,
  ...more,
});
/** A degree is a px here, and a character 8 by 14 of them; what is up in the air is seen that much higher. */
const sight = (more: Partial<Sight> = {}): Sight => ({
  seen: ([x, y], high) => [x, y - high * 10],
  box: [8, 14],
  meters: 0.08,
  leans: false,
  walk: true,
  ...more,
});
const under = (
  fixtures: readonly StreetFixture[],
  x: number,
  y: number,
  { day = 0, finger = false, ...more }: Partial<Sight> & { day?: number; finger?: boolean } = {},
) => lampUnder(fixtures, [x, y], sight(more), finger, day);

it('finds the nearest lamp by its head as it is drawn, and tells whether it is right on it', () => {
  // Three characters at the end of its arm, and 14 px round them.
  const [a, b] = [lamp(0), lamp(40)];
  expect(under([a, b], 0, 50)).toEqual({ lamp: a, off: 0, on: true });
  expect(under([a, b], 11, 44)).toMatchObject({ lamp: a, on: true });
  expect(under([a, b], 19, 50)).toMatchObject({ lamp: a, off: 7, on: false });
  expect(under([a, b], 21, 50)).toMatchObject({ lamp: b, off: 7, on: false });
  expect(under([a], 0, 70)).toMatchObject({ off: 13 });
  expect(under([a], 0, 72)).toBeUndefined();
  expect(under([a], 0, 72, { finger: true })).toMatchObject({ off: 15 });
  expect(under([a], -27, 50)).toBeUndefined();
  // Where two run into each other it is the one whose middle is nearer, whichever comes first.
  const [left, right] = [lamp(0), lamp(10)];
  for (const both of [
    [left, right],
    [right, left],
  ])
    expect([4, 6].map((x) => under(both, x, 50)?.lamp)).toEqual([left, right]);
  // Its foot is none of it.
  expect(under([a], 0, 0)).toBeUndefined();
  // From far out no farther than so many meters: more would be most of the street.
  expect(under([a], 7, 50, { meters: 1 })).toBeDefined();
  expect(under([a], 0, 63, { meters: 1 })).toBeUndefined();
});

it('finds a lantern by its glass over its post, and a lone lamp by its bulb', () => {
  const near = { meters: 0.04 };
  // Four rows, the last of them at its place.
  const plaza = lamp(0, { style: 'lantern', site: true });
  expect([-49, -28, 0, 7].map((y) => under([plaza], 0, y, near)?.on)).toEqual([
    true,
    true,
    true,
    true,
  ]);
  expect(under([plaza], 0, -64, near)).toBeUndefined();
  expect(under([plaza], 0, 50, near)).toBeUndefined();
  // One in a row is seen from above.
  const globe = lamp(0, { style: 'lantern' });
  expect([-35, 7].map((y) => under([globe], 0, y, near)?.off)).toEqual([0, 0]);
  expect(under([globe], 0, -49, near)?.off).toBe(14);
  expect(under([lamp(0, { style: 'bulb' })], 8, 50, near)?.on).toBe(true);
  // From farther than that is drawn, its light still shows where it is.
  expect(under([lamp(0, { style: 'bulb' })], 0, 50, { meters: 0.2 })?.on).toBe(true);
});

it('finds each by its head up on its post where the map leans, and not by the ground under it', () => {
  const leans = { leans: true } as const;
  for (const [style, y] of [
    ['streetlight', 50 - 80],
    ['lantern', -36],
    ['bulb', 50 - 34],
  ] as const) {
    // prettier-ignore
    const one = lamp(0, { style });
    expect(under([one], 0, y, leans)).toMatchObject({ off: 0, on: true });
    expect(under([one], 0, one.style === 'lantern' ? 5 : 50, leans)).toBeUndefined();
  }
  const one = lamp(0);
  // What is seen there says whether it is right on it, which may be a character off.
  expect(under([one], 18, -30, { ...leans, stands: true })?.on).toBe(true);
  expect(under([one], 18, -30, { ...leans, stands: false })?.on).toBe(false);
  expect(under([one], 0, -30, { ...leans, stands: false })?.on).toBe(false);
  // A house that leans over it hides it.
  expect(under([one], 0, -30, { ...leans, hides: ([x, y]) => x === 0 && y === -30 })).toBeUndefined(); // prettier-ignore
});

it('finds none that does not burn at this hour, or is broken', () => {
  const [early, late] = [lamp(0), lamp(0, { out: true })];
  expect(under([early], 0, 50, { day: 1 })).toBeUndefined();
  expect(under([early], 0, 50, { day: 0.6 })?.lamp).toBe(early);
  // Its street isn't on yet (wave.ts).
  expect(under([late], 0, 50, { day: 0.6 })).toBeUndefined();
  expect(under([lamp(0, { state: LampState.dead })], 0, 50)).toBeUndefined();
});

it('blinks three times as it comes on, and then burns', () => {
  expect(blinksDark(0)).toBe(false);
  let changes = 0;
  for (let ms = 0; ms < 2000; ms++) if (blinksDark(ms) !== blinksDark(ms + 1)) changes++;
  expect(changes).toBe(6);
  expect(blinks(BLINK_MS)).toBe(blinks(Infinity));
  expect(blinksDark(BLINK_MS) || blinksDark(Infinity)).toBe(false);
});
