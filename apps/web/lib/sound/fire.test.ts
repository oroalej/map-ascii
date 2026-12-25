// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { carryOf } from './carry';
import { Blaze } from './fire';
import { calls, crowds, loopLevels, SHOT_GAIN } from './mix';
import { scene } from './scene.test-utils';
import { recordingsOf } from './recordings';
import type { LoopName } from './synth';
import { answer, byItself } from './taps';

type Place = Surroundings['places'][number];
const METER = 1 / 111_200;
const place = (kind: Place['kind'], force?: number, east = 0): Place => ({
  ...{ kind, lng: east * METER, lat: 0 },
  ...(force !== undefined && { force }),
});
const gain = (name: LoopName, places: Place[], zoom = 19) =>
  loopLevels(scene({ places, zoom })).get(name)?.gain ?? 0;

it('crackles from the first flames on, and roars only at its worst', () => {
  const heats = [0.15, 0.4, 0.7, 1].map((heat) => [place('fire', heat)]);
  const crackle = heats.map((at) => gain('fireCrackle', at));
  const roar = heats.map((at) => gain('fireRoar', at));
  expect(crackle[0]).toBeGreaterThan(0.02);
  expect(crackle).toEqual([...crackle].sort((a, b) => a - b));
  expect(roar[0]).toBe(0);
  expect(roar[1]).toBeLessThan(0.5 * crackle[1]!);
  expect(roar[3]).toBeGreaterThan(0.7 * crackle[3]!);
  // From the next street there is a little of it, and nothing farther off or from up high.
  expect(gain('fireCrackle', [place('fire', 1, 70)])).toBeLessThan(0.4 * crackle[3]!);
  expect(gain('fireCrackle', [place('fire', 1, 140)])).toBe(0);
  expect(gain('fireCrackle', [place('fire', 1)], 14)).toBeLessThan(0.15 * crackle[3]!);
});

it('crackles in the stubble, but never roars there', () => {
  expect(gain('fireCrackle', [place('stubble', 1)])).toBeGreaterThan(0.02);
  expect(gain('fireRoar', [place('stubble', 1)])).toBe(0);
});

it('has a thresher chug at the edge of its field, no louder than a boat', () => {
  expect(gain('motorboat', [place('thresher', 1)])).toBeGreaterThan(0.02);
  expect(gain('motorboat', [place('thresher', 1)])).toBeLessThan(0.3);
  expect(gain('fireCrackle', [place('thresher', 1)])).toBe(0);
});

it('has the water patter below the fire it is for, and leaves out the pump', () => {
  const hoses = [place('hose', 1), place('hose', 1, 8)];
  expect(gain('hose', hoses)).toBeGreaterThan(0.05);
  expect(gain('hose', hoses)).toBeLessThan(gain('fireCrackle', [place('fire', 1)]));
  expect([...crowds(scene({ places: [place('pump', 1)] })).keys()]).toEqual([]);
});

it('sizzles now and then while it steams, less and less often, and never without a pause', () => {
  const steam = (wet: number) => calls(scene({ places: [place('steam', wet)] }))[0]!;
  expect(steam(1)).toMatchObject({ name: 'steam' });
  expect(steam(1).perMinute).toBeLessThan(20);
  expect(steam(0.4).perMinute).toBeLessThan(0.3 * steam(1).perMinute);
  expect(steam(1).gain).toBeLessThan(0.5 * SHOT_GAIN.splash);
  expect(loopLevels(scene({ places: [place('steam', 1)] })).size).toBe(0);
});

it('hears a window burst and a beam come down, from where that is, and not in a year of the past', () => {
  const tap = (did: 'bursts' | 'cracks') => ({ kind: 'fire' as const, did, lng: 0, lat: 0 });
  expect(answer(tap('bursts'))).toEqual([{ name: 'glass' }]);
  expect(answer(tap('cracks'))).toEqual([{ name: 'timber' }]);
  expect([byItself(tap('bursts')), byItself(tap('cracks'))]).toEqual(['glass', 'timber']);
  expect(answer(tap('cracks'), {}, { past: true })).toEqual([]);
  expect(SHOT_GAIN.glass).toBeLessThan(SHOT_GAIN.timber);
  expect(carryOf('glass')).toBeLessThan(carryOf('timber'));
});

it('has several takes of each', () => {
  for (const name of ['steam', 'glass', 'timber'] as const)
    expect(recordingsOf(name)!.length, name).toBeGreaterThan(3);
  for (const name of ['fireCrackle', 'fireRoar', 'hose'] as const)
    for (const [, lap] of recordingsOf(name)!) expect(lap, name).toBeGreaterThan(8);
});

it('cheers once, when the water has put it out', () => {
  const blaze = new Blaze();
  const looks: Place[][] = [
    [place('fire', 1)],
    [place('fire', 0.8), place('hose', 1), place('steam', 0.5)],
    // The hose rests for a moment.
    [place('fire', 0.2), place('steam', 1)],
    [place('steam', 1)],
    [place('steam', 0.9)],
    [],
  ];
  const heard = looks.map((places, i) =>
    blaze.step(scene({ places }), i / 4).map(({ name }) => name),
  );
  expect(heard).toEqual([[], [], [], ['cheer'], [], []]);
});

it('cheers for none that is only gone from the map, or that nobody fought', () => {
  const after = (...looks: [places: Place[], at: number][]) => {
    const blaze = new Blaze();
    return looks.flatMap(([places, at]) => blaze.step(scene({ places }), at));
  };
  const [fire, hose, steam] = [place('fire', 1), place('hose', 1), place('steam', 1)];
  expect(after([[fire, hose], 0], [[], 0.25])).toEqual([]);
  expect(after([[fire], 0], [[steam], 0.25])).toEqual([]);
  expect(after([[fire, hose], 0], [[steam], 9])).toEqual([]);
});
