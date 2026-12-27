import { localMetricProjection } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { project } from '../camera';
import { metersPerCssPx } from '../grid';
import { LifeBuilder } from '../life/geometry';
import { left as tile } from '../life/testing/continuity';
import { allLitAfter, cellAt, settledAfter, type Outage } from '../power/outage';
import { sequenceOf } from '../power/sequence';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { LiveTouch, Pen } from '../touch/touches';
import { CHEERED, Cheers, CHEERS } from './cheers';
import type { SightScene } from './sights';

const MIDDLE = 2048;
const lamp = tileToLngLat(tile, { x: MIDDLE, y: MIDDLE });
const { to, from } = localMetricProjection(lamp);

/** Houses of 8 by 7 m, 20 m apart. */
const streets = (() => {
  const builder = new LifeBuilder();
  const meters = metersPerUnit(tile);
  for (let x = -110; x < 110; x += 20)
    for (let y = -70; y < 70; y += 20)
      builder.area(
        'blocked',
        [[[x, y], [x + 8, y], [x + 8, y + 7], [x, y + 7]].map(([a, b]) => ({ x: MIDDLE + a! / meters, y: MIDDLE + b! / meters }))], // prettier-ignore
        false,
      );
  return [{ tile, life: builder.finish() }];
})();

/** A neighborhood of 240 m, whose three blocks from west to east have light again one after another. */
const START = 1000;
const block = (() => {
  const [size, meters] = [120, 2];
  const step = meters / metersPerCssPx({ lng: lamp[0], lat: lamp[1], zoom: 0 });
  const [x, y] = project(...lamp, 0);
  const order = Uint8Array.from({ length: size * size }, (_, i) => 1 + 127 * Math.floor((i % size) / 40)); // prettier-ignore
  return { west: x - 60 * step, north: y - 60 * step, step, size, order, far: 170, steps: 3 };
})();
const sequence = sequenceOf(block, streets);
const outage = (back?: number): Outage => ({
  ...{ id: 5, lamp, since: START, back, fault: { at: lamp, since: START } },
  ...{ block, sequence: () => sequence },
});

const heard = vi.fn<(at: readonly [number, number], houses: number) => void>();
let cheers: Cheers;
beforeEach(() => {
  heard.mockClear();
  cheers = new Cheers(heard);
});
const step = (now: number, back?: number, more: Partial<SightScene> = {}) => {
  const [west, north] = from([-130, 80]);
  const [east, south] = from([130, -80]);
  return cheers.step({
    ...{ now, time: now / 1000, dt: 0.05, lively: true, storm: true, night: 1 },
    ...{ camera: { lng: lamp[0], lat: lamp[1], zoom: 18.2 }, bounds: [west, south, east, north] },
    ...{ outage: outage(back), streets: () => streets },
    ...more,
  } as SightScene);
};
const BACK = 60_000;
/** Which of the three blocks it is in. */
const blockOf = ({ at }: LiveTouch) => Math.floor((to(at)[0] + 120) / 80);

it('has houses of one part after another cheer, once each has its light and its lamps again', () => {
  step(START + CHEERS.sought);
  const began = new Map<number, LiveTouch>();
  const when = new Map<number, number>();
  for (let now = BACK; now < BACK + 14_000; now += 50)
    for (const touch of step(now, BACK))
      if (!began.has(touch.id)) {
        began.set(touch.id, touch);
        when.set(touch.id, now);
        // Their windows are lit by then, and that was a while ago (storm/sparks.test.ts).
        const lit = BACK + settledAfter(outage(), cellAt(block, touch.at));
        expect(now).toBeGreaterThanOrEqual(lit + 1000 * CHEERS.after[0]);
        expect(now).toBeLessThan(lit + CHEERS.turns + 1000 * CHEERS.after[1] + 100);
      }
  const parts = heard.mock.calls.length;
  expect(parts).toBeGreaterThanOrEqual(3);
  expect(parts).toBeLessThanOrEqual(5);
  expect(began.size).toBeGreaterThanOrEqual(3 * parts);
  expect(began.size).toBeLessThanOrEqual(CHEERS.shout * parts);
  expect([...began.values()].filter(({ bubble }) => bubble)).toHaveLength(CHEERS.speak * parts);
  for (const { bubble } of began.values()) if (bubble) expect(bubble).toMatchObject({ says: 'power', sign: true }); // prettier-ignore
  // From west to east, as the light comes back.
  const firsts = [0, 1, 2].map((part) => Math.min(...[...began].filter(([, touch]) => blockOf(touch) === part).map(([id]) => when.get(id)!))); // prettier-ignore
  expect(firsts).toEqual([...firsts].sort((a, b) => a - b));
  // Then they are quiet.
  expect(step(BACK + 14_000, BACK)).toEqual([]);
});

it('shouts twice, all round the roof and off it', () => {
  step(START + CHEERS.sought);
  let shouts = 0;
  let on = false;
  const seen = new Set<string>();
  let id: number | undefined;
  for (let now = BACK; now < BACK + 6000; now += 30) {
    const [touch] = step(now, BACK).filter((one) => id === undefined || one.id === id);
    if (!touch) continue;
    id = touch.id;
    const marks: [string, number, number][] = [];
    touch.draw!({
      ...{ age: touch.age, wide: 1, tall: 1.7, night: 1 },
      mark: (glyph, across, down) => marks.push([glyph, across, down]),
    } as Partial<Pen> as Pen);
    if (marks.length && !on) shouts++;
    on = marks.length > 0;
    for (const [glyph, across, down] of marks) {
      expect(Math.abs(across) > 4 || Math.abs(down * 1.7) > 3.5).toBe(true);
      seen.add(glyph);
    }
  }
  expect(shouts).toBe(CHEERS.times);
  for (const glyph of '-\\|/') expect(seen).toContain(glyph);
});

it('leaves it at that where nobody looks, or once it is news no more', () => {
  step(START + CHEERS.sought);
  expect(step(BACK + 5000, BACK)).toEqual([]);
  expect(heard).not.toHaveBeenCalled();
  cheers.clear();
  step(START + CHEERS.sought, undefined, { lively: false });
  for (let now = BACK; now < BACK + 4000; now += 100)
    expect(step(now, BACK, { camera: { lng: lamp[0], lat: lamp[1], zoom: 15.5 } })).toEqual([]);
});

it('is over before lightning may strike again, which waits for no visitor', () => {
  const own = (storm: boolean) => {
    cheers.clear();
    const more = (back?: number) => ({ storm, outage: { ...outage(back), fault: undefined } });
    step(START + CHEERS.sought, undefined, more());
    let many = 0;
    for (let now = BACK; now < BACK + 6000; now += 100) many += step(now, BACK, more(BACK)).length;
    return many;
  };
  // After a brownout of their own the houses cheer too, but not in a storm.
  expect(own(false)).toBeGreaterThan(0);
  expect(own(true)).toBe(0);

  cheers.clear();
  step(START + CHEERS.sought);
  const over = BACK + allLitAfter(outage()) + 1000 * CHEERED;
  let last = 0;
  for (let now = BACK; now < over + 3000; now += 30)
    for (const { age, draw } of step(now, BACK))
      draw!({ age, wide: 1, tall: 1.7, night: 1, mark: () => (last = now) } as Partial<Pen> as Pen);
  expect(last).toBeGreaterThan(BACK + 2000);
  expect(last).toBeLessThanOrEqual(over);
});
