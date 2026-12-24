import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { sceneOn } from './frog-testing';
import { Wildlife } from './index';
import type { Troop, Wild, WildScene } from './scene';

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

it('has each kind know those before it, and passes on what is heard and what the legend lists', () => {
  const [lng, lat] = [123.2, 13.62];
  const someone: VisibleAgent = { kind: 'person', lng, lat, flap: 0 };
  const boat: VisibleAgent = { kind: 'boat', lng, lat, flap: 0 };
  const cue = { kind: 'net', id: 4, lng, lat } as const;
  const met: number[] = [];
  const troop = (wild: Wild): Troop => ({
    update: ({ agents }: WildScene) => (met.push(agents.length), wild),
    clear: () => {},
  });
  const wild = new Wildlife([
    troop({}),
    troop({ added: [boat], cues: [cue], seen: ['net-fishing'] }),
    troop({ changed: new Map([[0, { ...someone, flap: 1 }]]) }),
    troop({ added: [boat], seen: ['hyacinths'] }),
  ]);
  const agents = [someone];
  const all = wild.update(sceneOn(() => 'water_river', { agents }));
  expect(met).toEqual([1, 1, 2, 2]);
  expect(all).toEqual([{ ...someone, flap: 1 }, boat, boat]);
  expect(agents).toEqual([someone]);
  expect(wild.cues).toEqual([cue]);
  expect(wild.seen).toEqual(['net-fishing', 'hyacinths']);
  wild.clear();
  expect([wild.cues, wild.seen]).toEqual([[], []]);
});

it('leaves whoever is of our own day out of a past year', () => {
  const [lng, lat] = [123.2, 13.62];
  const boat: VisibleAgent = { kind: 'boat', lng, lat, flap: 0 };
  let cleared = 0;
  const troop = (today?: true): Troop => ({
    ...(today && { today }),
    update: () => ({ added: [boat], seen: ['hyacinths'] }),
    clear: () => void cleared++,
  });
  const wild = new Wildlife([troop(), troop(true)]);
  expect(wild.update(sceneOn(() => 'water_river'))).toEqual([boat, boat]);
  expect(wild.update(sceneOn(() => 'water_river', { past: true }))).toEqual([boat]);
  expect(cleared).toBe(1);
  expect(wild.seen).toEqual(['hyacinths']);
});

it('keeps all of them out of a story that keeps today off the map', () => {
  const [lng, lat] = [123.2, 13.62];
  const boat: VisibleAgent = { kind: 'boat', lng, lat, flap: 0 };
  const cue = { kind: 'net', id: 4, lng, lat } as const;
  let cleared = 0;
  const wild = new Wildlife([
    { update: () => ({ added: [boat], cues: [cue] }), clear: () => void cleared++ },
  ]);
  const agents: VisibleAgent[] = [];
  const scene = sceneOn(() => 'water_river', { agents });
  expect(wild.update(scene)).toEqual([boat]);
  expect(wild.update({ ...scene, quiet: true })).toBe(agents);
  expect(wild.cues).toEqual([]);
  // With what was clicked on in the meantime.
  expect(cleared).toBe(1);
});

it('finds those on a river anew when it rises or falls, once that is on screen', () => {
  let [cleared, met, others] = [0, 0, 0];
  const wild = new Wildlife([
    { afloat: true, update: () => (met++, {}), clear: () => void cleared++ },
    { update: () => (others++, {}), clear: () => void cleared++ },
  ]);
  const scene = (more: Partial<WildScene>) => sceneOn(() => 'water_river', more);
  // It has always been that high for all they know.
  const { read } = scene({});
  wild.update(scene({ read, river: 0.5, time: 5 }));
  expect([cleared, met, others]).toEqual([0, 1, 1]);
  wild.update(scene({ read, river: -1, time: 5.02 }));
  wild.update(scene({ read, river: -1, time: 5.04 }));
  expect([cleared, met, others]).toEqual([1, 1, 3]);
  // `sceneOn` reads the screen again.
  wild.update(scene({ river: -1, time: 5.3 }));
  expect([cleared, met, others]).toEqual([1, 2, 4]);
  // Where nothing on screen has changed with it, they don't wait for that.
  wild.update(scene({ read, river: 0, time: 9 }));
  wild.update(scene({ read, river: 0, time: 9.5 }));
  expect([cleared, met]).toEqual([2, 2]);
  wild.update(scene({ read, river: 0, time: 10.1 }));
  expect([cleared, met]).toEqual([2, 3]);
});
