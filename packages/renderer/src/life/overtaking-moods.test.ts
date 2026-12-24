import { expect, it } from 'vitest';
import { OVERTAKING, OvertakingMoods, type Asked } from './overtaking-moods';
import type { Mover } from './simulate';
import { driver, placeOf, stepStreet, streetWorld } from './testing/narrow-street';

const drivers = Array.from({ length: 400 }, (_, i) => ({ rank: (i + 0.5) / 400 }) as Mover);
/** What so many drivers show, each after the same thing. */
const shown = (happens: (moods: OvertakingMoods, m: Mover) => void) => {
  const moods = new OvertakingMoods();
  for (const m of drivers) happens(moods, m);
  return moods.drain(0);
};
const share = (asked: readonly Asked[]) => asked.length / drivers.length;

it('has most of them sound their horn as they pull out, and few on a street with more lanes', () => {
  const middle = shown((moods, m) => moods.out(m)),
    lane = shown((moods, m) => moods.out(m, true));
  expect(new Set([...middle, ...lane].map(({ mood }) => mood))).toEqual(new Set(['honk']));
  expect(share(middle)).toBeCloseTo(OVERTAKING.horn.middle, 1);
  expect(share(lane)).toBeCloseTo(OVERTAKING.horn.lane, 1);
});

it('leaves a driver who overtakes one after the other at one horn for a while', () => {
  const moods = new OvertakingMoods(),
    m = drivers[7]!,
    horns: number[] = [];
  for (let clock = 0; clock < 300; clock += 3) {
    moods.out(m);
    if (moods.drain(clock).length) horns.push(clock);
  }
  expect(horns.length).toBeGreaterThan(5);
  for (const [i, at] of horns.entries())
    if (i) expect(at - horns[i - 1]!).toBeGreaterThanOrEqual(OVERTAKING.every);
});

it('shows now and then what one of the two thinks of it, and never both', () => {
  const other = { rank: 0.5 } as Mover;
  const asked = shown((moods, m) => moods.past(m, other)),
    theirs = asked.filter(({ owner }) => owner === other);
  expect(share(theirs)).toBeCloseTo(OVERTAKING.passed, 1);
  expect(share(asked)).toBeCloseTo(OVERTAKING.past + OVERTAKING.passed, 1);
  expect(theirs.every(({ after }) => after > 0)).toBe(true);
  // Whoever stands at the curb doesn't mind.
  expect(share(shown((moods, m) => moods.past(m)))).toBeCloseTo(OVERTAKING.past, 1);
  // One that has to fall back had a fright.
  const back = new Set(shown((moods, m) => moods.back(m)).map(({ mood }) => mood));
  expect(back).toEqual(new Set(OVERTAKING.moods.back));
});

it('sounds a horn on the street as it pulls out, and nothing where nobody is overtaken', () => {
  const horns = (theirs: number) => {
    let heard = 0;
    for (let i = 0; i < 6; i++) {
      const { world, life } = streetWorld();
      const m = driver(life, 'car', -130, 1, 8);
      m.rank = i / 6;
      life.movers.push(driver(life, 'car', -110, 1, theirs), m);
      for (let step = 0; step < 240 && placeOf(life, m).x < 100; step++) {
        stepStreet(world);
        const cue = life.emoji.memory.cue(m);
        if (cue?.mood !== 'honk') continue;
        expect(cue.subject).toBe('driver');
        expect(m.maneuver?.kind).toBe('pass');
        heard++;
        break;
      }
    }
    return heard;
  };
  expect(horns(3)).toBeGreaterThan(1);
  expect(horns(8)).toBe(0);
});
