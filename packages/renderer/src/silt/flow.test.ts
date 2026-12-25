import { mixedPart, type SiltReach } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { fallsAt, lagOf, MUD, mudAt, mudIn, type Fall } from './flow';

const fall: Fall = { from: 0, until: 197 };
/** Mud in the water on the slopes, and as far away as the city is. */
const [slopes, city] = [0, 1];

describe('mudAt', () => {
  it('turns the creeks first and the city later, both before the rain is over', () => {
    const at = (seconds: number, ways: number) => mudAt([fall], seconds, ways);
    expect(at(MUD.onset, slopes)).toBe(0);
    expect(at(MUD.onset + MUD.turns, slopes)).toBe(1);
    expect(at(MUD.onset + MUD.turns, city)).toBe(0);
    const come = MUD.onset + MUD.way + MUD.turns;
    expect(at(come, city)).toBe(1);
    expect(come).toBeLessThan(fall.until);
  });
  it('clears from the mountain down, much slower than it came', () => {
    const at = (after: number, ways: number) => mudAt([fall], fall.until + after, ways);
    expect(at(60, slopes)).toBeLessThan(at(60, city));
    expect(at(60, city)).toBeGreaterThan(0.95);
    expect(at(MUD.settles, slopes)).toBe(0);
    expect(at(MUD.settles + MUD.way, city)).toBe(0);
    expect(MUD.settles).toBeGreaterThan(5 * MUD.turns);
  });
  it('stays as long as the rain does', () => {
    expect(mudAt([{ from: 0, until: Infinity }], 5000, city)).toBe(1);
  });
});

it('crawls the more the further it has come, but gets everywhere', () => {
  expect(lagOf(-1)).toBe(0);
  expect(lagOf(0.5)).toBeLessThan(MUD.way / 4);
  expect(lagOf(1)).toBe(MUD.way);
  expect(lagOf(9)).toBe(MUD.most);
});

describe('fallsAt', () => {
  it('remembers one for as long as its mud is about', () => {
    const begun = fallsAt([], [fall], 10);
    expect(begun).toEqual([fall]);
    const later = fallsAt(begun, [], 300);
    expect(later).toEqual([{ from: 0, until: 197 }]);
    expect(fallsAt(later, [], 196 + MUD.most + MUD.settles)).toHaveLength(1);
    expect(fallsAt(later, [], 198 + MUD.most + MUD.settles)).toEqual([]);
  });
  it('knows nothing of one that has not begun', () => {
    expect(fallsAt([], [fall], -1)).toEqual([]);
  });
  it('ends one that is broken off, and goes on with one that runs into the next', () => {
    const storm = { from: 0, until: Infinity };
    expect(fallsAt([storm], [], 50)).toEqual([{ from: 0, until: 50 }]);
    expect(fallsAt([storm], [storm], 50)).toEqual([storm]);
    expect(
      fallsAt(
        [],
        [
          { from: 20, until: 90 },
          { from: 0, until: 40 },
        ],
        30,
      ),
    ).toEqual([{ from: 0, until: 90 }]);
    expect(fallsAt([{ from: 0, until: 40 }], [{ from: 60, until: 90 }], 70)).toHaveLength(2);
  });
  it('leaves what it is given as it was', () => {
    const given = [{ from: 0, until: 40 }];
    fallsAt(given, [{ from: 20, until: 90 }], 30);
    expect(given).toEqual([{ from: 0, until: 40 }]);
  });
});

it('has the muddier of what a river carries and what ran into it', () => {
  const joins = { from: 0, part: 1, bank: 1 as const, share: 0.25, since: 0 };
  const reach: SiltReach = { line: [0, 0, 1, 1], half: [50, 50], joins };
  const at = MUD.onset + MUD.turns;
  // The creek has come, and the river's own mud is still on its way.
  expect(mudIn({ ...reach, own: { from: 1000, part: 1 } }, 0, 1000, [fall], at)).toBe(
    mixedPart(0.25),
  );
  expect(mudIn({ ...reach, own: { from: 0, part: 1 } }, 0, 1000, [fall], at)).toBe(1);
  expect(mudIn({ line: [], half: [] }, 0, 1000, [fall], at)).toBe(0);
});
