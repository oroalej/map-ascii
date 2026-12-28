import { expect, it } from 'vitest';
import { glowOf, isHere, isSeen, LIGHTNING, rollingIn, strikeAt, type Strike } from './lightning';

const { slot, over, nearest, farthest, sound, flicker } = LIGHTNING;
const from = Date.UTC(2026, 11, 23) / 1000;
const DAY = 86_400;
/** Every strike of a day, and when it struck, seconds. */
const strikes = (seed: number) => {
  const found = new Map<number, Strike & { from: number }>();
  for (let s = from; s < from + DAY; s += 6) {
    const strike = strikeAt(s * 1000, seed);
    if (strike) found.set(strike.id, { ...strike, from: s - strike.since });
  }
  return [...found.values()];
};
const day = strikes(5);

it('has the same strike for everyone at one moment, and another over another city', () => {
  const [one] = day;
  const at = (seconds: number, seed = 5) => strikeAt((one!.from + seconds) * 1000, seed);
  expect(at(0.1)).toEqual(at(0.1));
  // One strike stays the same while time goes by.
  expect(at(3)).toEqual({ ...at(0.5)!, since: expect.closeTo(3, 4) as number });
  expect(at(-0.01)?.id).not.toBe(one!.id);
  const other = strikes(6);
  expect(other.slice(0, 20).map(({ far }) => far)).not.toEqual(
    day.slice(0, 20).map(({ far }) => far),
  );
});

it('strikes about twice a minute, near and far, on either side', () => {
  const perMinute = day.length / (DAY / 60);
  expect(perMinute).toBeGreaterThan(1.6);
  expect(perMinute).toBeLessThan(2.1);
  for (const { far, side, thunder } of day) {
    expect(far).toBeGreaterThanOrEqual(0);
    expect(far).toBeLessThanOrEqual(1);
    expect(Math.abs(side)).toBeLessThanOrEqual(1);
    // The farther, the later.
    expect(thunder).toBeCloseTo((nearest + far * (farthest - nearest)) / 343);
    expect(thunder).toBeGreaterThan(0.1);
    expect(thunder).toBeLessThan(11.8);
  }
  const share = (test: (strike: Strike) => boolean) => day.filter(test).length / day.length;
  // Some crack at once, and some rumble on their way for seconds.
  expect(share(({ thunder }) => thunder < 0.75)).toBeGreaterThan(0.08);
  expect(share(({ thunder }) => thunder > 6)).toBeGreaterThan(0.25);
  expect(share(({ side }) => side < 0)).toBeCloseTo(0.5, 1);
  expect(share(({ twice }) => twice)).toBeCloseTo(LIGHTNING.twice, 1);
});

it('leaves ten seconds between strikes, and lets each thunder come before the next', () => {
  const longest = farthest / sound;
  expect(slot - LIGHTNING.within).toBeGreaterThanOrEqual(10);
  expect(slot - LIGHTNING.within).toBeGreaterThan(longest);
  for (const [i, { from, thunder }] of day.slice(1).entries()) {
    const gap = from - day[i]!.from;
    expect(gap).toBeGreaterThanOrEqual(10);
    expect(gap).toBeGreaterThan(thunder);
  }
});

it('tells of a thunder as it comes in, and for a moment more', () => {
  const [{ id, from: at, thunder }] = day as [(typeof day)[number]];
  const told = (seconds: number) => rollingIn(strikeAt((at + seconds) * 1000, 5));
  expect([0.1, thunder - 0.1, thunder + LIGHTNING.told + 0.1].map(told)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect([thunder + 0.1, thunder + 1].map(told)).toEqual([id, id]);
  expect(rollingIn(undefined)).toBeUndefined();
  const strike = strikeAt((at + 0.1) * 1000, 5)!;
  expect([0.2, 2].map((thunder) => isHere({ ...strike, thunder }))).toEqual([true, false]);
});

// WCAG 2.3.1 allows three flashes in a second. This is what keeps the map safe for those whom
// flashing light harms and who have not asked for reduced motion: do not loosen it.
it.each([120, 60, 30])('brightens at most twice in any second, at %i frames a second', (fps) => {
  for (const [i, { from: at, far }] of day.slice(0, 100).entries()) {
    /** When it starts to get brighter. */
    const rises: number[] = [];
    let brightest = 0;
    let last = 0;
    let rising = false;
    for (let frame = -fps; frame < 3 * fps; frame++) {
      // It strikes anywhere between two frames.
      const strike = strikeAt((at + (frame + i / 100) / fps) * 1000, 5);
      const glow = strike ? glowOf(strike, 0, 18) : 0;
      brightest = Math.max(brightest, glow);
      if (glow > last && !rising) rises.push(frame / fps);
      rising = glow > last;
      last = glow;
    }
    expect(rises.length).toBeGreaterThan(0);
    expect(rises.length).toBeLessThanOrEqual(2);
    // Each is seen at its brightest, and that is never more than all of it.
    expect(brightest).toBeCloseTo(1 - (1 - LIGHTNING.dimmest) * far);
    expect(brightest).toBeLessThanOrEqual(1);
  }
});

it('goes out, flickers on some strikes, and is weaker far off, by day and from high up', () => {
  const strike: Strike = { id: 1, since: 0.04, far: 0, side: 0, thunder: 1.5, twice: true };
  const at = (more: Partial<Strike>, daylight = 0, zoom = 18) =>
    glowOf({ ...strike, ...more }, daylight, zoom);
  expect(at({})).toBe(1);
  expect(at({ since: 0 })).toBe(0);
  for (const since of [over, 5, 40]) expect(at({ since })).toBe(0);
  // The second time it lights up less, and only if it is one of those that do.
  const again = flicker.at + LIGHTNING.rise;
  expect(at({ since: again })).toBeCloseTo(flicker.light);
  expect(at({ since: again, twice: false })).toBeLessThan(0.1);
  expect(at({ far: 1 })).toBeCloseTo(LIGHTNING.dimmest);
  expect(at({}, 1)).toBeCloseTo(1 - LIGHTNING.day);
  expect([14, 13, 12, 11].map((zoom) => at({}, 0, zoom))).toEqual([1, 0.5, 0, 0]);
});

it('is not seen where the lamps have only just come on, but a called one always, by whichever clock', () => {
  const calm = 5000;
  expect(isSeen({ since: 0.1 }, 5050, calm)).toBe(false);
  expect(isSeen({ since: 0.1 }, 5150, calm)).toBe(true);
  // It came down right after that, and the frame's own clock is a little behind.
  for (const lag of [1, 5, 16])
    for (const age of [0, 20, 300])
      expect(isSeen({ at: [123, 13], since: age / 1000 }, 5000 + age - lag, calm)).toBe(true);
});
