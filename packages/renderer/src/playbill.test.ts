import type { HistoryLife, HistoryScene } from '@atlas/shared';
import { expect, it } from 'vitest';
import { Playbill } from './playbill';

const scene = (still: number): HistoryScene => ({
  still,
  acts: [{ kind: 'smoke', spots: [[0, 0]] }],
});

it('plays the everyday life of a year until a story opens, and goes on with it after', () => {
  const bill = new Playbill();
  const [story, life]: [HistoryScene, HistoryLife] = [scene(5), scene(8)];
  expect([bill.empty, bill.frame(0, false), bill.shown]).toEqual([true, undefined, undefined]);
  bill.live(life);
  expect(bill.shown).toBeUndefined();
  bill.frame(1000, false);
  expect(bill.frame(1100, false)).toEqual({ of: life, time: 0.1, everyday: true });
  expect(bill.shown).toEqual({ of: life, time: 0.1, everyday: true });

  bill.open(story);
  expect(bill.story).toBe(story);
  expect(bill.shown).toBeUndefined();
  expect(bill.frame(1200, false)).toEqual({ of: story, time: 0, everyday: false });
  expect(bill.frame(1300, false)?.time).toBeCloseTo(0.1);
  bill.open(undefined);
  // Not the time it was away: only as much as a slow frame takes.
  expect(bill.frame(60_000, false)?.time).toBeCloseTo(0.35);
});

it('starts over with another year, but not with the same one again', () => {
  const bill = new Playbill();
  const life = scene(8);
  expect([bill.live(life), bill.live(life)]).toEqual([true, false]);
  bill.frame(0, false);
  bill.frame(200, false);
  expect(bill.shown?.time).toBeCloseTo(0.2);
  expect(bill.live(scene(1))).toBe(true);
  expect(bill.frame(300, false)?.time).toBe(0);
  bill.live(undefined);
  expect(bill.empty).toBe(true);
});

it('shows one second of it for visitors who want no motion', () => {
  const bill = new Playbill();
  bill.live(scene(8));
  expect([0, 100, 200].map((now) => bill.frame(now, true)?.time)).toEqual([8, 8, 8]);
});
