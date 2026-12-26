import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { metersTo, sceneOn } from '../wildlife/frog-testing';
import type { WildScene } from '../wildlife/scene';
import { PondLife } from './pond-life';
import { bankOf } from './pond-ways';
import { insideOf } from './sheet';
import { GROUND, POND } from './testing';

const VIEW = sceneOn(() => 'water_area', { size: [900, 900], middle: [250, 40], sunAltitude: 40, minutes: 600 }); // prettier-ignore
const { ring } = bankOf(POND.map((at) => GROUND.meters(at)));
const within = ({ lng, lat }: VisibleAgent) =>
  insideOf(ring.slice(0, -1), ...GROUND.meters([lng, lat]));
const play = (them: PondLife, seconds: number, more: Partial<WildScene> = {}, from = 0) =>
  Array.from({ length: seconds * 4 }, (_, i) => {
    const time = from + (i + 1) / 4;
    return them.update({ ...VIEW, clock: time, time, ...more }).added ?? [];
  });
const birds = (added: readonly VisibleAgent[]) => added.filter(({ kind }) => kind === 'bird');
const boat = (added: readonly VisibleAgent[]) => added.find(({ kind }) => kind === 'boat');
const step = (a: VisibleAgent, b: VisibleAgent) => {
  const [[x, y], [u, v]] = [metersTo([a.lng, a.lat]), metersTo([b.lng, b.lat])];
  return Math.hypot(x - u, y - v);
};

it('paddles round the pond on its water, and egrets stand on its bank or fly over it', () => {
  const frames = play(new PondLife([POND], GROUND), 300);
  let last: VisibleAgent | undefined;
  for (const added of frames) {
    const now = boat(added)!;
    expect(within(now)).toBeGreaterThan(5);
    if (last) expect(step(now, last)).toBeLessThan(0.3);
    last = now;
    for (const bird of birds(added))
      if (bird.bird!.afoot) expect(within(bird)).toBeCloseTo(-0.35, 1);
  }
  expect(frames[0]!.find(({ aboard }) => aboard)!.people![0]!.figure).toBe('rower');
  const poses = new Set(frames.flatMap((added) => birds(added).map(({ bird }) => !!bird!.afoot)));
  expect(poses).toEqual(new Set([true, false]));
});

it('brings the boat to the bank in the evening, where it lies empty, and sends the egrets off', () => {
  const them = new PondLife([POND], GROUND);
  const before = play(them, 5).at(-1)!;
  const evening = play(them, 90, { minutes: 1100, sunAltitude: -8 }, 5);
  expect(step(boat(evening[0]!)!, boat(before)!)).toBeLessThan(0.6);
  expect(evening.at(-1)!.map(({ kind }) => kind)).toEqual(['boat']);
  expect(within(boat(evening.at(-1)!)!)).toBeLessThan(5);
  // Whoever first looks at night finds it there.
  expect(play(new PondLife([POND], GROUND), 1, { minutes: 1300, sunAltitude: -40 })[0]).toHaveLength(1); // prettier-ignore
});

it('sends the egret that is clicked on to its next place', () => {
  const them = new PondLife([POND], GROUND);
  const now = play(them, 20).at(-1)!;
  const one = birds(now).find(({ bird }) => bird!.afoot)!;
  them.poke([one.lng, one.lat]);
  const after = birds(play(them, 1, {}, 20).at(-1)!).find(({ drawSeed }) => drawSeed === one.drawSeed)!; // prettier-ignore
  expect(after.bird!.afoot).toBeUndefined();
});
