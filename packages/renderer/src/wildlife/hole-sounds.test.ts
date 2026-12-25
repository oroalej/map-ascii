import { expect, it } from 'vitest';
import type { HoleHit } from '../life/potholes';
import type { VisibleAgent } from '../life/simulate';
import { sceneOn } from './frog-testing';
import { HoleSounds } from './hole-sounds';

const [lng, lat] = [123.2, 13.62];
/** A pothole, with what a wheel did to it `at` the simulation's clock, s: 100 or so, not the viewer's 0. */
const hole = (at?: number, hit: Partial<HoleHit> = {}, drawSeed = -7): VisibleAgent => ({
  ...{ kind: 'person', prop: 'works', lng, lat, flap: 0, drawSeed },
  works: {
    ...{ kind: 'pothole', length: 1.2, width: 0.9 },
    ...(at !== undefined && { hit: { at, speed: 8, way: 1, full: 1, reach: 2.4, ...hit } }),
  },
});
const watch = (sounds = new HoleSounds()) => {
  const look = (drawn: number | undefined, ...agents: VisibleAgent[]) =>
    sounds.update(sceneOn(() => 'road_mid', { agents, drawn })).cues ?? [];
  return { sounds, look };
};

it('hears a wheel that splashes through a full hole once, where the hole is', () => {
  const { look } = watch();
  expect(look(99.9, hole())).toEqual([]);
  expect(look(100.05, hole(100))).toEqual([{ kind: 'puddle', id: -7, lng, lat }]);
  for (let drawn = 100.1; drawn < 101.6; drawn += 0.05) expect(look(drawn, hole(100))).toEqual([]);
  // The next one through it is another.
  expect(look(101.6, hole(101.58))).toHaveLength(1);
});

it('hears a thump where nothing splashes, however little water stands in it', () => {
  const { look } = watch();
  const kinds = [
    ...look(100, hole(100, { full: 0, reach: 0 }), hole(99.9, {}, -8)),
    ...look(100.5, hole(100.5, { full: 0.2, reach: 0 }, -9)),
  ].map(({ kind }) => kind);
  expect(kinds).toEqual(['jolt', 'puddle', 'jolt']);
});

it('waits until the wheel that is drawn is there: a hit is known before', () => {
  const { look } = watch();
  expect(look(99.8, hole(100))).toEqual([]);
  expect(look(99.99, hole(100))).toEqual([]);
  expect(look(100.01, hole(100))).toHaveLength(1);
});

it('has nothing of what happened before the hole came into view, also not later', () => {
  const { look } = watch();
  expect(look(100.8, hole(100))).toEqual([]);
  expect(look(100.85, hole(100))).toEqual([]);
  expect(look(100.9)).toEqual([]);
  expect(look(100.95, hole(100))).toEqual([]);
});

it('goes by the simulation’s own clock, and begins anew with it', () => {
  const { sounds, look } = watch();
  expect(look(undefined, hole(100))).toEqual([]);
  expect(look(100, hole(100))).toHaveLength(1);
  // The city is loaded again: its clock is back at 0.
  expect(look(5, hole(5))).toHaveLength(1);
  expect(look(100, hole(100))).toHaveLength(1);
  sounds.clear();
  expect(look(100.1, hole(100))).toHaveLength(1);
});

it('leaves everything else that lies in the street alone', () => {
  const { look } = watch();
  const cone: VisibleAgent = { ...hole(), works: { kind: 'cone', length: 0.4, width: 0.4 } };
  const someone: VisibleAgent = { kind: 'person', lng, lat, flap: 0 };
  expect(look(100, cone, someone, hole())).toEqual([]);
});
