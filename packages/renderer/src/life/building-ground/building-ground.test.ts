import { describe, expect, it } from 'vitest';
import { isWorked, localMetricProjection, type BuildingGround, type DialogueWork, type Grounds } from '@atlas/shared'; // prettier-ignore
import { insideOf } from '../../grounds/sheet';
import type { GroundTalk } from '../ground-work';
import type { LifeEnv, VisibleAgent } from '../simulate';
import { BuildingWork } from '.';
import { Lanes } from './lanes';
import { SHOVEL, Shovel } from './shovel';

/** The grounds that the first city has: whoever works there has to get by each other and the buildings. */
const [{ sites }] = Object.values(import.meta.glob('../../../../../apps/web/public/tiles/naga.grounds.json', { eager: true, import: 'default' })) as unknown as [Grounds]; // prettier-ignore
const TODAY = Date.UTC(2026, 11, 26) / 86_400_000;
const LONG: Record<string, readonly [long: number, wide: number]> = {
  bulldozer: [6.2, 3],
  dumptruck: [8.4, 2.6],
  excavator: [4.6, 3],
};

function at(ground: BuildingGround, env: Partial<LifeEnv> = {}, depth = 0) {
  const plane = localMetricProjection(ground.ring[0]!);
  const meters = ([lng, lat]: readonly [number, number]) => plane.to([lng, lat]);
  const lngs = ground.ring.map(([lng]) => lng),
    lats = ground.ring.map(([, lat]) => lat);
  let bounds = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)] as const; // prettier-ignore
  const work = new BuildingWork(ground, {
    view: () => ({ bounds }) as never,
    tiles: new Map([
      ['all', { tile: { z: 0, x: 0, y: 0 }, wading: { depth: () => depth } }],
    ]) as never,
  });
  let now = { rain: 0, minutes: 600, today: TODAY, ...env } as LifeEnv;
  const owners = new Map<number, object>();
  return {
    ...{ work, meters, owners },
    step: (dt = 0.1) => work.step(dt, now),
    env: (more: Partial<LifeEnv>) => (now = { ...now, ...more }),
    looks: (to: typeof bounds) => (bounds = to),
    ring: ground.ring.map(meters),
    see(talk?: GroundTalk) {
      const all: VisibleAgent[] = [];
      let i = 0;
      const present = (owner: object, agent: VisibleAgent) => (owners.set(i, owner), { ...agent, inspectionId: i++ }); // prettier-ignore
      work.show(all, 19, undefined, present, talk);
      return all;
    },
  };
}
type Town = ReturnType<typeof at>;
const vehicles = (all: readonly VisibleAgent[]) => all.filter(({ vehicle }) => vehicle);
const things = (all: readonly VisibleAgent[], kind: string) =>
  all.filter(({ works }) => works?.kind === kind);
/** The middle of something, and which way it faces. */
const lies = ({ meters }: Town, { lng, lat, ahead }: VisibleAgent) => {
  const [x, y] = meters([lng, lat]),
    [ax, ay] = meters(ahead!);
  const far = Math.hypot(ax - x, ay - y) || 1;
  return { x, y, hx: (ax - x) / far, hy: (ay - y) / far };
};
/** Circles along a body, as good as its outline. */
const discs = (town: Town, agent: VisibleAgent) => {
  const { x, y, hx, hy } = lies(town, agent),
    [long, wide] = LONG[agent.vehicle!]!,
    off = (long - wide) / 2;
  return [-off, -off / 2, 0, off / 2, off].map((by) => [x + hx * by, y + hy * by] as const);
};

const worked = sites!.filter(isWorked);
describe.each(worked.map((site) => [site.id, site] as const))('at %s', (_, ground) => {
  it('digs, loads, hauls, tips and spreads, and nobody touches, jumps or leaves', () => {
    const town = at(ground);
    const labels = new Set<string>();
    const last: (readonly [number, number])[] = [];
    /** How near anything came to what it may not touch, m, and where. */
    const least = { ring: [9, ''], fence: [9, ''], other: [9, ''], still: [9, ''] } as Record<string, [number, string]>; // prettier-ignore
    const near = (what: string, much: number, name: string) => {
      if (much < least[what]![0]) least[what] = [much, name];
    };
    town.step();
    const lots = things(town.see(), 'lot').map((lot) => ({ ...lies(town, lot), ...lot.works! }));
    for (let i = 0; i < 3500; i++) {
      town.step(0.2);
      const movers = vehicles(town.see()).map((agent) => ({
        ...{ name: agent.fieldLabel!, at: town.meters([agent.lng, agent.lat]) },
        ...{ discs: discs(town, agent), wide: LONG[agent.vehicle!]![1] / 2 },
      }));
      for (const [k, { name, at, discs, wide }] of movers.entries()) {
        const when = `${name} at ${(i * 0.2).toFixed(1)}`;
        labels.add(name);
        const was = last[k];
        if (was) near('still', 1.3 - Math.hypot(at[0] - was[0], at[1] - was[1]), when);
        last[k] = at;
        for (const [x, y] of discs) {
          near('ring', insideOf(town.ring, x, y), when);
          for (const { x: lx, y: ly, hx, hy, length, width } of lots) {
            const [dx, dy] = [x - lx, y - ly];
            near('fence', Math.max(Math.abs(dx * hx + dy * hy) - length / 2, Math.abs(dy * hx - dx * hy) - width / 2) - wide, when); // prettier-ignore
          }
          for (const other of movers.slice(k + 1))
            for (const [ox, oy] of other.discs)
              near('other', Math.hypot(x - ox, y - oy) - wide - other.wide, `${when}, ${other.name}`); // prettier-ignore
        }
      }
    }
    expect(last).toHaveLength(2 + ground.digs.length + ground.trucks);
    for (const [much, when] of Object.values(least)) expect(much, when).toBeGreaterThan(-0.5);
    const did = [...labels].join();
    for (const part of [
      'being loaded',
      'with a load',
      'backing up',
      'tipping',
      'on its way back',
      'digging',
      'spreading earth',
    ])
      // prettier-ignore
      expect(did).toContain(part);
    expect([...labels].every((one) => one.includes('simulated'))).toBe(true);
  });

  it('has its buildings stand apart, inside the fence of the ground', () => {
    const town = at(ground);
    town.step();
    const lots = things(town.see(), 'lot');
    expect(lots.length).toBeGreaterThan(0);
    const corners = lots.map((lot) => {
      const { x, y, hx, hy } = lies(town, lot),
        { length, width } = lot.works!;
      return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + (hx * a! * length - hy * b! * width) / 2, y + (hy * a! * length + hx * b! * width) / 2] as const); // prettier-ignore
    });
    for (const [i, lot] of corners.entries())
      for (const [x, y] of lot) {
        expect(insideOf(town.ring, x, y)).toBeGreaterThan(-1);
        for (const [k, other] of corners.entries())
          if (k !== i) expect(insideOf(other, x, y)).toBeLessThan(0);
      }
  });
});

const [ground] = worked;
it('grows by the days, and has no more to do on a building once it is done', () => {
  const { began, days, storeys } = ground!.buildings[0]!;
  let before = -1;
  for (const share of [0.1, 0.3, 0.6, 0.9, 1.1]) {
    const town = at(ground!, { today: Math.floor(began + share * days) });
    town.step();
    const building = things(town.see(), 'building')[0]!;
    expect(building.works!.high).toBeGreaterThanOrEqual(before);
    before = building.works!.high!;
  }
  expect(before).toBeCloseTo(storeys * 3.2);
  const early = at(ground!, { today: began - 5 });
  early.step();
  expect(things(early.see(), 'building')).toEqual([]);
});

it('rests at night, in rain and in a storm, and is empty in the past', () => {
  for (const env of [
    { minutes: 1200 },
    { rain: 1 },
    { windPreset: 'storm' },
  ] as Partial<LifeEnv>[]) {
    // prettier-ignore
    const town = at(ground!, env);
    for (let i = 0; i < 2400; i++) town.step();
    const all = vehicles(town.see());
    expect(all.length).toBeGreaterThan(2);
    for (const one of all)
      expect(one.parked, `${one.fieldLabel} ${JSON.stringify(env)}`).toBe(true);
    for (const { fieldLabel } of all) expect(fieldLabel).toContain('waiting');
    expect(town.work.tapped(town.owners.get(0)!)).toBeUndefined();
  }
  const town = at(ground!);
  town.step();
  town.env({ today: undefined });
  town.step();
  expect(town.see()).toEqual([]);
});

it('stops while water stands on the ground', () => {
  for (const [depth, waits] of [
    [0.1, false],
    [1, true],
  ] as const) {
    // prettier-ignore
    const town = at(ground!, {}, depth);
    town.step();
    const diggers = town.see().filter(({ vehicle }) => vehicle === 'excavator');
    expect(diggers.every(({ parked }) => parked)).toBe(waits);
  }
});

it('is over once the view has moved on, and keeps others off', () => {
  const town = at(ground!);
  town.step();
  expect(town.see().length).toBeGreaterThan(0);
  const [lng, lat] = ground!.buildings[0]!.at;
  expect(town.work.covers([lng, lat])).toBe(true);
  expect(town.work.covers([lng + 0.01, lat])).toBe(false);
  // Nor is anybody there where nothing of it could be told apart.
  for (let i = 0; i < 140; i++) town.work.step(0.1, { rain: 0, minutes: 600, today: TODAY }, 14); // prettier-ignore
  expect(town.see()).toEqual([]);
  town.step();
  expect(town.see().length).toBeGreaterThan(0);
  town.looks([lng + 0.02, lat, lng + 0.03, lat + 0.01]);
  for (let i = 0; i < 140; i++) town.step();
  expect(town.see()).toEqual([]);
});

it('has drivers talk about the load, the mud and the dust, and answers a click', () => {
  const kinds: DialogueWork[] = ['backing-up', 'loaded', 'dusty', 'muddy'];
  const talk: GroundTalk = {
    lines: new Map(kinds.map((kind) => [kind, [{ id: kind }]])) as never,
    emoji: true,
  };
  const heard = (rain: number) => {
    const town = at(ground!, { rain }),
      said = new Set<string>();
    town.step();
    town.env({ rain: 0 });
    for (let i = 0; i < 9000; i++) {
      town.step();
      for (const { speech } of town.see(talk)) if (speech) said.add(speech.exchangeId);
    }
    return { town, said };
  };
  const { town, said } = heard(0);
  expect([...said].sort()).toEqual(['backing-up', 'dusty', 'loaded']);
  expect(heard(1).said).toContain('muddy');
  const all = vehicles(town.see(talk));
  for (const [i, { vehicle }] of all.entries())
    expect(town.work.tapped(town.owners.get(i)!)?.mood).toBe(vehicle === 'dumptruck' ? 'wave' : 'working'); // prettier-ignore
  expect(town.see(talk).filter(({ emoji }) => emoji?.poke)).toHaveLength(all.length);
  expect(town.work.tapped({})).toBeUndefined();
});

it('loads a truck with every other thing that an excavator digs, and piles up the rest', () => {
  const shovel = new Shovel(3, [0, 0], 0, 1);
  let put = 0;
  const run = (seconds: number, truck?: boolean) => {
    for (let time = 0; time < seconds; time += 0.05) {
      const before = shovel.facing;
      shovel.step(0.05, true, () => (truck ? { turn: 2.5, reach: 6, high: 3.6, put: () => put++ } : undefined)); // prettier-ignore
      expect(Math.abs(shovel.facing - before)).toBeLessThan(SHOVEL.turns * 0.05 + 1e-6);
    }
  };
  run(90, true);
  expect(put).toBeGreaterThan(4);
  // What it has in its bucket is the truck's still.
  run(15);
  const { heap } = shovel;
  put = 0;
  run(60);
  expect(put).toBe(0);
  expect(shovel.heap).not.toBe(heap);
});

it('drives on the right of the track, and backs up to where it is loaded', () => {
  const ring = [[-40, -60], [160, -60], [160, 60], [-40, 60]] as const; // prettier-ignore
  const lanes = new Lanes([[0, 0], [120, 0]], ring); // prettier-ignore
  const [there, back] = [lanes.way('tips').ahead.spot(60), lanes.way('loads').ahead.spot(60)];
  // South is up: right of east is the greater y.
  expect(there[1]).toBeGreaterThan(1.5);
  expect(back[1]).toBeLessThan(-1.5);
  const { at: stands, way } = lanes.stands('loads');
  expect(stands[0]).toBeGreaterThan(8);
  expect(way[0]).toBeGreaterThan(0.95);
});
