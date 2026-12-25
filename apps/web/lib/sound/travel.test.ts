// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { ground, HALF, scene } from './scene.test-utils';
import { TrainHorns } from './trains';
import { across, heights, NOWHERE, placed, settingOf } from './travel';
import { closeness, hearFrom } from './view';

const LEVEL = { gain: 0.2, pan: 0, near: 0.8 };
const east = (meters: number) => ({ lng: meters / 111_200, lat: 0 });

it('lets the nearest sounds through fog and swallows the far ones', () => {
  const near = (meters: number, fog: number) =>
    closeness(hearFrom(scene({ fog }), east(meters)), 200);
  expect(near(5, 1) / near(5, 0)).toBeGreaterThan(0.95);
  expect(near(60, 1) / near(60, 0)).toBeLessThan(0.6);
  expect(near(100, 1)).toBe(0);
});

it('looks for walls only where something is to be heard, once, and never for what flies', () => {
  let looks = 0;
  const s = scene({ wallsTo: () => (looks++, 20) });
  const from = hearFrom(s, east(80));
  expect(closeness(from, 50)).toBe(0);
  expect(looks).toBe(0);
  const behind = closeness(from, 160);
  closeness(from, 200);
  expect(looks).toBe(1);
  expect(behind).toBeLessThan(closeness(hearFrom(s, east(80), true), 160));
  expect(looks).toBe(1);
});

it('echoes horns and thunder between tall buildings, and not footsteps', () => {
  const downtown = settingOf(scene({ tall: () => 1, ...ground({ building: 0.5 }) }));
  for (const name of ['jeepHorn', 'thunder'] as const)
    expect(placed(name, LEVEL, downtown)).toMatchObject(LEVEL);
  expect(placed('jeepHorn', LEVEL, downtown).echo).toBeGreaterThan(0.5);
  expect(placed('stepConcrete', LEVEL, downtown).echo).toBe(0);
  expect(placed('jeepHorn', LEVEL, NOWHERE)).toEqual({ ...LEVEL, echo: 0 });
});

it('hears them dry and farther off over the fields', () => {
  const fields = settingOf(scene(ground({ farmland: 0.9 })));
  const horn = placed('jeepHorn', LEVEL, fields);
  expect(horn.echo).toBe(0);
  expect(horn.gain).toBeLessThan(LEVEL.gain);
  expect(horn.near).toBeLessThan(LEVEL.near);
  expect(placed('moo', LEVEL, fields)).toEqual({ ...LEVEL, echo: 0 });
  // A park among houses is no field.
  expect(settingOf(scene(ground({ park: 0.6, building: 0.3 }))).open).toBe(0);
  expect(settingOf(scene(ground({ trees: 0.8 }))).open).toBe(0);
});

it('brings what crosses the city as late as it is far, from the way it lies', () => {
  const s = scene();
  const [here, there] = [across(s, east(0), 'bell'), across(s, east(1372), 'bell')];
  expect(here).toEqual({ loud: 1, near: 1, pan: 0, late: 0 });
  expect(there.late).toBeCloseTo(4, 2);
  expect(there.pan).toBe(1);
  // North-east of the view, it is not all the way to the right.
  expect(across(s, { lng: 5 * HALF, lat: 10 * HALF }, 'bell').pan).toBeCloseTo(0.5);
});

it('has only wind left far above the city', () => {
  expect([19, 16.2, 15].map(heights)).toEqual([
    { low: 1, high: 0 },
    { low: 0, high: 0 },
    { low: 0, high: 1 },
  ]);
});

it('follows a train by its horn from one crossing to the next, each once', () => {
  const trains = new TrainHorns();
  const horn = (id: number, meters: number) => ({ id, who: 4, ...east(meters) });
  /** What is heard from `from` s on, and when. */
  const listen = (
    from: number,
    seconds: number,
    trainHorns: Surroundings['trainHorns'],
    over = {},
  ) => {
    const out = [];
    for (let t = from; t < from + seconds; t += 0.25)
      for (const cry of trains.step(scene({ trainHorns, ...over }), 1000 * t, 250))
        out.push({ ...cry, at: t + cry.delay! });
    return out;
  };
  // One that was blown before Sound was turned on.
  expect(listen(0, 5, [horn(1, 900)])).toEqual([]);
  const [far, ...twice] = [...listen(5, 1, [horn(2, 700)]), ...listen(6, 5, [])];
  const [near, ...more] = listen(11, 5, [horn(3, 200)]);
  expect([twice, more]).toEqual([[], []]);
  expect([far!.who, near!.who]).toEqual([4, 4]);
  expect(near!.level.gain).toBeGreaterThan(2 * far!.level.gain);
  expect(far!.at).toBeCloseTo(5 + 700 / 343);
  expect(near!.at).toBeCloseTo(11 + 200 / 343);
  // A world that begins anew counts from the start, even with the same number.
  expect(listen(16, 2, [horn(3, 100)])).toHaveLength(1);
  // Whoever looks away, or at another year, before it gets here doesn't hear it later.
  listen(20, 0.25, [horn(4, 1000)]);
  expect(listen(90, 5, [])).toEqual([]);
  listen(100, 0.25, [horn(5, 1000)]);
  listen(100.25, 0.25, [], { past: true });
  expect(listen(100.5, 5, [])).toEqual([]);
});
