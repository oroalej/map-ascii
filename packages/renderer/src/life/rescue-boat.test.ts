import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import type { Branches } from './branches';
import { floodOverMap, type Flood } from './flood';
import { LifeBuilder, LifeLine } from './geometry';
import type { MomentOptions } from './moments-host';
import { bodiesOverlap, type Point } from './occupancy';
import type { LngLatBounds } from './procession';
import { RESCUE } from './rescue-boat';
import { REPAIRS } from './road-repair';
import { LifeWorld, type LifeEnv, type Mover, type TileLife, type VisibleAgent } from './simulate';
import { Bubbles, STORM_LINES } from './testing/bubbles';
import { left } from './testing/continuity';
import { hollowAt } from './testing/hollow';
import { VEHICLES } from './vehicles';

const pm = 1 / metersPerUnit(left);
/** A street that runs east, 8 m wide, with houses along both sides, m. */
const STREET = 200;
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
const place = ({ lng, lat }: { lng: number; lat: number }): Point => {
  const { x, y } = lngLatToTile(left, lng, lat);
  return { x: x / pm, y: y / pm };
};
const bounds = (x0: number, x1: number): LngLatBounds => {
  const [west, north] = tileToLngLat(left, at(x0, STREET - 40));
  const [east, south] = tileToLngLat(left, at(x1, STREET + 40));
  return [west, south, east, north];
};
const VIEW = bounds(200, 330);

let world: LifeWorld;
let life: TileLife;
let flood: Flood;
let view: LngLatBounds;

function town(speech?: MomentOptions) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
  for (let x = 180; x < 360; x += 24)
    for (const [y0, y1] of [
      [188, 180],
      [212, 220],
    ] as const)
      b.area('blocked', [[at(x, y0), at(x + 9, y0), at(x + 9, y1), at(x, y1), at(x, y0)]], false);
  world = new LifeWorld(undefined, undefined, speech, true);
  world.enableTaps();
  world.sync([{ key: 'town', tile: left, life: b.finish() }]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
  flood = hollowAt(left, at(265, STREET));
  view = VIEW;
}
beforeEach(() => town());

const DT = 0.1;
const see = () => world.visible(19.5, 1, tileToLngLat(left, at(265, STREET)), undefined, view);
const boatIn = (agents: VisibleAgent[]) => agents.find((a) => a.vehicle === 'rescueboat');
const storm = () => ({ rain: 1, minutes: 600, storms: true, flood }) as const;
function step(env: Partial<LifeEnv> = {}) {
  world.step(DT, undefined, 19.5, undefined, undefined, { ...storm(), ...env });
  return see();
}

/** Where it is and which way its bow points, m. */
const poseOf = (boat: VisibleAgent) => {
  const [a, b] = [place(boat), place({ lng: boat.ahead![0], lat: boat.ahead![1] })];
  return { ...a, hx: b.x - a.x, hy: b.y - a.y };
};
/** Steps until something is so, for so many s at most; returns for how long. */
function until(
  seconds: number,
  so: (boat: VisibleAgent | undefined, all: VisibleAgent[]) => boolean,
) {
  for (let s = 0; s < seconds; s += DT) {
    const all = step();
    if (so(boatIn(all), all)) return s;
  }
  return Infinity;
}
const aboard = (boat: VisibleAgent | undefined) => boat?.rescue?.seats.length;
const isWading = ({ fieldLabel }: VisibleAgent) =>
  !!fieldLabel?.includes('Waiting for the rescue boat');
const isOff = ({ fieldLabel }: VisibleAgent) => !!fieldLabel?.includes('off the rescue boat');
/** A vehicle that stands in the street or drives along it, m. */
function drives(x: number, speed: number, hx: 1 | -1 = 1): Mover {
  const m: Mover = {
    ...{ kind: 'vehicle', vehicle: 'truck', line: 0, dir: hx, hx, hy: 0 },
    ...{ speed: speed * pm, v: speed * pm, lane: 0, paint: 0, pause: 0, rank: 0 },
    ...at(x, STREET),
    ...(hx > 0 ? { from: 0, d: (x + 15) * pm } : { from: 1, d: (620 - x) * pm }),
  };
  life.movers.push(m);
  return m;
}
/** One that stands there for good. */
function stands(x: number, hx: 1 | -1 = 1) {
  return Object.assign(drives(x, 0, hx), { pause: Infinity, v: 0 });
}
const { length, width } = VEHICLES.rescueboat;
const SIZE = { length, width };

describe('whether there is one', () => {
  it('takes a storm, and water deep enough', () => {
    const none = (env: Partial<LifeEnv>) => {
      for (let i = 0; i < 40; i++) expect(boatIn(step(env))).toBeUndefined();
    };
    none({ storms: undefined });
    none({ flood: undefined });
    // Hardly any water.
    none({ flood: { ...flood, level: 0.02, lowlands: [] } });
  });

  it('goes with the water, and with the storms', () => {
    until(5, (boat) => !!boat);
    // Not all at once: it goes by characters.
    const shown: (number | undefined)[] = [];
    for (let s = 0; s < RESCUE.fades - DT; s += DT)
      shown.push(boatIn(step({ flood: undefined }))?.rescue!.shown);
    expect(shown).toEqual([...shown].sort((a, b) => b! - a!));
    expect(shown.at(-1)).toBeLessThan(0.2);
    for (let s = 0; s < 3 * DT; s += DT) step({ flood: undefined });
    expect(boatIn(see())).toBeUndefined();
    until(5, (boat) => !!boat);
    expect(boatIn(step({ storms: undefined }))).toBeUndefined();
  });

  it('is one for the street in view, on its way already where nobody has looked yet', () => {
    until(5, (boat) => !!boat);
    const boats = see().filter(({ vehicle }) => vehicle === 'rescueboat');
    expect(boats).toHaveLength(1);
    expect(boats[0]!.fieldLabel).toBeUndefined();
    expect(aboard(boats[0])).toBe(2);
    expect(Math.abs(place(boats[0]!).x - 265)).toBeLessThan(RESCUE.before + 3);
    // Out of the view it is still there for a little, and then no more.
    view = bounds(500, 600);
    expect(until(5, (boat) => !!boat)).toBe(Infinity);
    expect(world.outings.idle).toBe(true);
  });

  it('is nowhere that something stands in the street', () => {
    for (let x = 210; x < 330; x += 20)
      life.parked.push({
        ...{ ...at(x, STREET), hx: 1, hy: 0, vehicle: 'car', paint: 0, rank: 0, side: 1 },
      } as unknown as TileLife['parked'][number]);
    expect(until(5, (boat) => !!boat)).toBe(Infinity);
  });
});

it('leaves nobody it has let off in the street when it is gone', () => {
  expect(until(120, (_, all) => all.some(isOff))).toBeLessThan(120);
  let far = 0;
  for (let s = 0; s < 40; s += DT)
    for (const { y } of step({ flood: undefined }).filter(isOff).map(place)) {
      // They only ever get further from the street.
      expect(Math.abs(y - STREET)).toBeGreaterThan(far - 0.5);
      far = Math.max(far, Math.abs(y - STREET));
    }
  expect(far).toBeGreaterThan(9);
  expect(see().some(isOff)).toBe(false);
});

describe('its way', () => {
  it('fetches people at a house, takes them to where the street is dry, and goes back', () => {
    const over = floodOverMap(flood);
    const seats: number[] = [];
    let [waded, home] = [0, 0];
    let before: ReturnType<typeof poseOf> | undefined;
    for (let s = 0; s < 215; s += DT) {
      const all = step();
      const boat = boatIn(all);
      if (!boat) continue;
      const pose = poseOf(boat);
      // It goes at a walk, without a jump, turns slowly, and stays in the water and on the street.
      if (before) {
        expect(Math.hypot(pose.x - before.x, pose.y - before.y)).toBeLessThan(0.18);
        expect(pose.hx * before.hx + pose.hy * before.hy).toBeGreaterThan(0.995);
      }
      expect(over(boat.lng, boat.lat)).toBeGreaterThan(0.05);
      expect(Math.abs(pose.y - STREET)).toBeLessThan(4 - 0.85);
      before = pose;
      waded += +all.some(isWading);
      home += +all.some(isOff);
      if (seats.at(-1) !== aboard(boat)) seats.push(aboard(boat)!);
    }
    expect(Math.min(waded, home)).toBeGreaterThan(20);
    // Two were in it, more got in, all got off at its end, and it has fetched others since.
    expect(seats[0]).toBe(2);
    expect(seats[1]).toBeGreaterThan(2);
    expect(Math.max(...seats)).toBeLessThanOrEqual(RESCUE.seats);
    expect(seats.lastIndexOf(0)).toBeGreaterThan(1);
    expect(seats.lastIndexOf(0)).toBeLessThan(seats.length - 1);
  });

  it('lets them climb out one after the other, over its side, and turns once they are clear of it', () => {
    let [most, turns] = [0, 0];
    const was = new Map<number, { x: number; y: number; seat: number }>();
    let seats = 0;
    until(130, (boat, all) => {
      if (!boat) return false;
      const { x, y, hx, hy } = poseOf(boat);
      const off = all.filter(isOff);
      // Nobody is gone from their seat before they are to be seen out of it.
      const fresh = off.filter(({ inspectionId }) => !was.has(inspectionId!));
      expect(fresh.length).toBe(Math.max(0, seats - aboard(boat)!));
      seats = aboard(boat)!;
      for (const one of off) {
        const at = place(one),
          before = was.get(one.inspectionId!);
        const [ahead, right] = [(at.x - x) * hx + (at.y - y) * hy, (at.y - y) * hx - (at.x - x) * hy]; // prettier-ignore
        // They are first seen in it, and go straight over its side.
        const { seat, ...from } = before ?? { ...at, seat: ahead };
        if (!before) expect([Math.abs(right) < 0.2, Math.abs(ahead) < 2]).toEqual([true, true]);
        if (Math.abs(right) < width / 2 && Math.abs(ahead) < length / 2)
          expect(Math.abs(ahead - seat)).toBeLessThan(0.3);
        expect(Math.hypot(at.x - from.x, at.y - from.y)).toBeLessThan(0.2);
        was.set(one.inspectionId!, { ...at, seat });
        most = Math.max(most, off.length);
        if (boat.speed === 0 && Math.abs(hx) < 0.9) {
          turns++;
          expect(Math.hypot(ahead, right)).toBeGreaterThan(2.8);
        }
      }
      return false;
    });
    expect(was.size).toBeGreaterThan(1);
    expect(most).toBeGreaterThan(1);
    expect(turns).toBeGreaterThan(0);
  });

  it('eases into whatever it does, and moves aside only with its bow turned that way', () => {
    type Way = { v: number; aside: number; spin: number };
    let before: ReturnType<typeof poseOf> | undefined, was: Way | undefined;
    let leans = 0;
    until(120, (boat) => {
      if (!boat) return false;
      const pose = poseOf(boat);
      if (before) {
        const [dx, dy] = [(pose.x - before.x) / DT, (pose.y - before.y) / DT];
        const now = {
          v: dx * pose.hx + dy * pose.hy,
          aside: dy * pose.hx - dx * pose.hy,
          spin: Math.asin(before.hx * pose.hy - before.hy * pose.hx) / DT,
        };
        // No more than it slides as it turns, or comes to rest.
        expect(Math.abs(now.aside)).toBeLessThan(0.3);
        if (Math.abs(now.v) > 0.5 && Math.abs(dy) > 0.2) leans += +(dy * pose.hy > 0) || -9;
        if (was) {
          expect(Math.abs(now.v - was.v)).toBeLessThan(0.12);
          expect(Math.abs(now.spin - was.spin)).toBeLessThan(0.12);
        }
        was = now;
      }
      before = pose;
      return false;
    });
    expect(leans).toBeGreaterThan(20);
  });

  it('has nobody in it before they have climbed in to their seat', () => {
    until(5, (boat) => !!boat);
    let [there, seats] = [Infinity, aboard(boatIn(see()))!];
    until(60, (boat, all) => {
      const { x, y, hx, hy } = poseOf(boat!);
      const one = all.find(isWading);
      if (aboard(boat)! > seats) return true;
      seats = aboard(boat)!;
      if (one) {
        const at = place(one);
        // Those in it already sit at the bow.
        const [ahead, right] = [(at.x - x) * hx + (at.y - y) * hy, (at.y - y) * hx - (at.x - x) * hy]; // prettier-ignore
        there = Math.hypot(ahead - RESCUE.places[1], right);
      }
      return false;
    });
    expect(there).toBeLessThan(RESCUE.climbs + 0.2);
  });

  it('goes round whoever stands on one side of the street', () => {
    until(5, (boat) => !!boat);
    const { x, hx } = poseOf(boatIn(see())!);
    const truck = stands(x + 12 * Math.sign(hx), -1);
    const past = until(60, (boat) => {
      const pose = poseOf(boat!);
      expect(bodiesOverlap({ ...pose, ...SIZE }, life.groundBodies(truck)[0]!, 0)).toBe(false);
      return (pose.x - truck.x / pm) * hx > 6;
    });
    expect(past).toBeLessThan(60);
  });

  it('waits behind those who shut the street, and then turns back', () => {
    until(5, (boat) => !!boat);
    const { x, hx } = poseOf(boatIn(see())!);
    const truck = stands(x + 12 * Math.sign(hx));
    stands(x + 12 * Math.sign(hx), -1);
    const gap = () => Math.abs(place(boatIn(see())!).x - truck.x / pm);
    let least = Infinity;
    const turned = until(60, (boat) => {
      least = Math.min(least, gap());
      return poseOf(boat!).hx * hx < -0.9;
    });
    expect(least).toBeGreaterThan(5);
    expect(turned).toBeLessThan(60);
  });

  it('turns round only where nobody is beside it', () => {
    until(5, (boat) => !!boat);
    // At the end of its way, where a truck stands on the other side of the street.
    until(90, (_, all) => all.some(isOff));
    const { x, y } = poseOf(boatIn(see())!);
    expect(Math.abs(y - STREET)).toBeGreaterThan(1.5);
    const truck = stands(x, y > STREET ? -1 : 1);
    const was = poseOf(boatIn(see())!).hx;
    const turned = until(20, (boat) => {
      const pose = poseOf(boat!);
      expect(bodiesOverlap({ ...pose, ...SIZE }, life.groundBodies(truck)[0]!, 0)).toBe(false);
      return pose.hx * was < 0;
    });
    expect(turned).toBe(Infinity);
    life.movers.length = 0;
    expect(until(20, (boat) => poseOf(boat!).hx * was < -0.9)).toBeLessThan(20);
  });

  it('lets by who comes up behind it', () => {
    until(5, (boat) => !!boat);
    const { x, hx } = poseOf(boatIn(see())!);
    const truck = drives(x - 14 * Math.sign(hx), 3, Math.sign(hx) as 1 | -1);
    // At the latest once it has turned round and comes back.
    expect(until(120, (boat) => (truck.x / pm - poseOf(boat!).x) * hx > 8)).toBeLessThan(120);
  });

  it('turns back at a branch in the street', () => {
    until(5, (boat) => !!boat);
    const { x, hx } = poseOf(boatIn(see())!);
    const branch = { x: x + 14 * Math.sign(hx), y: STREET, hx: 0, hy: 1, length: 4, width: 1 };
    const { branches } = world as unknown as { branches: Branches };
    vi.spyOn(branches, 'lying').mockReturnValue([branch]);
    let least = Infinity;
    const turned = until(60, (boat) => {
      least = Math.min(least, Math.abs(poseOf(boat!).x - branch.x));
      return poseOf(boat!).hx * hx < -0.9;
    });
    expect(turned).toBeLessThan(60);
    expect(least).toBeGreaterThan(2.5);
  });

  it('keeps out of where a crew has dug up the street, and nobody digs where it is', () => {
    const [x, y] = [270, STREET];
    const { lng, lat } = (([lng, lat]) => ({ lng, lat }))(tileToLngLat(left, at(x, y)));
    const narrow = { id: 'repairs/x', at: [lng, lat], heading: [1, 0], length: 18, across: [0.6, 4] } as const; // prettier-ignore
    const site = { x, y: y + 2.3, hx: 1, hy: 0, length: 18, width: 3.4 };
    const over = (boat: VisibleAgent | undefined) =>
      !!boat && bodiesOverlap({ ...poseOf(boat), length: VEHICLES.rescueboat.length, width: VEHICLES.rescueboat.width }, site, 0); // prettier-ignore
    const placed = () => world.narrows.get(narrow.id)?.placed;
    // It has the street to itself, so the crew waits until it is out of the way.
    until(5, (boat) => !!boat);
    expect(until(60, over)).toBeLessThan(60);
    world.narrows.set(REPAIRS, [narrow]);
    let waits = 0;
    const waited = until(120, (boat) => {
      waits += Number(over(boat));
      return !!placed();
    });
    expect([waits > 5, waited < 120]).toEqual([true, true]);
    expect(until(120, over)).toBe(Infinity);
    // One that comes only later finds its way short of it.
    town();
    world.narrows.set(REPAIRS, [narrow]);
    let seen = 0;
    until(90, (boat) => {
      seen += Number(!!boat && !!placed());
      return over(boat);
    });
    expect(over(boatIn(see()))).toBe(false);
    expect(seen).toBeGreaterThan(300);
  });

  it('lies at the curb where the water has sunk, and goes on when it is back', () => {
    until(5, (boat) => !!boat);
    const full = flood;
    const trips: ReturnType<typeof poseOf>[] = [];
    for (let s = 0; s < 160; s += DT) {
      flood = { ...full, level: Math.max(0, full.level - s / 200) };
      const boat = boatIn(step());
      if (s > 100) trips.push(poseOf(boat!));
    }
    const [first, last] = [trips[0]!, trips.at(-1)!];
    expect(Math.abs(first.y - STREET)).toBeGreaterThan(1.5);
    for (const pose of trips) {
      expect(Math.hypot(pose.x - last.x, pose.y - last.y)).toBeLessThan(0.05);
      expect(pose.hx * last.hx + pose.hy * last.hy).toBeGreaterThan(0.99);
    }
    flood = full;
    expect(until(60, (boat) => Math.abs(poseOf(boat!).x - last.x) > 8)).toBeLessThan(60);
  });

  it('has people in it who wave at whoever clicks on them', () => {
    until(5, (boat) => !!boat);
    const agents = see(),
      boat = boatIn(agents)!;
    expect(boat.rescue!.waves).toBeUndefined();
    world.step(DT, undefined, 19.5, undefined, undefined, storm(), 1, 1.8, 1, undefined, undefined, undefined, [
      {
        ...{ id: 1, generation: 1, frame: world.tapSources!.frame, pointer: 'mouse', cellMeters: 1 },
        at: [boat.lng, boat.lat],
        agent: agents.indexOf(boat),
      },
    ]); // prettier-ignore
    expect(world.tapReceipts![0]!.reply).toEqual({ mood: 'wave', temper: 0 });
    expect(boatIn(step())!.rescue!.waves).toBe(true);
    expect(until(5, (one) => !one!.rescue!.waves)).toBeCloseTo(RESCUE.waves, 0);
  });
});

it('and whoever drives make room for each other', () => {
  until(5, (boat) => !!boat);
  const { x, hx } = poseOf(boatIn(see())!);
  const truck = drives(x + 40 * Math.sign(hx), 5, -Math.sign(hx) as 1 | -1);
  const past = until(40, (boat) => {
    const pose = poseOf(boat!);
    expect(life.movers).toContain(truck);
    const [body] = life.groundBodies(truck);
    expect(bodiesOverlap({ ...pose, ...SIZE }, body!, 0)).toBe(false);
    return (truck.x / pm - pose.x) * hx < -6;
  });
  expect(past).toBeLessThan(40);
});

describe('what they say to it', () => {
  /** Whatever comes up over anybody in so many s. */
  const watch = (seconds: number, each?: (all: VisibleAgent[]) => void) => {
    const bubbles = new Bubbles();
    for (let s = 0; s < seconds; s += DT) {
      const all = step();
      bubbles.look(all, s);
      each?.(all);
    }
    return bubbles;
  };

  it('is a call from whoever comes out to it, and thanks from the last to get off, once each way', () => {
    town({ dialogue: STORM_LINES });
    const said = watch(285).of('call', 'thanks');
    expect(said.map(({ shows }) => shows)).toEqual([
      'call',
      'thanks',
      'call',
      'thanks',
      'call',
      'thanks',
    ]);
    for (const { who, shows } of said)
      expect(who).toContain(shows === 'call' ? 'Waiting for the rescue boat' : 'off the rescue');
  });

  it('is a call again and again, but not at once, while something is in its way', () => {
    town({ dialogue: STORM_LINES });
    const called = (all: VisibleAgent[]) => all.some(({ speech }) => speech?.exchangeId === 'call');
    until(120, (_, all) => called(all));
    const { x } = place(boatIn(see())!);
    const there = place(see().find(isWading)!).x;
    stands(x + 6 * Math.sign(there - x));
    // Until it gives up and turns round.
    const [first, ...more] = watch(RESCUE.patience - 0.5)
      .of('call')
      .map(({ at }) => at);
    expect(first).toBeLessThan(0.2);
    expect(more.length).toBeGreaterThan(0);
    more.forEach((at, i) =>
      expect(at - (more[i - 1] ?? first!)).toBeGreaterThan(RESCUE.hails[0] - 0.2),
    );
  });

  it('is only a wave and a smile in a city without the words', () => {
    town({});
    let waved = 0;
    const { all } = watch(120, (agents) => {
      for (const { hails, fieldLabel, people } of agents) {
        if (hails) waved++;
        // Whoever tells sounds apart goes by it.
        const waves = people?.some(({ pose }) => pose === 'wave');
        expect(!!hails).toBe(!!waves && !!fieldLabel?.startsWith('Waiting for the rescue boat'));
      }
    });
    expect(waved).toBeGreaterThan(20);
    const of = (label: string) =>
      new Set(all.filter(({ who }) => who.includes(label)).map(({ shows }) => shows));
    expect(of('Waiting for the rescue boat')).toContain('wave');
    expect(of('off the rescue boat')).toContain('happy');
  });

  it('is nothing any more once the storm is over', () => {
    town({ dialogue: STORM_LINES });
    const called = (all: VisibleAgent[]) => all.some(({ speech }) => speech?.exchangeId === 'call');
    expect(until(120, (_, all) => called(all))).toBeLessThan(120);
    step({ flood: undefined, storms: undefined });
    for (let s = 0; s < 20; s += DT) expect(called(step({ storms: undefined }))).toBe(false);
  });
});
