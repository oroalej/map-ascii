import { describe, expect, it } from 'vitest';
import { MOUNTAIN_RAIN } from '@atlas/shared';
import { RIVER_STEP } from '../life/river-look';
import { DRY, rainFoot, SLOPES, SPELL, spellAt, spellOf, Spells, wetAt } from './rain';

const LENGTH = SPELL.sinks[1];
const all = Array.from({ length: LENGTH * 2 }, (_, i) => spellAt(i / 2));

describe('a spell', () => {
  it('darkens, then rains, and only then does the river rise', () => {
    const first = (of: 'dark' | 'rain' | 'rise') => all.findIndex((pour) => pour[of] > 0) / 2;
    expect(first('dark')).toBeLessThan(first('rain'));
    // It has rained its hardest for a while by then.
    expect(first('rise')).toBeGreaterThan(SPELL.falls[1] + 10);
    const last = (of: 'dark' | 'rain' | 'rise') =>
      all.filter((pour) => pour[of] > 0).length / 2 + first(of);
    expect(last('rain')).toBeLessThan(last('dark'));
    expect(last('dark')).toBeLessThan(last('rise'));
    for (const of of ['dark', 'rain', 'rise'] as const)
      expect(Math.max(...all.map((pour) => pour[of]))).toBe(1);
  });
  it('goes through all it has a name for, in order, and is nothing before and after', () => {
    const told = all.map(({ now }) => now).filter((now, i, them) => now !== them[i - 1]);
    expect(told).toEqual([...MOUNTAIN_RAIN]);
    expect(spellAt(-1)).toBe(DRY);
    expect(spellAt(LENGTH)).toBe(DRY);
  });
  it('raises the river in the steps that the map draws its banks in', () => {
    for (const { rise } of all)
      expect(rise / RIVER_STEP).toBeCloseTo(Math.round(rise / RIVER_STEP));
  });
});

it('rains on the top first, and further down the harder it gets', () => {
  expect(rainFoot(0)).toBe(SLOPES.first);
  expect(rainFoot(1)).toBe(SLOPES.last);
  expect(wetAt(1900, 0)).toBe(0);
  const wet = (high: number) => [0.1, 0.5, 1].map((rain) => wetAt(high, rain) > 0);
  expect(wet(1900)).toEqual([true, true, true]);
  expect(wet(900)).toEqual([false, true, true]);
  expect(wet(400)).toEqual([false, false, true]);
  // Never in the city.
  expect(wet(30)).toEqual([false, false, false]);
});

describe('by itself', () => {
  it('comes about as often as the chance says, whole within its slot, the same for everybody', () => {
    const slots = Array.from({ length: 400 }, (_, i) => i * SPELL.slot);
    const starts = slots.map((slot) => spellOf(slot + 100, 7, () => 0.3));
    const came = starts.filter((start) => start !== undefined);
    expect(came.length / slots.length).toBeCloseTo(0.3, 1);
    for (const [i, start] of starts.entries()) {
      if (start === undefined) continue;
      expect(start).toBeGreaterThanOrEqual(slots[i]!);
      expect(start + LENGTH).toBeLessThanOrEqual(slots[i]! + SPELL.slot);
      // Asked at any other moment of it, it is the same one.
      expect(spellOf(slots[i]! + SPELL.slot - 1, 7, () => 0.3)).toBe(start);
    }
  });
  it('never comes with no chance, and asks for the chance at the start of the slot', () => {
    const asked: Date[] = [];
    const chance = (start: Date) => (asked.push(start), 0);
    expect(spellOf(SPELL.slot * 5 + 77, 1, chance)).toBeUndefined();
    expect(asked).toEqual([new Date(SPELL.slot * 5 * 1000)]);
  });
});

describe('spells together', () => {
  const none = { storm: undefined, own: undefined };
  it('starts one when it is asked for, and forgets it once it is over', () => {
    const spells = new Spells();
    expect(spells.at(1000, none)).toEqual(DRY);
    spells.ask(1000);
    expect(spells.at(1040, none)).toEqual(spellAt(40));
    expect(spells.at(1000 + LENGTH, none)).toEqual(DRY);
  });
  it('lets a second one go on where the first ends, and never takes from it', () => {
    const spells = new Spells();
    spells.ask(0);
    spells.ask(150);
    const { rain, rise } = spells.at(200, none);
    expect(rain).toBe(spellAt(50).rain);
    expect(rise).toBe(spellAt(200).rise);
  });
  it('is held up by a storm for as long as it lasts, and ends like any other after it', () => {
    const spells = new Spells();
    const during = [10, 120, 600, 5000].map((s) => spells.at(s, { ...none, storm: 0 }));
    expect(during[0]).toEqual(spellAt(10));
    for (const pour of during.slice(1)) expect(pour).toMatchObject({ dark: 1, rain: 1, rise: 1 });
    expect(spells.at(5001, none)).toEqual(spellAt(SPELL.held));
    expect(spells.at(5000 + LENGTH, none)).toEqual(DRY);
  });
  it('leaves nothing of a storm that is gone before its first drop', () => {
    const spells = new Spells();
    expect(spells.at(4, { ...none, storm: 0 })).toEqual(spellAt(4));
    expect(spells.at(5, none)).toEqual(DRY);
    expect(spells.at(60, none)).toEqual(DRY);
  });
  it('takes the one that comes by itself as well, and lets it go on once none would come', () => {
    const spells = new Spells();
    expect(spells.at(500, { ...none, own: 460 })).toEqual(spellAt(40));
    expect(spells.at(520, none)).toEqual(spellAt(60));
    // Back where they come, it is the same one.
    expect(spells.at(540, { ...none, own: 460 })).toEqual(spellAt(80));
    // One that was still to come does not.
    const others = new Spells();
    others.at(500, { ...none, own: 600 });
    expect(others.at(610, none)).toEqual(DRY);
  });
  it('goes on with it into a storm that the visitor brings', () => {
    const spells = new Spells();
    spells.at(560, { ...none, own: 460 });
    expect(spells.at(561, { ...none, storm: 561 })).toEqual({ ...spellAt(101), now: 'darkening' });
  });
});
