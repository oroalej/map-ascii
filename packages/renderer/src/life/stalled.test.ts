import { describe, expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import type { Flood } from './flood';
import { LifeBuilder, LifeLine } from './geometry';
import type { MomentOptions } from './moments-host';
import { LifeWorld, type Mover, type Parked, type VisibleAgent } from './simulate';
import { coughAt, STALLED } from './stalled';
import { Bubbles, STORM_LINES } from './testing/bubbles';
import { hollowAt } from './testing/hollow';
import { worldTiles } from './testing/scenarios';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
/** The hollow's middle, and places so many meters east and south of it. */
const middle = { x: 2048, y: 2048 };
const point = (x: number, y = 0) => ({ x: middle.x + x * pm, y: middle.y + y * pm });
const hollow = hollowAt(tile, middle);
const DT = 0.1;

/** A street with water in the middle of it, or so many m east of that, and houses on one side. */
function street(
  houses = true,
  level = STALLED.level + 0.2,
  wide = 9,
  speech: MomentOptions = { enabled: false },
  wet = 0,
) {
  const b = new LifeBuilder();
  b.line([point(-200), point(200 + wet)], LifeLine.roadMid, wide);
  for (const x of houses ? [-20, 0, 20] : []) {
    const [west, east] = [x, x + 9];
    b.area('blocked', [[point(west, 9), point(east, 9), point(east, 17), point(west, 17), point(west, 9)]], false); // prettier-ignore
  }
  const world = new LifeWorld(undefined, undefined, speech);
  world.sync([{ key: 'streets', tile, life: b.finish() }]);
  const life = worldTiles(world).get('streets')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.pending.length = life.scenes.sites.length = 0;
  const flood: Flood = { ...(wet ? hollowAt(tile, point(wet)) : hollow), level };
  let time = 0;
  const step = (weather: object = { storms: true, flood }) => {
    const env = { rain: 1, minutes: 600, ...weather };
    world.step(DT, undefined, 19, undefined, undefined, env, 0.5);
    time += DT;
  };
  return {
    ...{ world, life, step },
    time: () => time,
    /** Steps until something is so, and says how long that took, s; Infinity if it never was. */
    until: (so: () => unknown, most: number) => {
      for (let t = 0; t < most; t += DT) {
        if (so()) return t;
        step();
      }
      return Infinity;
    },
    add: (x: number, more: Partial<Mover> = {}) => {
      const m: Mover = {
        ...{ kind: 'vehicle', vehicle: 'car', line: 0, from: 0, dir: 1, d: (x + 200) * pm },
        ...{ hx: 1, hy: 0, speed: 6 * pm, v: 3 * pm, lane: 0, paint: 0, pause: 0, rank: 0.1 },
        ...point(x),
        ...more,
      };
      life.movers.push(m);
      return m;
    },
    seen: () => world.visible(19, 1, [0, 0]),
    /** How far along the street somebody is, m from the middle of the water, and how fast, m/s. */
    at: (m: Mover) => (life.pose(m).x - middle.x) / pm,
    pace: (m: Mover) => (m.v ?? 0) / pm,
  };
}
type Street = ReturnType<typeof street>;
const vehicles = (s: Street) => s.seen().filter(({ kind }) => kind === 'vehicle');
const stalled = (s: Street): VisibleAgent | undefined =>
  vehicles(s).find(({ fieldLabel }) => fieldLabel?.startsWith('Stalled'));
const pushers = (s: Street) => s.life.gatherers.filter(({ sent }) => sent?.work === 'push');
/** After so long, s, the first one is due even with the way out of the water as long as it is here. */
const DUE = STALLED.first[1] + STALLED.want + 1;
const wait = (s: Street) => s.until(() => false, DUE);

it('coughs by jerks, and then is silent', () => {
  const shares = [0, 0.4, 0.6, 1.2, 1.6, 2, 60].map(coughAt);
  expect(shares).toEqual([0.3, 0.3, 0.85, 0.15, 0.5, 0, 0]);
});

it('shuts no street that is too narrow to get past it', () => {
  const s = street(true, undefined, STALLED.wide - 1);
  wait(s);
  s.add(2);
  expect(s.until(() => stalled(s), 10)).toBe(Infinity);
});

it('shuts no lane that two ways take turns in', () => {
  const s = street();
  const { x, y } = point(34);
  const at = tileToLngLat(tile, { x, y });
  s.world.narrows.set('x', [{ id: 'x', at, heading: [1, 0], length: 12, across: [0.6, 4] }]);
  wait(s);
  expect(s.world.narrows.get('x')?.placed).toBe(true);
  s.add(2);
  expect(s.until(() => stalled(s), 20)).toBe(Infinity);
});

it('never stalls where it would be pushed out of its tile', () => {
  // The tile ends 297 m east of its middle, still in the water.
  const s = street(false, undefined, undefined, undefined, 290);
  wait(s);
  s.add(284);
  expect(s.life.wading!.depth(point(288).x, point(288).y)).toBeGreaterThan(STALLED.deep[0]);
  expect(s.until(() => stalled(s), 10)).toBe(Infinity);
});

it('is never pushed to where it is deeper', () => {
  const s = street();
  wait(s);
  const car = s.add(-28);
  expect(s.until(() => stalled(s), 40)).toBeLessThan(40);
  const deep = (x: number) => s.life.wading!.depth(point(x).x, point(x).y);
  expect(deep(s.at(car) + STALLED.otherwise)).toBeLessThan(deep(s.at(car)) + 0.02);
});

it('dies in the water, is pushed out by its driver and neighbors, and drives on', () => {
  const s = street();
  wait(s);
  const car = s.add(2),
    next = s.add(-15);
  expect(s.until(() => stalled(s), 20)).toBeLessThan(4);
  const from = s.at(car);
  expect(s.pace(car)).toBeLessThan(0.1);
  expect(stalled(s)).toMatchObject({ lamps: { kind: 'hazard' }, dim: true });

  // They come out of the doors and take their places before it goes anywhere.
  expect(s.until(() => s.pace(car) > 0.2, 40)).toBeLessThan(35);
  expect(s.at(car) - from).toBeLessThan(0.5);
  expect(pushers(s).length).toBeGreaterThanOrEqual(2);
  expect(stalled(s)!.fieldLabel).toBe('Stalled car, being pushed (simulated)');

  let fastest = 0,
    most = 0;
  const blinks = new Set<boolean>();
  const paces: number[] = [];
  const pushed = s.until(() => {
    fastest = Math.max(fastest, s.pace(car));
    most = Math.max(most, pushers(s).length);
    paces.push(s.pace(car));
    const { lamps } = stalled(s) ?? {};
    if (lamps?.kind === 'hazard') blinks.add(lamps.on);
    // They lean on it: right behind it or beside it, and nobody else gets closer than that.
    for (const { x, y } of pushers(s)) {
      const { x: cx, y: cy } = s.life.pose(car);
      expect(Math.hypot(x - cx, y - cy) / pm).toBeLessThan(4);
    }
    expect(s.at(next)).toBeLessThan(s.at(car) - 4.4);
    return stalled(s)?.fieldLabel?.includes('running');
  }, 60);
  expect(fastest).toBeGreaterThan(0.39);
  expect(fastest).toBeLessThanOrEqual(STALLED.fastest * (1 + STALLED.surge[1]) + 0.05);
  expect(most).toBeGreaterThanOrEqual(2);
  expect(blinks.size).toBe(2);
  // It gives with every heave, and never stands still between two.
  const heaves = paces.filter((v, i) => v > 0.3 && v > paces[i - 1]! && v >= paces[i + 1]!);
  expect(heaves.length).toBeGreaterThan(3);
  const way = s.at(car) - from;
  expect(way).toBeGreaterThan(STALLED.way[0] - 1);
  expect(way).toBeLessThan(STALLED.way[1] + 1);
  expect(way / pushed).toBeGreaterThan(0.35);

  // It drives on with everybody clear of it, and the driver in it.
  expect(s.until(() => s.pace(car) > 1, 20)).toBeLessThan(15);
  expect(stalled(s)).toBeUndefined();
  expect(vehicles(s).some(({ dim }) => dim)).toBe(false);
  expect(s.until(() => !s.life.gatherers.length, 60)).toBeLessThan(60);
});

it('tells what its engine does until it runs again', () => {
  const s = street();
  wait(s);
  const car = s.add(2);
  const told: (string | undefined)[] = [];
  const look = () => {
    const [agent] = vehicles(s);
    const { engine, dim, fieldLabel } = agent!;
    if (engine !== told.at(-1)) told.push(engine);
    // For as long as it only coughs nothing else is to be seen of it, and it is dark while it is dead.
    if (engine === 'coughs') expect([dim, fieldLabel]).toEqual([undefined, undefined]);
    else expect(dim).toBe(engine && true);
    // Nobody lets go before its driver is in it again, and only then it starts.
    const driver = s.life.gatherers.some(({ sent }) => sent?.label?.startsWith('Driver'));
    if (fieldLabel?.includes('pushed')) expect(pushers(s).length).toBeGreaterThanOrEqual(2);
    if (engine === 'pushed') expect(pushers(s).length).toBeGreaterThanOrEqual(1);
    if (engine === 'starts') expect(driver).toBe(false);
    // Whoever is out of it does not sit in it as well.
    expect(!!stalled(s)?.empty).toBe(driver);
    return told.length > 4 && !engine;
  };
  expect(s.until(look, 100)).toBeLessThan(100);
  expect(told).toEqual(['coughs', 'dead', 'pushed', 'starts', undefined]);
  // By then it has not driven off yet.
  expect(s.pace(car)).toBeLessThan(0.7);
});

it('starts by itself where nobody lives', () => {
  const s = street(false);
  wait(s);
  const car = s.add(-5);
  s.until(() => stalled(s), 20);
  // Whoever is in it gets out and pushes, and gets in again.
  let [out, atOnce] = [0, 0];
  const count = () => {
    const now = s.life.gatherers.length;
    atOnce = Math.max(atOnce, Math.abs(now - out));
    out = now;
  };
  s.until(() => (count(), s.pace(car) > 0.4), 40);
  expect(pushers(s)).toHaveLength(3);
  expect(s.until(() => (count(), !stalled(s)), STALLED.most)).toBeLessThan(STALLED.most);
  // One after the other.
  expect(atOnce).toBe(1);
  expect(s.until(() => !s.life.gatherers.length, 10)).toBeLessThan(10);
  expect(s.until(() => s.pace(car) > 1, 20)).toBeLessThan(15);
});

it('waits for whoever is nearly there, and for nobody else', () => {
  for (const [x, hands] of [
    [-8, 3],
    [0, 2],
  ] as const) {
    const s = street();
    wait(s);
    s.add(x);
    s.until(() => stalled(s)?.fieldLabel?.includes('pushed'), 60);
    expect(pushers(s)).toHaveLength(hands);
  }
});

it('is pushed past what stands beside its lane with everybody behind it', () => {
  const s = street(false);
  wait(s);
  const car = s.add(-5);
  s.until(() => stalled(s), 20);
  // On its left, where the driver pushes at the door.
  const { x, y } = s.life.pose(car);
  const other = { x: x + 9 * pm, y: y - 2.6 * pm };
  s.life.parked.push({ ...other, hx: 1, hy: 0, vehicle: 'car', paint: 0 });
  const touched = () =>
    pushers(s).some(
      (one) => Math.abs(one.x - other.x) < 2.4 * pm && Math.abs(one.y - other.y) < 1.1 * pm,
    );
  expect(s.until(() => s.pace(car) > 0.4, 40)).toBeLessThan(40);
  expect(s.until(() => touched() || s.life.pose(car).x > other.x, 40)).toBeLessThan(40);
  expect(touched()).toBe(false);
  for (const one of pushers(s)) expect(one.x).toBeLessThan(s.life.pose(car).x - 2.2 * pm);
});

it('is steered round what it would only just touch, and not pushed for long against the rest', () => {
  const push = (aside: number) => {
    const s = street(false);
    wait(s);
    const car = s.add(-5);
    s.until(() => stalled(s), 20);
    const { x, y } = s.life.pose(car);
    const other = { x: x + 7 * pm, y: y + aside * pm, hx: 1, hy: 0, paint: 0 };
    s.life.parked.push({ ...other, vehicle: 'car' });
    const took = s.until(() => stalled(s)?.fieldLabel?.includes('running'), 80);
    return { took, past: s.life.pose(car).x > other.x };
  };
  expect(push(1.945).past).toBe(true);
  const blocked = push(0);
  expect(blocked.past).toBe(false);
  expect(blocked.took).toBeLessThan(40);
});

it('happens to one at a time, and to the next one only minutes later', () => {
  const s = street();
  wait(s);
  const cars = [0, 1, 2, 3].map((k) => s.add(-5 - 14 * k));
  s.until(() => stalled(s), 20);
  expect(vehicles(s).filter(({ fieldLabel }) => fieldLabel?.startsWith('Stalled'))).toHaveLength(1);
  s.until(() => !stalled(s), STALLED.most + 10);
  // All of them get out of it, and those who come after them too.
  s.until(() => cars.every((m) => s.at(m) > 30), 60);
  s.add(-5);
  expect(s.until(() => stalled(s), 30)).toBe(Infinity);
});

describe('leaves everybody alone', () => {
  const alone = (weather?: object, level?: number) => {
    const s = street(true, level);
    for (let t = 0; t < DUE; t += DT) s.step(weather);
    const car = s.add(-5);
    for (let t = 0; t < 10; t += DT) {
      s.step(weather);
      if (stalled(s) || pushers(s).length) return false;
    }
    return s.pace(car) > 1;
  };
  it('without a storm', () => {
    expect(alone({ flood: { ...hollow, level: 0.45 } })).toBe(true);
  });
  it('without water', () => {
    expect(alone({ storms: true })).toBe(true);
  });
  it('while there is only a little of it', () => {
    expect(alone(undefined, STALLED.level - 0.1)).toBe(true);
  });
});

it('lets the car go where the storm ends', () => {
  const s = street();
  wait(s);
  const car = s.add(-5);
  s.until(() => stalled(s), 20);
  for (let t = 0; t < 3; t += DT) s.step();
  for (let t = 0; t < 10; t += DT) s.step({});
  expect(stalled(s)).toBeUndefined();
  expect(s.pace(car)).toBeGreaterThan(2);
});

it('sets off the alarm of a parked car now and then', () => {
  const s = street();
  const car: Parked = { ...point(0, 3.4), hx: 1, hy: 0, vehicle: 'car', paint: 0 };
  s.life.parked.push(car);
  let on = 0;
  const minute = 90;
  for (let t = 0; t < minute; t += 0.5) {
    for (let i = 0; i < 5; i++) s.step();
    if (vehicles(s).some(({ parked, lamps }) => parked && lamps?.kind === 'hazard')) on += 0.5;
  }
  expect(on).toBeGreaterThan(STALLED.alarm.lasts[0]);
  expect(on).toBeLessThan(minute / 2);
});

describe('what they say and show', () => {
  const RUNS = 'Stalled car, running again (simulated)';
  /** One stalls and is pushed until it has driven on, or for so long, s, and then the storm is over. */
  const watch = (speech?: MomentOptions, houses = true, storm = Infinity) => {
    const s = street(houses, undefined, undefined, speech);
    wait(s);
    s.add(2);
    const bubbles = new Bubbles();
    let [died, grips, runs] = [NaN, NaN, NaN];
    for (let t = 0; t < 90 && !(t > runs + 8); t += DT) {
      const calm = t > died + storm;
      s.step(calm ? {} : undefined);
      const agents = s.seen();
      bubbles.look(agents, t);
      const { fieldLabel } = stalled(s) ?? {};
      if (fieldLabel) died ||= t;
      if (fieldLabel?.includes('pushed')) grips ||= t;
      if (fieldLabel?.includes('running') || calm) runs ||= t;
    }
    return { bubbles, died, grips, runs };
  };

  it('is a scare, a count now and then with an effort between, and thumbs up', () => {
    const { bubbles, died, grips, runs } = watch({ dialogue: STORM_LINES });
    const scares = bubbles.of('confused', 'scared').filter(({ who }) => who.startsWith('Stalled'));
    expect(scares[0]!.at - died).toBeLessThan(0.5);

    const counts = bubbles.of('push');
    expect(counts[0]!.at - grips).toBeLessThan(0.5);
    expect(counts.length).toBeGreaterThan(1);
    expect(counts.every(({ who }) => who.includes('pushing a car'))).toBe(true);
    const shown = bubbles.all.filter(({ at }) => at >= grips && at < runs);
    const efforts = shown.filter(({ who, shows }) => who.includes('pushing') && shows !== 'push');
    expect(efforts.length).toBeGreaterThan(0);
    // Never one right after the other.
    const heaves = [...counts, ...efforts].map(({ at }) => at).sort((a, b) => a - b);
    heaves.slice(1).forEach((at, i) => expect(at - heaves[i]!).toBeGreaterThan(5));

    const after = bubbles.all.filter(({ at }) => at >= runs);
    expect(after.map(({ shows }) => shows)).toEqual(['thumbs', 'happy']);
    expect(after.map(({ who }) => who)).toEqual([expect.stringContaining('Neighbor'), RUNS]);
    expect(after[1]!.at - runs).toBeLessThan(3);
  });

  it('is only moods in a city without the words', () => {
    const { bubbles, grips, runs } = watch({});
    expect(bubbles.of('push')).toEqual([]);
    const shown = bubbles.all.filter(({ at }) => at >= grips && at < runs);
    expect(shown[0]).toMatchObject({ shows: 'working' });
    expect(shown[0]!.at - grips).toBeLessThan(0.5);
    expect(bubbles.of('thumbs')).toHaveLength(1);
  });

  it('is the driver’s joy where nobody else came', () => {
    const { bubbles, runs } = watch({ dialogue: STORM_LINES }, false);
    expect(bubbles.of('thumbs')).toEqual([]);
    const glad = bubbles.of('happy').filter(({ at }) => at > runs);
    expect(glad.map(({ who }) => who)).toEqual([RUNS]);
  });

  it('stops with the storm', () => {
    const { grips, died } = watch({ dialogue: STORM_LINES });
    const { bubbles, runs } = watch({ dialogue: STORM_LINES }, true, grips - died + 1);
    expect(bubbles.of('push')).toHaveLength(1);
    expect(bubbles.all.filter(({ at }) => at > runs + 0.2)).toEqual([]);
  });
});
