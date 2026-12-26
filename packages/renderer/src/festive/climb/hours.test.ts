import type { RuntimeClimb } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { campAt, goneOf, partyOf, type Some, type When } from './hours';
import { Trail } from './trail';

const DEGREE = 111_320;
const east = (x: number, y = 0): [number, number] => [x / DEGREE, -y / DEGREE];
/** Up from the west: the camp is 3 km along it, and the top 1 km farther. */
const climb: RuntimeClimb = {
  trail: [east(-3000), east(-900), east(-900, 4), east(500), east(1000)],
  camp: east(0, 6),
  groups: 2,
  each: 5,
  hours: { up: [480, 870], climb: [255, 355], back: [400, 470], down: [570, 810] },
};
const trail = new Trail(climb);
/** A Saturday, for which a full party came up. */
const SATURDAY = 2;
const at = (over: Partial<When>) => campAt(climb, trail, { minutes: 0, date: SATURDAY, time: 0, ...over }); // prettier-ignore
/** How many of them are at a place. */
const count = (some: readonly Some[]) =>
  some.reduce((sum, { group, has }) => sum + Array.from({ length: group.people }, (_, i) => has(i)).filter(Boolean).length, 0); // prettier-ignore
/** The same by the running clock. */
const live = (minutes: number, time = 0) => at({ minutes, clock: minutes * 60, time });

describe('the trail', () => {
  it('finds the camp on it, and the way up', () => {
    expect(trail.length).toBeGreaterThan(3998);
    expect(trail.camp / 3000).toBeCloseTo(1, 1);
    const { x, y, angle } = trail.after(trail.camp);
    expect(Math.hypot(x, y)).toBeLessThan(7);
    expect(Math.cos(angle)).toBeGreaterThan(0.99);
    expect(trail.after(9999).x).toBeCloseTo(1000, 0);
  });

  it('has places in the open, apart from each other and off the trail', () => {
    const isOpen = ([lng]: readonly [number, number]) => lng * DEGREE < 12;
    const places = trail.clearings([0, 0], 5, 9, isOpen);
    expect(places).toHaveLength(5);
    for (const [i, [x, y]] of places.entries()) {
      expect(x).toBeLessThan(12.1);
      for (const [a, b] of places.slice(0, i)) expect(Math.hypot(a - x, b - y)).toBeGreaterThan(9);
      expect(trail.meters(trail.lngLat(x, y))[0]).toBeCloseTo(x, 6);
    }
    expect(trail.clearings([0, 0], 5, 9, () => false)).toEqual([]);
  });
});

describe('a party', () => {
  it('never has more than its groups of hikers with a guide each, and some have fewer', () => {
    const parties = Array.from({ length: 200 }, (_, day) => partyOf(climb, day));
    for (const [day, party] of parties.entries()) {
      expect(party.length).toBeLessThanOrEqual(2);
      for (const { people } of party) expect(people).toBeGreaterThan(3);
      for (const { people } of party) expect(people).toBeLessThanOrEqual(6);
      // On the trail at once with the next.
      const both = [...party, ...(parties[day + 1] ?? [])];
      expect(both.reduce((sum, { people }) => sum + people - 1, 0)).toBeLessThanOrEqual(20);
    }
    expect(new Set(parties.map(({ length }) => length))).toEqual(new Set([1, 2]));
    // Friday to Sunday are full.
    expect([1, 2, 3].map((day) => parties[day]!.length)).toEqual([2, 2, 2]);
  });

  it('sleeps at the camp, gets up, climbs, stands at the top and goes home, by the clock', () => {
    const asleep = live(150);
    expect(asleep.tents).toHaveLength(2);
    expect(asleep.tents[0]!.lit(0)).toBe(0);
    expect(count(asleep.up) + asleep.walks.length).toBe(0);
    expect(asleep.tents[0]!.home).toBe(true);
    expect(live(250).tents[0]!.lit(0)).toBe(1);
    expect(live(250).up).toHaveLength(2);
    const climbs = live(300);
    expect(climbs.walks).toHaveLength(2);
    expect(climbs.walks.every(({ way }) => way === 1)).toBe(true);
    expect(climbs.walks[0]!.gone).toBeGreaterThan(climbs.walks[1]!.gone);
    expect(climbs.tents[0]!.lit(0)).toBe(0);
    expect(climbs.tents[0]!.home).toBe(false);
    expect(live(380).top).toHaveLength(2);
    expect(live(430).walks.every(({ way }) => way === -1)).toBe(true);
    expect(count(live(500).up)).toBe(count(live(380).top));
    // Down, as the next come up.
    const both = live(700).walks.map(({ way }) => way);
    expect([...both].sort()).toEqual([-1, -1, 1, 1]);
    expect(live(700).tents).toEqual([]);
    expect(live(1200).tents).toHaveLength(2);
    expect(live(1200).up).toHaveLength(2);
    expect(live(1439).tents[0]!.lit(0)).toBe(0);
  });

  it('never has anybody come or go all at once: whoever is not on the trail is where it leads', () => {
    const party = partyOf(climb, SATURDAY - 1);
    const all = party.reduce((sum, { people }) => sum + people, 0);
    let was = NaN;
    for (let minutes = 255.05; minutes < 475; minutes += 0.05) {
      const { up, walks, top } = live(minutes);
      const walking = walks.flatMap((walk) =>
        Array.from({ length: walk.group.people }, (_, i) => goneOf(walk, i)).filter(
          (gone) => gone > trail.camp && gone < trail.length,
        ),
      ).length;
      expect(walking + count(up) + count(top)).toBe(all);
      const still = count(up) + count(top);
      if (!Number.isNaN(was)) expect(Math.abs(still - was)).toBeLessThanOrEqual(2);
      was = still;
    }
    // In the evening they go into their tents one by one.
    const left = [1320, 1325, 1330, 1335, 1341].map((minutes) => count(live(minutes).up));
    expect(left[0]).toBeGreaterThan(left[2]!);
    expect(left[2]).toBeGreaterThan(0);
    expect(left[4]).toBe(0);
  });

  it('walks on evenly with rests, and never back', () => {
    let was = 0;
    for (let minutes = 256; minutes < 350; minutes += 0.25) {
      const { gone } = live(minutes).walks[0]!;
      expect(gone).toBeGreaterThanOrEqual(was);
      // At most twice as fast as on average: 1 km in some 97 minutes.
      if (was) expect(gone - was).toBeLessThan(6);
      was = gone;
    }
  });

  it('shows the small hours in short to whoever picks one: up, off, and at the top, again and again', () => {
    const at2 = (shown: number) => at({ minutes: 120, shown });
    expect(at2(2).tents[0]!.lit(0)).toBe(0);
    expect(at2(30).tents[0]!.lit(0)).toBe(1);
    const near = (shown: number) => at2(shown).walks.filter(({ gone }) => gone - trail.camp < 60);
    expect(near(30)).toEqual([]);
    expect(near(110).map(({ group: { nth } }) => nth)).toEqual([0, 1]);
    // Another round is on the trail or at the top all the while.
    for (let shown = 0; shown < 2400; shown += 40) {
      const { walks, top, tents } = at2(shown);
      expect(walks.length + top.length).toBeGreaterThan(0);
      expect(tents).toHaveLength(2);
    }
    expect(Array.from({ length: 60 }, (_, i) => count(at2(40 * i).top))).toContain(
      partyOf(climb, SATURDAY - 1).reduce((sum, { people }) => sum + people, 0),
    );
  });

  it('is somewhere on the way at noon too, and walks on while the clock stands still', () => {
    const [a, b] = [0, 10].map((time) => at({ minutes: 720, time }).walks);
    expect(a!.length).toBeGreaterThan(1);
    expect(Math.abs(b![0]!.gone - a![0]!.gone)).toBeCloseTo(6, 0);
  });
});
