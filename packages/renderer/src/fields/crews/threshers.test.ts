import { describe, expect, it } from 'vitest';
import type { Pen } from '../../touch/touches';
import { WORK, type Farm } from '../farms';
import type { Spot } from '../land';
import type { FieldScene } from '../scene';
import { farmWith, fieldOn, ground, placeIn } from '../testing';
import { planOf, Reapers, roundAt } from './reapers';
import { Threshers } from './threshers';
import { cornerPlace, feederAt, machineArt, PLACES, threshedAt, THRESHES } from './threshing';

const farm = farmWith('reap');
const plan = planOf(farm, 'reap');
/** The shared clock when the farm's round begins. */
const start = plan.round - roundAt(farm, 'reap', 0);
const steps = (step: number) => Array.from({ length: Math.floor(plan.round / step) }, (_, i) => i * step); // prettier-ignore
const busy = steps(7).find((t) => (threshedAt(plan, t).runs ?? 0) > 20 && threshedAt(plan, t).done > 0.5)!; // prettier-ignore
const see = (t: number, more: Partial<FieldScene> = {}, on: Farm = farm) =>
  new Threshers(new Reapers()).update(fieldOn(on, { time: start + t, wide: 0.1, tall: 0.17, leans: true, ...more })); // prettier-ignore

describe('the thresher', () => {
  it('gets through no more than was brought, and through all of it before the rice is up again', () => {
    let before = threshedAt(plan, 0);
    expect(before).toEqual({ left: 0, heap: 0, done: 0, runs: undefined });
    // Each load is on the stack for a whole turn of theirs before the next one comes.
    for (const [i, { t }] of plan.loads.slice(1).entries())
      expect(t - plan.loads[i]!.t).toBeGreaterThan(THRESHES.after + THRESHES.turn);
    for (const t of steps(1)) {
      const now = threshedAt(plan, t);
      const brought = Math.max(
        0,
        ...plan.loads.filter((load) => load.t <= t).map(({ share }) => share),
      );
      expect(now.done).toBeGreaterThanOrEqual(before.done);
      expect(now.left).toBeGreaterThanOrEqual(0);
      expect(now.left + now.done).toBeCloseTo(brought);
      // Nothing falls onto the heap while it stands still.
      if (now.runs === undefined && before.runs === undefined && now.done > before.done)
        expect(now.done - before.done).toBeLessThan(0.001);
      before = now;
    }
    const { seconds, rest } = WORK.reap;
    const rested = threshedAt(plan, plan.round - 0.45 * rest * seconds);
    expect(rested).toMatchObject({ left: 0, heap: 0, runs: undefined });
    expect(rested.done).toBeCloseTo(1);
  });

  it('is fed by somebody who never jumps, and is back at the tray whenever it stops', () => {
    let last: Spot | undefined, runs: number | undefined;
    for (const t of steps(0.1).slice(0, 12000)) {
      const now = threshedAt(plan, t).runs;
      const { at } = feederAt(plan, now);
      // It may go on to the next load without a break; they do as well.
      if (last && !(runs !== undefined && now !== undefined && now < runs))
        expect(Math.hypot(at[0] - last[0], at[1] - last[1])).toBeLessThan(0.3);
      [last, runs] = [at, now];
    }
    const [x, y] = feederAt(plan, undefined).at;
    expect([x, y]).toEqual(cornerPlace(plan, PLACES.tray));
  });

  it('is only there on a map that leans, and heard and dusty only while somebody works it', () => {
    expect(see(busy, { leans: false })).toEqual({});
    expect(see(busy, { wide: 3 })).toEqual({});
    const now = see(busy);
    expect(now.places).toHaveLength(1);
    expect(now.places![0]!.kind).toBe('thresher');
    expect(now.seen).toEqual(['thresher']);
    expect(now.fastest).toBeGreaterThan(1);
    expect(now.added).toHaveLength(1);
    expect(now.added![0]!.fieldLabel).toMatch(/feeding a rice thresher \(simulated\)/);
    const off = [placeIn(farm, now.added![0]!), cornerPlace(plan, PLACES.middle)];
    expect(Math.hypot(off[0]![0] - off[1]![0], off[0]![1] - off[1]![1])).toBeLessThan(3);
    const night = see(busy, { out: () => false });
    expect(night.places).toEqual([]);
    expect(night.added).toEqual([]);
    // It stands there all the same, with all that it has done.
    expect(night.touches!.length).toBe(now.touches!.length - 1);
    expect(night.fastest).toBeUndefined();
  });

  it('throws its straw over the ground, onto the heap', () => {
    const arc = see(busy).touches!.find(({ layer }) => layer === 'over')!;
    const marks: { at: Spot; up: number }[] = [];
    const pen = { wide: 0.1, tall: 0.17, mark: (_: string, x: number, y: number, __: number, ___?: boolean, up = 0) => marks.push({ at: [x * 0.1, y * 0.17], up }) }; // prettier-ignore
    arc.draw!(pen as unknown as Pen);
    expect(marks.length).toBeGreaterThan(15);
    const far = marks.map(({ at }) => Math.hypot(...at));
    expect(Math.max(...far)).toBeGreaterThan(3);
    expect(Math.max(...far)).toBeLessThan(7);
    // Up first, and down on the heap.
    const highest = marks.reduce((most, one) => (one.up > most.up ? one : most));
    expect(highest.up).toBeGreaterThan(2);
    expect(Math.hypot(...highest.at)).toBeLessThan(3.5);
    expect(marks.every(({ up }) => up > 0.5)).toBe(true);
  });

  it('answers a click on it with straw, and whoever feeds it looks up', () => {
    const crew = new Threshers(new Reapers());
    const scene = fieldOn(farm, { time: start + busy, wide: 0.1, tall: 0.17, leans: true });
    crew.update(scene);
    const at = ground.mapIn(farm, cornerPlace(plan, PLACES.middle));
    expect(crew.minds(at)).toBe(true);
    expect(crew.minds(ground.mapIn(farm, cornerPlace(plan, [20, 20])))).toBe(false);
    const before = crew.update(scene).touches!.length;
    crew.poke(at);
    const now = crew.update({ ...scene, time: scene.time + 0.1 });
    expect(now.touches!.length).toBe(before + 1);
    expect(now.added![0]!.emoji).toMatchObject({ mood: 'harvest', poke: true });
    crew.clear();
    expect(crew.minds(at)).toBe(false);
  });

  it('is drawn as one block with its engine at one end and its spout at the other', () => {
    for (const [cols, rows] of [
      [19, 9],
      [9, 17],
      [5, 3],
      [1, 1],
    ] as const)
      // prettier-ignore
      for (const part of ['wheels', 'side', 'top'] as const)
        for (const [glyphs, roles] of machineArt(cols, rows, part, 1)) {
          expect(glyphs).toHaveLength(cols);
          expect(roles).toHaveLength(cols);
        }
    const [west, east] = ([-1, 1] as const).map((end) => machineArt(19, 9, 'top', end)[4]![0]);
    expect(west).toMatch(/^%@.*H$/);
    expect(east).toMatch(/^H.*@%$/);
  });
});

it('leaves the reapers a stack that shrinks, and changes nothing on a flat map', () => {
  const lying = (leans: boolean, t = busy) =>
    new Reapers().update(fieldOn(farm, { time: start + t, wide: 0.1, tall: 0.17, leans }));
  expect(lying(false).touches!.some(({ high }) => high !== undefined)).toBe(false);
  expect(lying(true).touches!.some(({ high }) => (high ?? 0) > 0)).toBe(true);
  expect(lying(true).added).toEqual(lying(false).added);
});

it('has whoever picks corn step in among it, but only on a map that leans', () => {
  const corn = farmWith('pick');
  const picks = planOf(corn, 'pick');
  const begins = picks.round - roundAt(corn, 'pick', 0);
  let deepest = 0;
  for (let t = 100; t < 400; t += 3) {
    const at = (leans: boolean) => new Reapers().update(fieldOn(corn, { time: begins + t, wide: 0.1, tall: 0.17, leans })).added!.map((agent) => placeIn(corn, agent)); // prettier-ignore
    const [flat, stood] = [at(false), at(true)];
    expect(stood).toHaveLength(flat.length);
    for (const [i, [x, y]] of flat.entries())
      deepest = Math.max(deepest, Math.hypot(stood[i]![0] - x, stood[i]![1] - y));
  }
  expect(deepest).toBeGreaterThan(1.5);
  expect(deepest).toBeLessThan(2.5);
});
