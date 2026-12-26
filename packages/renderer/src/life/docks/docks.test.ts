import { beforeEach, describe, expect, it } from 'vitest';
import type { Facing, LoadingYard } from '@atlas/shared';
import { lngLatToTile } from '../../raster/geometry';
import { activityLevels } from '../config';
import type { VisibleAgent } from '../simulate';
import { at, home, homePm, serviceTown } from '../testing/service';
import { Paint, VEHICLES } from '../vehicles';
import { Plan } from './plan';

const place = (x: number, y: number) => at([x, y]);
const facing = (x: number, y: number, way: number) => [...place(x, y), way] as Facing;
/** South of a street that runs east, before a wall still farther south: they come from the west, and leave to the east. */
const YARD: LoadingYard = {
  id: 'yard',
  in: facing(262, 101.5, 0),
  out: facing(345, 101.5, 0),
  row: { from: place(285, 118), to: place(318, 118), bays: 4, way: -Math.PI / 2 },
  ...{ lane: 9, wall: 11, craft: 'container', forklifts: 2, hours: [6, 20] },
};
/** The same right at the street, whose lane they back up from, before a wall so near that they are emptied from the side. */
const STORE: LoadingYard = {
  ...YARD,
  row: { from: place(285, 110), to: place(303, 110), bays: 3, way: -Math.PI / 2 },
  ...{ lane: 8.5, wall: 5.5, craft: 'truck', forklifts: 1 },
};
/** One before a factory, whose trucks are all red and leave with what it makes. */
const FACTORY: LoadingYard = { ...YARD, craft: 'truck', loads: true, paint: 'red' };
const STREETS = [
  { id: 'road', points: [[20, 100], [180, 100], [440, 100], [580, 100]] as const }, // prettier-ignore
  { id: 'west', points: [[180, 20], [180, 100], [180, 240]] as const }, // prettier-ignore
  { id: 'east', points: [[440, 20], [440, 100], [440, 240]] as const }, // prettier-ignore
];
const VIEW = [220, 40, 400, 180] as const;

let t: ReturnType<typeof serviceTown>;
beforeEach(() => {
  t = serviceTown(STREETS, VIEW);
  t.env = { rain: 0, minutes: 600, today: 20_000 };
  t.world.setGrounds({ docks: [YARD] });
});
const seen = () => t.world.visible(19, activityLevels(1), at([300, 110]), undefined, undefined, 1).filter(({ vehicle, fieldLabel }) => vehicle && fieldLabel); // prettier-ignore
const spot = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>) => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return [x / homePm, y / homePm] as const;
};
/** Circles along a body are as good as its outline. */
const discs = (agent: VisibleAgent) => {
  const [[x, y], [ax, ay]] = [spot(agent), spot({ lng: agent.ahead![0], lat: agent.ahead![1] })];
  const { length, width } = VEHICLES[agent.vehicle!],
    round = width / 2 - 0.05,
    off = length / 2 - round,
    long = Math.hypot(ax - x, ay - y);
  return [-1, -0.5, 0, 0.5, 1].map((by) => [x + ((ax - x) / long) * by * off, y + ((ay - y) / long) * by * off, round] as const); // prettier-ignore
};
type Discs = ReturnType<typeof discs>;
const touch = (one: Discs, other: Discs) => one.some(([x, y, r]) => other.some(([ox, oy, or]) => Math.hypot(x - ox, y - oy) < r + or)); // prettier-ignore
const trucks = () => t.lives().flatMap(({ movers }) => movers.filter(({ service }) => service));

describe.each([
  ['a warehouse', YARD],
  ['a store', STORE],
  ['a factory', FACTORY],
] as const)('%s', (_, yard) => {
  it('has trucks come, be emptied or loaded by forklifts, and leave; nobody touches or jumps', () => {
    t.world.setGrounds({ docks: [yard] });
    const labels = new Set<string>(),
      wrong: string[] = [];
    let last = new Map<number, readonly [number, number]>();
    for (let time = 0; time < 300; time += 0.2) {
      t.step(0.1);
      t.step(0.1);
      const all = seen(),
        here: typeof last = new Map();
      for (const agent of all) {
        labels.add(agent.fieldLabel!);
        const id = agent.inspectionId ?? agent.drawSeed!,
          [now, was] = [spot(agent), last.get(id)];
        if (was && Math.hypot(now[0] - was[0], now[1] - was[1]) > 1.6) wrong.push(`${agent.fieldLabel} jumps at ${time.toFixed(1)}`); // prettier-ignore
        here.set(id, now);
      }
      last = here;
      const bodies = all.map(discs);
      for (const [i, one] of all.entries())
        for (let k = i + 1; k < all.length; k++) {
          // The forks go under a truck's bed.
          const [a, b] = [one.fieldLabel!, all[k]!.fieldLabel!];
          if (a.startsWith('Forklift') !== b.startsWith('Forklift') && /being (un)?loaded/.test(a + b)) continue; // prettier-ignore
          if (touch(bodies[i]!, bodies[k]!)) wrong.push(`${a} touches ${b} at ${time.toFixed(1)}`);
        }
    }
    expect([...new Set(wrong)]).toEqual([]);
    const name = yard.craft === 'truck' ? 'Delivery truck' : 'Container truck',
      done = yard.loads ? 'loaded' : 'unloaded';
    for (const label of [
      `${name} coming to be ${done}`,
      `${name} backing up to be ${done}`,
      `${name} being ${done}`,
      `${name} starting its engine`,
      `${name} leaving`,
      ...(yard.loads
        ? ['Forklift loading a truck']
        : ['Forklift unloading a truck', 'Forklift taking a pallet in']),
    ])
      expect(labels).toContain(`${label} (simulated)`);
  });

  it('has no two bays, doors or ways of the forklifts in one place', () => {
    const plan = new Plan(yard);
    for (const { door, out, pose } of plan.bays) {
      const from = plan.isOut({ door, pose } as (typeof plan.bays)[number], out.spots[0]!);
      expect(from).toBe(false);
      // Short, and without going round in a circle.
      expect(out.length).toBeLessThan(16);
    }
    expect(new Set(plan.bays.map(({ out }) => out.spots.at(-1)!.map((v) => v.toFixed(1)).join())).size).toBe(yard.row.bays); // prettier-ignore
  });
});

describe('a loading yard', () => {
  it('has trucks in some of its bays as one comes there, and one bay free', () => {
    t.step();
    const all = seen();
    expect(all.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThan(4);
    expect(all.every(({ parked, vehicle }) => parked && vehicle === 'container')).toBe(true);
  });

  it('has trucks of one color come empty to a factory, and leave with what forklifts bring out', () => {
    t.world.setGrounds({ docks: [FACTORY] });
    const hauls = new Map<string, Set<string | undefined>>();
    const note = (key: string, hauled?: string) => hauls.set(key, (hauls.get(key) ?? new Set()).add(hauled)); // prettier-ignore
    for (let i = 0; i < 3000; i++) {
      t.step(0.1);
      for (const { fieldLabel, hauls, vehicle, paint } of seen()) {
        note(fieldLabel!.split(' (')[0]!, hauls);
        if (vehicle === 'truck') expect(paint).toBe(Paint.red);
      }
    }
    expect([...hauls.get('Delivery truck coming to be loaded')!]).toEqual(['nothing']);
    expect([...hauls.get('Delivery truck leaving')!]).toEqual(['crates']);
    expect(hauls.get('Forklift loading a truck')).toEqual(new Set(['crates', undefined]));
  });

  it('sends its forklifts over a street behind the trucks and holds the traffic meanwhile', () => {
    // Between the trucks and the wall, as inside a plant.
    t = serviceTown([...STREETS, { id: 'inner', points: [[180, 126], [440, 126]] }], VIEW); // prettier-ignore
    t.env = { rain: 0, minutes: 600, today: 20_000 };
    t.world.setGrounds({ docks: [{ ...FACTORY, wall: 13 }] });
    const over = () => seen().some(({ fieldLabel }) => fieldLabel!.startsWith('Forklift'));
    // Somebody is on it right there: they all wait inside for so long.
    t.step();
    const [life] = t.lives();
    const car = t.car(life!.geo.kinds.length - 1, 120, 1, 0.001);
    t.until(over, 40, 0.1);
    expect(over()).toBe(false);
    life!.movers.splice(life!.movers.indexOf(car), 1);
    const held = () => t.lives().some(({ blocks }) => [...blocks.values()].flat().length > 0);
    t.until(over, 60, 0.1);
    expect(over() && held()).toBe(true);
    // Once both are in again it goes on.
    t.until(() => !over() && !held(), 60, 0.1);
    expect(held()).toBe(false);
  });

  it('is closed at night, in a storm and in the past', () => {
    for (const env of [{ minutes: 1300 }, { minutes: 600, windPreset: 'storm' as const }]) {
      t.env = { rain: 0, today: 20_000, ...env };
      for (let i = 0; i < 80; i++) t.step(1);
      expect(seen().every(({ parked }) => parked)).toBe(true);
      expect(seen().some(({ fieldLabel }) => fieldLabel!.includes('being unloaded'))).toBe(false);
      expect(trucks()).toEqual([]);
    }
    t.env = { rain: 0, minutes: 600 };
    t.step();
    expect(seen()).toEqual([]);
  });

  it('takes everyone along when it is turned off, and starts over once nobody has looked', () => {
    t.until(() => trucks().length > 0, 90, 0.1);
    t.look([200, 1200, 400, 1400]);
    for (let i = 0; i < 160; i++) t.step(0.1);
    expect(trucks()).toEqual([]);
    t.look(VIEW);
    t.step();
    expect(seen().length).toBeGreaterThan(0);
    t.until(() => trucks().length > 0, 90, 0.1);
    t.world.setGrounds({});
    t.step();
    expect(seen()).toEqual([]);
    expect(trucks()).toEqual([]);
  });

  it('leaves nothing in the way on a street that comes back into view', () => {
    const [life] = t.lives();
    t.until(() => life!.blocks.size > 0, 90, 0.1);
    const tiles = t.world.activeEntries();
    expect(tiles).toHaveLength(1);
    t.world.sync([]);
    t.world.setGrounds({});
    t.world.sync(tiles);
    expect(t.lives()[0]).toBe(life);
    expect(life!.blocks.size).toBe(0);
  });

  it('answers a click on a truck and on a forklift', () => {
    t.until(() => seen().some(({ vehicle }) => vehicle === 'forklift'), 60, 0.1);
    const [docks] = t.world.docks!;
    const { lorries, forklifts } = docks as unknown as { lorries: object[]; forklifts: object[] };
    expect(docks!.tapped(lorries[0]!)?.mood).toBe('wave');
    expect(docks!.tapped(forklifts[0]!)).toBeDefined();
    expect(docks!.tapped({})).toBeUndefined();
  });
});
