import { expect, it } from 'vitest';
import { lotHeight, sinceCut } from '../life/empty-lots';
import { LotFront, LotKind } from '../raster/empty-lots';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { metersTo, placeAt, sceneOn, tileOn } from './frog-testing';
import { played, yearOf } from './orchard-testing';
import { CUTTER, LotCutters } from './lot-cutters';
import type { WildScene } from './scene';

const WIDE = 5,
  DEEP = 14,
  SEED = 4242;
/** A lot in the middle of the view, its front to the north. */
const here = (kind: number = LotKind.grass, seed = SEED) => {
  const one = tileOn({});
  const [front, back] = [placeAt(0, 0), placeAt(0, DEEP)].map((at) => lngLatToTile(one.tile, ...at)) as [{ x: number; y: number }, { x: number; y: number }]; // prettier-ignore
  one.life.lots = Float32Array.from([front.x, front.y, back.x, back.y, WIDE, kind, LotFront.open, seed, DEEP, 0]); // prettier-ignore
  expect(Math.hypot(back.x - front.x, back.y - front.y) * metersPerUnit(one.tile)).toBeCloseTo(DEEP, 0); // prettier-ignore
  return [one];
};
const on = (lotDay: number | undefined, more: Parameters<typeof sceneOn>[1] = {}): WildScene =>
  sceneOn(() => 'terrain', {
    ...{ year: yearOf({ overgrown: 1 }), tiles: here(), lotDay, clock: 1 },
    ...more,
  });
/** A day on which somebody comes to it. */
const day = Array.from({ length: 3000 }, (_, i) => 20_000 + i).find(
  (lotDay) =>
    lotHeight(sinceCut(SEED, lotDay), 1) >= CUTTER.high &&
    new LotCutters().update(on(lotDay)).added,
)!;
const scene = (more?: Parameters<typeof sceneOn>[1]) => on(day, more);

it('goes over a lot lane by lane, heard as long as he cuts, and leaves it cut', () => {
  const them = new LotCutters();
  const { frames, cues } = played(them, scene(), 180);
  const men = frames.map(({ added }) => added![0]!);
  let was = metersTo([men[0]!.lng, men[0]!.lat]);
  for (const { lng, lat } of men) {
    const [x, y] = metersTo([lng, lat]);
    expect(Math.abs(x)).toBeLessThan(WIDE);
    expect(y).toBeGreaterThan(-0.1);
    expect(y).toBeLessThan(DEEP + 0.1);
    // A pace, or a step over to the next lane.
    expect(Math.hypot(x - was[0], y - was[1])).toBeLessThan(2.1);
    was = [x, y];
  }
  const [cut] = them.cuts;
  expect(cut).toMatchObject({ seed: SEED, day, done: 1 });
  // The clippings fly only while he cuts, and the engine is still once all is done.
  expect(men[1]).toMatchObject({ kind: 'person', work: 'mow' });
  const glad = men.filter(({ emoji }) => emoji?.mood === 'relaxed');
  expect(glad.length / 20).toBeCloseTo(CUTTER.rests, 0);
  expect(men.at(-1)).toMatchObject({ carries: 'mow' });
  expect(men.at(-1)!.emoji).toBeUndefined();
  expect(frames.at(-1)!.marks).toEqual([]);
  expect(cues.every(({ kind }) => kind === 'trimmer')).toBe(true);
  const cutting = frames.filter(({ marks }) => marks.length).length / 20;
  expect(cues.length).toBeGreaterThan((0.8 * cutting) / CUTTER.hums);
  expect(cues.length).toBeLessThanOrEqual(cutting / CUTTER.hums + 4);
  // Nobody comes to it again that week.
  them.clear();
  expect(them.update(scene({ clock: 400, lotDay: day + 2 })).added).toBeUndefined();
});

it('comes to nothing but tall grass, by day, when it is dry, close up and in our own time', () => {
  const none = (more: Parameters<typeof scene>[0]) =>
    expect(new LotCutters().update(scene(more)).added).toBeUndefined();
  expect(new LotCutters().update(scene()).added).toBeDefined();
  none({ tiles: here(LotKind.rubble) });
  none({ tiles: here(LotKind.trucks) });
  none({ tiles: [] });
  none({ minutes: 20 * 60, sunAltitude: -20 });
  none({ rain: 0.5 });
  none({ zoom: 16 });
  none({ lotDay: undefined });
  none({ year: yearOf() });
  none({ year: yearOf({ overgrown: 0 }) });
});

it('goes on where he was after a shower, and goes home when it gets dark', () => {
  const them = new LotCutters();
  played(them, scene(), 5);
  const { done } = them.cuts[0]!;
  const wet = played(them, scene({ rain: 0.5 }), 5, 5);
  expect(wet.last.added![0]).toMatchObject({ carries: 'mow' });
  expect(wet.cues).toEqual([]);
  expect(them.cuts[0]!.done).toBe(done);
  expect(played(them, scene({ minutes: 20 * 60, sunAltitude: -20 }), 1, 10).last.added).toBeUndefined(); // prettier-ignore
});

it('is still at it when the visitor comes back to a lot that is half done', () => {
  const them = new LotCutters();
  played(them, scene(), 10);
  const { done } = them.cuts[0]!;
  expect(played(them, scene({ zoom: 16 }), 3, 10).last.added).toBeUndefined();
  expect(played(them, scene(), 5, 13).last.added![0]).toMatchObject({ kind: 'person' });
  expect(them.cuts).toHaveLength(1);
  expect(them.cuts[0]!.done).toBeGreaterThan(done);
});
