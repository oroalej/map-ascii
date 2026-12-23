import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { sceneOn } from './frog-testing';
import { Wildlife } from './index';

it('gives back the very list it was given while there are no wild animals to add', () => {
  const someone = { kind: 'person', inspectionId: 1, lng: 123.2, lat: 13.62, flap: 0 } as const;
  const agents: VisibleAgent[] = [someone];
  const scene = sceneOn(() => 'paving', { agents });
  const wild = new Wildlife();
  // Or everybody would be put on the grid again in every frame (passes.ts `lifePass`).
  expect(wild.update(scene)).toBe(agents);
  expect(wild.touches).toEqual([]);
});

it('puts them after everyone else, and leaves that list alone', () => {
  const herd = Array.from({ length: 12 }, (_, i): VisibleAgent => {
    const [lng, lat] = [123.2 + 0.0003 * (i - 6), 13.62];
    return { kind: 'person', vehicle: 'carabao', inspectionId: i, lng, lat, ahead: [lng + 1e-5, lat], flap: 0 }; // prettier-ignore
  });
  const agents = [...herd];
  const all = new Wildlife().update(sceneOn(() => 'farmland', { size: [400, 80], agents }));
  expect(agents).toEqual(herd);
  expect(all.length).toBeGreaterThan(herd.length);
  expect(all.slice(0, 12).map(({ inspectionId }) => inspectionId)).toEqual(herd.map((_, i) => i));
  expect(all.slice(12).every(({ bird }) => bird?.species === 'egret')).toBe(true);
});

it('says how fast its birds go only while some are in the air', () => {
  const [lng, lat] = [123.2, 13.62];
  const herd = Array.from({ length: 12 }, (_, i): VisibleAgent => {
    const east = lng + 0.0003 * (i - 6);
    return { kind: 'person', vehicle: 'carabao', inspectionId: i, lng: east, lat, ahead: [east + 1e-5, lat], flap: 0 }; // prettier-ignore
  });
  const wild = new Wildlife();
  const at = (clock: number) =>
    wild.update(sceneOn(() => 'farmland', { size: [400, 80], agents: herd, clock }));
  const egret = at(0).at(-1)!;
  expect(wild.fastest).toBe(0);
  // Somebody clicks next to one.
  wild.poke([egret.lng, egret.lat]);
  for (let clock = 0.05; clock < 1.5; clock += 0.05) at(clock);
  expect(wild.fastest).toBeGreaterThan(5);
  wild.clear();
  expect(wild.fastest).toBe(0);
});
