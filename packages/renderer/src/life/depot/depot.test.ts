import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Depot, Facing } from '@atlas/shared';
import { lngLatToTile } from '../../raster/geometry';
import { activityLevels } from '../config';
import type { VisibleAgent } from '../simulate';
import { at, home, homePm, serviceTown } from '../testing/service';
import type { Call } from './calls';
import { Loader, LOADS } from './loader';
import { Plan } from './plan';

const place = (x: number, y: number) => at([x, y]);
const facing = (x: number, y: number, way: number) => [...place(x, y), way] as Facing;
const ring = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => place(x, y)); // prettier-ignore
/** South of a street that runs east: they come in from the east, and leave that way. */
const DEPOT: Depot = {
  id: 'yard-1',
  yard: ring([[230, 92], [345, 92], [345, 135], [230, 135]]), // prettier-ignore
  bare: ring([[232, 104], [340, 104], [340, 130], [232, 130]]), // prettier-ignore
  in: facing(307, 98.5, Math.PI),
  out: facing(328, 101.5, 0),
  loads: facing(312, 109, 0),
  digger: facing(314, 116, -0.944),
  row: {
    from: place(291, 117),
    to: place(241, 117),
    crafts: ['dumptruck', 'dumptruck', 'grader', 'dumptruck', 'roller', 'bulldozer'],
    way: -Math.PI / 2,
  },
  lane: 8,
  hours: [6, 18],
  heap: 0,
  stands: [{ craft: 'excavator', at: facing(336, 124, 0) }],
  things: [
    { kind: 'gravel', at: facing(321.5, 120.5, 0), long: 8, wide: 7 },
    { kind: 'floodlight', at: facing(300, 128, 0), long: 1, wide: 1 },
  ],
};
const STREETS = [
  { id: 'road', points: [[20, 100], [180, 100], [440, 100], [580, 100]] as const }, // prettier-ignore
  { id: 'west', points: [[180, 20], [180, 100], [180, 240]] as const }, // prettier-ignore
  { id: 'east', points: [[440, 20], [440, 100], [440, 240]] as const }, // prettier-ignore
];
const YARD = [200, 40, 400, 180] as const;

let t: ReturnType<typeof serviceTown>;
beforeEach(() => {
  t = serviceTown(STREETS, YARD);
  t.env = { rain: 0, minutes: 600, today: 20_000 };
  t.world.setGrounds({ depots: [DEPOT] });
});
const needs = (...calls: Call[]) => {
  const world = (t.world.depots[0] as unknown as { world: { calls: () => Call[]; tell: () => void } }).world; // prettier-ignore
  world.calls = () => calls;
  return vi.spyOn(world, 'tell');
};
const seen = () => t.world.visible(19, activityLevels(1), at([300, 110]), undefined, undefined, 1).filter(({ vehicle, prop }) => vehicle || prop === 'works'); // prettier-ignore
const spot = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>) => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return [x / homePm, y / homePm] as const;
};
const LONG = { dumptruck: 7.5, grader: 8.9, excavator: 4.6, bulldozer: 6.2, roller: 5 } as Record<string, number>; // prettier-ignore
/** Circles along a body are as good as its outline. */
const discs = (agent: VisibleAgent) => {
  const [[x, y], [ax, ay]] = [spot(agent), spot({ lng: agent.ahead![0], lat: agent.ahead![1] })];
  const off = LONG[agent.vehicle!]! / 2 - 1.2,
    long = Math.hypot(ax - x, ay - y);
  return [-1, -0.5, 0, 0.5, 1].map((by) => [x + ((ax - x) / long) * by * off, y + ((ay - y) / long) * by * off] as const); // prettier-ignore
};
type Discs = ReturnType<typeof discs>;
const touch = (one: Discs, other: Discs) => one.some(([x, y]) => other.some(([ox, oy]) => Math.hypot(x - ox, y - oy) < 2.3)); // prettier-ignore
const trucks = () => t.lives().flatMap(({ movers }) => movers.filter(({ vehicle }) => vehicle === 'dumptruck' || vehicle === 'grader')); // prettier-ignore

describe('the yard', () => {
  it('is at work as one comes there: a truck is loaded, the others stand in their row', () => {
    t.step();
    const all = seen();
    const labels = all.map(({ fieldLabel }) => fieldLabel);
    expect(labels).toContain('Dump truck being loaded (simulated)');
    expect(labels).toContain('Gravel (simulated)');
    expect(all.filter(({ vehicle, parked }) => vehicle && parked)).toHaveLength(6);
    expect(all.find(({ works }) => works?.kind === 'floodlight')?.works?.lamp).toBe(true);
    expect(all.filter(({ arm }) => arm)).toHaveLength(2);
  });

  it('has them loaded, leave, and come back into their bays; nobody touches or jumps', () => {
    const labels = new Set<string>(),
      loads = new Set<string>();
    const wrong: string[] = [];
    const on = new Set<string | undefined>();
    let last = new Map<number, readonly [number, number]>();
    for (let time = 0; time < 240; time += 0.2) {
      t.step(0.1);
      t.step(0.1);
      for (const { service, vehicle } of trucks()) if (service) on.add(vehicle);
      const all = seen().filter(({ vehicle }) => vehicle && vehicle in LONG);
      const here: typeof last = new Map();
      for (const agent of all) {
        const { fieldLabel = 'on the streets', parked, hauls, inspectionId } = agent;
        labels.add(fieldLabel);
        if (parked) continue;
        if (hauls) loads.add(`${fieldLabel} ${hauls}`);
        const [now, was] = [spot(agent), last.get(inspectionId!)];
        if (was && Math.hypot(now[0] - was[0], now[1] - was[1]) > 2) wrong.push(`${fieldLabel} jumps at ${time.toFixed(1)}`); // prettier-ignore
        here.set(inspectionId!, now);
      }
      last = here;
      const bodies = all.map(discs);
      for (const [i, one] of all.entries())
        for (let k = i + 1; k < all.length; k++)
          if ((!one.parked || !all[k]!.parked) && touch(bodies[i]!, bodies[k]!))
            wrong.push(`${one.fieldLabel} touches ${all[k]!.fieldLabel} at ${time.toFixed(1)}`);
    }
    expect(wrong).toEqual([]);
    for (const part of [
      'being loaded',
      'leaving the yard',
      'back in the yard',
      'backing into its place',
      'starting its engine',
    ])
      // prettier-ignore
      expect([...labels].some((one) => one.includes(part)), part).toBe(true);
    // Graders get out on the streets as well, for all that these end nowhere.
    expect(on).toEqual(new Set(['dumptruck', 'grader']));
    // It leaves full, and comes back empty.
    expect(loads).toContain('on the streets gravel');
    expect([...loads].filter((one) => one.includes('back'))).toEqual([]);
  });

  it('is closed at night, in a storm and in the past', () => {
    t.env = { ...t.env, minutes: 1300 };
    for (let i = 0; i < 80; i++) t.step(1);
    expect(seen().filter(({ parked, vehicle }) => vehicle && !parked)).toHaveLength(0);
    t.env = { rain: 0, minutes: 600 };
    t.step();
    expect(seen()).toEqual([]);
  });

  it('has nobody in an excavator that rests, for a click', () => {
    t.env = { ...t.env, minutes: 1300 };
    for (let i = 0; i < 80; i++) t.step(0.1);
    const [depot] = t.world.depots,
      { loader } = (depot as unknown as { yard: { loader: Loader } }).yard;
    expect(loader.busy).toBe(false);
    expect(depot!.tapped(loader)).toBeUndefined();
  });

  it('leaves nobody behind when it is turned off with trucks in it and out', () => {
    t.until(() => trucks().some(({ service }) => service), 60, 0.1);
    t.world.setGrounds({});
    t.step();
    expect(seen()).toEqual([]);
    expect(trucks()).toEqual([]);
  });

  it('starts over once nobody has looked for a while', () => {
    for (let i = 0; i < 20; i++) t.step(0.1);
    t.look([200, 1200, 400, 1400]);
    for (let i = 0; i < 160; i++) t.step(0.1);
    expect(trucks()).toEqual([]);
    t.look(YARD);
    t.step();
    expect(seen().map(({ fieldLabel }) => fieldLabel)).toContain('Dump truck being loaded (simulated)'); // prettier-ignore
  });
});

describe('who needs a truck', () => {
  const crew: Call = { id: 'repair/1', at: place(230, 98.5), hauls: 'soil', takes: true, beside: [-1, 0] }; // prettier-ignore

  it('gets one from the yard, which takes the soil away and brings none back with it', () => {
    const tell = needs(crew);
    const loads = new Set<string>();
    let there = 0;
    t.until(
      () => !!there && !trucks().some(({ service }) => service),
      260,
      0.1,
      () => {
        for (const m of trucks()) {
          loads.add(`${m.service ? 'sent' : 'yard'} ${m.hauls}`);
          if (m.service && Math.abs(m.x / homePm - 230) < 6 && (m.v ?? 0) < 0.2 * homePm) there += 0.1; // prettier-ignore
        }
      },
    );
    expect(tell).toHaveBeenCalledWith(crew, 'comes');
    expect(there).toBeGreaterThan(5);
    expect(there).toBeLessThan(14);
    expect(loads).toContain('sent soil');
  });

  it('gets one from the side where the yard is while that is out of view, and it goes back there', () => {
    t.look([20, 40, 150, 180]);
    const call = { ...crew, at: place(120, 98.5) };
    needs(call);
    const came: number[] = [];
    t.until(
      () => came.length > 0 && !trucks().length,
      140,
      0.1,
      () => came.push(...trucks().map(({ x }) => x / homePm)),
    );
    expect(came[0]).toBeGreaterThan(150);
    expect(Math.min(...came)).toBeLessThan(120);
    expect(came.at(-1)).toBeGreaterThan(150);
    expect(trucks()).toEqual([]);
    // The same crew isn't asked again at once.
    for (let i = 0; i < 60; i++) t.step(0.1);
    expect(trucks()).toEqual([]);
  });

  it('has none stand before the gate when there is no place for it in the yard', () => {
    // Two were sent while nobody saw the yard, so there all places are taken.
    t.look([20, 40, 150, 180]);
    needs({ ...crew, at: place(120, 98.5) }, { ...crew, id: 'repair/2', at: place(60, 98.5) });
    t.until(() => trucks().length > 0, 60, 0.1);
    t.look(YARD);
    const slow = new Map<unknown, number>();
    let most = 0;
    t.until(() => false, 200, 0.1, () => {
      for (const m of trucks()) {
        const stands = (m.v ?? 0) < 0.3 * homePm ? (slow.get(m) ?? 0) + 0.1 : 0;
        slow.set(m, stands);
        most = Math.max(most, stands);
      }
    }); // prettier-ignore
    expect(most).toBeLessThan(30);
  });

  it('drives on if it is no longer needed once it gets there', () => {
    t.look([20, 40, 150, 180]);
    const world = (t.world.depots[0] as unknown as { world: { calls: () => Call[] } }).world;
    needs({ ...crew, at: place(100, 98.5) });
    t.until(() => trucks().length > 0, 60, 0.1);
    world.calls = () => [];
    const loads: unknown[] = [];
    let slowest = Infinity;
    t.until(() => !trucks().length, 120, 0.1, () => {
      for (const { x, v, hauls } of trucks()) {
        loads.push(hauls);
        if (Math.abs(x / homePm - 100) < 8) slowest = Math.min(slowest, v! / homePm);
      }
    }); // prettier-ignore
    expect(trucks()).toEqual([]);
    expect(loads.filter(Boolean)).toEqual([]);
    expect(slowest).toBeGreaterThan(1);
  });

  it('has a branch lifted at the curb', () => {
    t.look([20, 40, 150, 180]);
    const branch: Call = { id: 'b', at: place(120, 107), hauls: 'branches', takes: true };
    const tell = needs(branch);
    const loads: unknown[] = [];
    t.until(() => loads.includes('branches'), 120, 0.1, () => loads.push(...trucks().map(({ hauls }) => hauls))); // prettier-ignore
    expect(loads).toContain('branches');
    expect(tell).toHaveBeenCalledWith(branch, 'there');
  });

  it('gets none where the pack has no yard', () => {
    t.world.setGrounds({ landfills: [] });
    expect(t.world.depots).toEqual([]);
    t.step();
    expect(seen()).toEqual([]);
  });
});

describe('the yard of the power company', () => {
  const POWER: Depot = {
    ...{ ...DEPOT, id: 'power', serves: 'power', stands: [] },
    row: { ...DEPOT.row, crafts: ['linetruck', 'linetruck', null, 'linetruck'] },
    things: [
      { kind: 'reels', at: facing(321.5, 120.5, 0), long: 9, wide: 2 },
      { kind: 'poles', at: facing(270, 128, 0), long: 12, wide: 3 },
    ],
  };
  const crews = () => t.lives().flatMap(({ movers }) => movers.filter(({ vehicle, service }) => vehicle === 'linetruck' && service)); // prettier-ignore
  const down = { id: 1, at: place(240, 94), street: place(240, 100) } as const;
  /** Until something is so, s at most. */
  const until = (is: () => boolean, most: number, call?: typeof down) => {
    for (let time = 0; time < most; time += 0.1) {
      t.acts = call && { repair: call };
      t.step(0.1);
      if (is()) return true;
    }
    return false;
  };
  const labels = () => seen().map(({ fieldLabel }) => fieldLabel);
  beforeEach(() => t.world.setGrounds({ depots: [DEPOT, POWER].slice(1) }));

  it('has a crane put reels on a truck, with poles beside them', () => {
    t.step();
    expect(labels()).toContain('Repair truck being loaded (simulated)');
    expect(labels()).toContain('Concrete poles (simulated)');
    expect(seen().filter(({ arm }) => arm)).toMatchObject([{ vehicle: 'linetruck', arm: {} }]);
    expect(until(() => seen().some(({ hauls }) => hauls === 'reel'), 20)).toBe(true);
  });

  it('sends a truck to a line that a storm brought down, at any hour, and it comes home', () => {
    t.env = { ...t.env, minutes: 1300 };
    for (let i = 0; i < 20; i++) t.step(0.1);
    expect(labels().filter((one) => one?.startsWith('Repair truck'))).toHaveLength(3);
    const repair = t.world.repair;
    expect(until(() => crews().length > 0, 40, down)).toBe(true);
    expect(repair.receipt?.state).toBe('coming');
    // It left its place.
    expect(seen().filter(({ parked, arm }) => parked && !arm)).toHaveLength(2);
    expect(until(() => repair.receipt?.state === 'working', 150, down)).toBe(true);
    expect(until(() => repair.receipt?.state === 'done', 60, down)).toBe(true);
    expect(until(() => seen().filter(({ parked, arm }) => parked && !arm).length === 3, 240)).toBe(true); // prettier-ignore
    expect(crews()).toHaveLength(0);
  });

  it('comes in from out of view if it does not get out on the street', () => {
    t.env = { ...t.env, minutes: 1300 };
    const yard = t.world.depots[0] as unknown as { laneAt: () => undefined };
    yard.laneAt = () => undefined;
    const { repair } = t.world;
    expect(until(() => crews().length > 0, 60, down)).toBe(true);
    expect(until(() => repair.receipt?.state === 'working', 150, down)).toBe(true);
  });

  it('waits in its bay while another one drives in, and stays there if nobody needs it any more', () => {
    t.env = { ...t.env, minutes: 1300 };
    t.step();
    const { trips, yard } = t.world.depots[0] as unknown as { trips: unknown[]; yard: { rigs: unknown[] } }; // prettier-ignore
    const other = { rig: { part: 'in', step() {}, mover: {}, pose: { at: [0, 0], way: [1, 0] } }, trip: {} }; // prettier-ignore
    yard.rigs.push(other);
    until(() => false, 5, down);
    expect([trips.length, yard.rigs.length]).toEqual([1, 1]);
    until(() => false, 1);
    expect((t.world.depots[0] as unknown as { trips: unknown[] }).trips).toEqual([]);
    until(() => false, 2, down);
    yard.rigs.length = 0;
    until(() => false, 1, down);
    expect(seen().filter(({ parked, arm }) => parked && !arm)).toHaveLength(2);
  });

  it('gives one that is about to leave anyway the job, and takes it back', () => {
    t.step();
    const { depots } = t.world;
    t.acts = { repair: down };
    t.step();
    const { trips } = depots[0] as unknown as { trips: { id: string; done: boolean }[] };
    expect(trips).toMatchObject([{ id: 'line/1', done: false }]);
    t.acts = undefined;
    t.step();
    expect(trips).toMatchObject([{ id: 'line/1', done: true }]);
    expect(until(() => crews().length > 0, 60)).toBe(true);
  });

  it('sends one from the side where it lies while it is out of view, whatever the roads need', () => {
    t.look([20, 40, 150, 180]);
    const spy = vi.spyOn(t.world.service, 'send');
    needs({ id: 'a', at: place(80, 100), hauls: 'soil', takes: true, beside: [1, 0] });
    t.acts = { repair: { ...down, at: place(90, 94), street: place(90, 100) } };
    t.step();
    expect(spy.mock.calls.map(([order]) => order)).toMatchObject([{ id: 'line/1', soon: true, home: POWER.in.slice(0, 2) }]); // prettier-ignore
  });
});

describe('the excavator', () => {
  it('fills a truck with its buckets, carries nothing back, and rests with nobody there', () => {
    const plan = new Plan(DEPOT);
    const loader = new Loader(plan.digger, plan.heap, 7, LOADS.buckets);
    let [time, full] = [0, false];
    for (; time < 60 && !full; time += 0.05) full = loader.step(0.05, plan.loads, true);
    const { digs, over, tips, back, buckets } = LOADS;
    expect(time).toBeCloseTo(buckets * (digs + over + tips + back), 0);
    expect(loader.full).toBe(false);
    for (let i = 0; i < 100; i++) loader.step(0.05, undefined, false);
    expect(loader.busy).toBe(false);
  });
});
