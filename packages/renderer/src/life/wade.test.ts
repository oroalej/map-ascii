import { describe, expect, it, vi } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { birthFits, type BirthContext } from './births';
import { activityLevels } from './config';
import { FLOOD, floodOverMap, metersFrom, WADE, type Flood } from './flood';
import { LifeBuilder, LifeLine } from './geometry';
import { LocalScenes } from './interactions';
import { LifeWorld, type Mover, type Walker } from './simulate';
import { hollowAt } from './testing/hollow';
import { worldTiles } from './testing/scenarios';
import { makeTown } from './testing/town';
import { drivingShare, Wading, wadingPace } from './wade';
import { turnedBy } from './waders';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
/** The hollow's middle, and places so many meters east and south of it. */
const middle = { x: 2048, y: 2048 };
const point = (x: number, y = 0) => ({ x: middle.x + x * pm, y: middle.y + y * pm });

function streets(build: (b: LifeBuilder) => void) {
  const b = new LifeBuilder();
  build(b);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'streets', tile, life: b.finish() }]);
  const life = worldTiles(world).get('streets')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.pending.length = life.scenes.sites.length = 0;
  const flood = hollowAt(tile, middle);
  const step = (level = flood.level) =>
    world.step(0.1, undefined, 18, undefined, undefined, {
      rain: 0,
      minutes: 600,
      ...(level && { flood: { ...flood, level } }),
    });
  const over = floodOverMap(flood);
  return {
    world,
    life,
    flood,
    step,
    /** How deep the street is where somebody is, m. */
    depth: (m: Mover) => over(...tileToLngLat(tile, m)),
    add: (from: { x: number; y: number }, more: Partial<Mover>) => {
      const m: Mover = {
        ...{ kind: 'vehicle', vehicle: 'tricycle', line: 0, from: 0, dir: 1, d: 0, hx: 1, hy: 0 },
        ...{ speed: 6 * pm, v: 6 * pm, lane: 0, paint: 0, pause: 0, rank: 0.4 },
        ...from,
        ...more,
      };
      life.movers.push(m);
      return m;
    },
  };
}
const walker: Walker = {
  ...{ figure: 'adult', shirt: 0, umbrella: 1, canopy: 0, lateral: 0, back: 0, step: 0 },
};
const road = (oneway: 0 | 1 = 0) =>
  streets((b) => b.line([point(-200), point(200)], LifeLine.roadMid, 9, 1, oneway));

it('changes nothing for anyone where no water stands', () => {
  const small = () => makeTown(3, 1, { person: 8, vehicle: 6 });
  const [plain, damp] = [small(), small()];
  // The lowest ground of all would be flooded first, and there is none so low here.
  const flood = { ...hollowAt(tile, middle), level: 1 / 64, lowlands: [] };
  for (let i = 0; i < 40; i++) {
    plain.step();
    damp.world.step(
      0.1,
      undefined,
      18,
      undefined,
      undefined,
      { rain: 0, minutes: 600, flood },
      0.9,
    );
  }
  expect(plain.life.movers.some((m) => m.kind === 'person')).toBe(true);
  expect(damp.life.movers).toEqual(plain.life.movers);
  expect(damp.life.gatherers).toEqual(plain.life.gatherers);
});

describe('the pace in water', () => {
  it('is less the deeper it is, for wheels and feet', () => {
    expect([0, 0.04, 0.1, 0.25, 0.4, 0.5].map(drivingShare)).toEqual([1, 1, 0.7, 0.45, 0.3, 0.3]);
    expect(wadingPace(WADE.wet)).toBe(Infinity);
    expect(wadingPace(0.1)).toBeCloseTo(0.75);
    expect(wadingPace(0.5)).toBeCloseTo(0.45);
  });

  it('knows the same depths as the map', () => {
    const { life, flood, depth } = road();
    const wading = new Wading(life, new Float64Array([0, 400 * pm]), flood);
    wading.rise(flood);
    for (const x of [-60, -33, 0, 21, 48]) {
      const at = point(x, 3);
      expect(Math.abs(wading.depth(at.x, at.y) - depth(at as Mover))).toBeLessThan(0.04);
    }
  });
});

it('knows how far it is out of the water, and to the next junction', () => {
  const { life, flood, add } = streets((b) => {
    b.line([point(-190), point(90)], LifeLine.roadMid, 9, 1);
    b.line([point(90), point(190)], LifeLine.roadMid, 9, 2);
    b.line([point(90), point(90, 190)], LifeLine.roadMid, 9, 3);
  });
  const wading = new Wading(life, new Float64Array([0, 280 * pm, 0, 100 * pm, 0, 190 * pm]), flood);
  wading.rise(flood);
  const m = add(point(20), { d: 210 * pm });
  const { shore, room } = wading.ahead(m, 0.07, 60, 40);
  const there = point(20 + shore!);
  expect(wading.depth(there.x, there.y)).toBeLessThanOrEqual(0.07);
  expect(wading.depth(point(14 + shore!).x, there.y)).toBeGreaterThan(0.07);
  expect(room).toBeGreaterThan(50);
  expect(room).toBeLessThan(71);
  // Not within so few meters.
  expect(wading.ahead(m, 0.07, 10, 10)).toEqual({ shore: undefined, room: 20 });
});

it('and that there are rails across it', () => {
  const { life, flood, add } = streets((b) => {
    b.line([point(-190), point(190)], LifeLine.roadMid, 9, 1);
    b.line([point(60, -190), point(60, 190)], LifeLine.rail, 0, 2);
  });
  const wading = new Wading(life, new Float64Array([0, 380 * pm, 0, 380 * pm]), flood);
  wading.rise(flood);
  // Not even to where whoever waits for a train stands.
  const { room } = wading.ahead(add(point(20), { d: 210 * pm }), 0.07, 60, 7);
  expect(room).toBeGreaterThan(20);
  expect(room).toBeLessThan(34);
});

describe('vehicles and deep water', () => {
  // From the west to a fork: straight on into the hollow, or south past it.
  const fork = () =>
    streets((b) => {
      b.line([point(-190), point(-80)], LifeLine.roadMid, 9, 1);
      b.line([point(-80), point(190)], LifeLine.roadMid, 9, 2);
      b.line([point(-80), point(-80, 190)], LifeLine.roadMid, 9, 3);
    });
  it('a tricycle stops short of it, looks, and turns round', () => {
    const { add, step, depth, life } = road();
    const m = add(point(-120), { d: 80 * pm });
    let stood = 0,
      deepest = 0;
    for (let i = 0; i < 400; i++) {
      step();
      if ((m.v ?? 0) < 0.05 * pm) stood++;
      deepest = Math.max(deepest, depth(m));
    }
    expect(m.dir).toBe(-1);
    expect(m.x).toBeLessThan(point(-60).x);
    expect(deepest).toBeGreaterThan(0);
    expect(deepest).toBeLessThan(WADE.light);
    // A second or two, not half a minute.
    expect(stood).toBeGreaterThan(5);
    expect(stood).toBeLessThan(50);
    expect(life.movers).toEqual([m]);
  });

  it('some of those who drive one show that they mind, and nobody says a word', () => {
    const shown = [0.05, 0.4, 0.7, 0.9].map((rank) => {
      const { add, step, life } = road();
      const m = add(point(-120), { d: 80 * pm, rank });
      const asked = vi.spyOn(life, 'requestEmoji');
      for (let i = 0; i < 400; i++) step();
      expect(m.dir).toBe(-1);
      expect(asked.mock.calls.every(([who, subject]) => who === m && subject === 'driver')).toBe(
        true,
      );
      expect(asked.mock.calls.length).toBeLessThan(2);
      return asked.mock.calls[0]?.[2];
    });
    expect(shown).toEqual([0.05, 0.4, 0.7, 0.9].map((rank) => turnedBy({ rank } as Mover)));
    expect(new Set(shown).size).toBeGreaterThan(1);
  });

  it.each([
    ['one', 9, undefined],
    // It has to back up first to get round.
    ['one with a car parked across from it', 6, -33],
  ] as const)('%s that is shut in by the water goes through it in the end', (_, wide, car) => {
    // The street ends thirty meters before the hollow, so it comes back and back.
    const { add, step, life } = streets((b) =>
      b.line([point(-75), point(200)], LifeLine.roadMid, wide, 1),
    );
    if (car) life.parked.push({ ...point(car, -2), hx: 1, hy: 0, vehicle: 'car', paint: 0 });
    const m = add(point(-60), { d: 15 * pm });
    let turns = 0;
    for (let i = 0; i < 1500 && m.x < point(60).x; i++) {
      const { dir } = m;
      step();
      if (dir === 1 && m.dir === -1) turns++;
    }
    expect(turns).toBe(2);
    expect(m.x).toBeGreaterThan(point(60).x);
  });

  it('stand in none that was there before them', () => {
    const { add, step, life } = road();
    const there = (x: number, more?: Partial<Mover>) =>
      add(point(x), { d: (200 + x) * pm, v: undefined, ...more });
    const [dry, , moving, truck] = [there(-90), there(0), there(4, { v: 0 }), there(20, { vehicle: 'truck' })]; // prettier-ignore
    step();
    expect(life.movers).toEqual([dry, moving, truck]);
    // Nobody is taken away while it rises.
    const later = there(0);
    step();
    expect(life.movers).toContain(later);
  });

  it.each(['jeepney', 'bus', 'truck'] as const)('a %s goes through slowly', (vehicle) => {
    const { add, step, depth } = road();
    const m = add(point(-120), { d: 80 * pm, vehicle });
    let hardest = 0,
      least = Infinity;
    for (let i = 0; i < 900 && m.x < point(90).x; i++) {
      const was = m.v!;
      step();
      hardest = Math.max(hardest, (was - m.v!) / pm / 0.1);
      if (depth(m) > WADE.light) least = Math.min(least, m.v! / pm);
      expect(m.dir).toBe(1);
    }
    expect(m.x).toBeGreaterThan(point(90).x);
    expect(least).toBeGreaterThan(1);
    expect(least).toBeLessThan(3);
    // It has slowed down by the time it gets there.
    expect(hardest).toBeLessThan(3);
    expect(m.v! / pm).toBeGreaterThan(5);
  });

  it('the truck that the line crew comes in goes through quicker than others', () => {
    const [truck, crew] = (['truck', 'linetruck'] as const).map((vehicle) => {
      const { add, step } = road();
      const m = add(point(-120), { d: 80 * pm, vehicle });
      let steps = 0;
      for (; steps < 900 && m.x < point(90).x; steps++) step();
      return steps;
    });
    expect(crew).toBeLessThan(0.75 * truck!);
  });

  it('a car that may not turn round creeps through', () => {
    const { add, step } = road(1);
    const m = add(point(-120), { d: 80 * pm, vehicle: 'car' });
    let stood = 0;
    for (let i = 0; i < 800 && m.x < point(80).x; i++) {
      step();
      if ((m.v ?? 0) < 0.05 * pm) stood++;
    }
    expect(m.x).toBeGreaterThan(point(80).x);
    expect(stood).toBe(0);
  });

  it('one that is caught by rising water goes on out of it', () => {
    const { add, step } = road();
    const m = add(point(0), { d: 200 * pm });
    for (let i = 0; i < 400; i++) step();
    expect(m.dir).toBe(1);
    expect(m.x).toBeGreaterThan(point(60).x);
  });

  it('a tricycle takes the dry street of two, whatever it would have chosen', () => {
    const chosen = (vehicle: 'tricycle' | 'bicycle', seed: number) => {
      const { add, step } = fork();
      const m = add(point(-150), { d: 40 * pm, vehicle, routing: { seed, turns: 0 } });
      for (let i = 0; i < 300 && m.line === 0; i++) step();
      return m.line;
    };
    const seeds = [1, 2, 3, 4, 5, 6];
    expect(new Set(seeds.map((seed) => chosen('tricycle', seed)))).toEqual(new Set([2]));
    expect(chosen('bicycle', 1)).toBe(2);
  });

  it('a tricycle changes its mind when the street it wants fills up, but not on a crossing', () => {
    const planned = (seed: number) => {
      const { life, add, flood } = fork();
      const m = add(point(-90), { d: 100 * pm, routing: { seed, turns: 0 } });
      const plan = (water?: Flood) => {
        life.prepareTraffic(() => true, water);
        return m.routing!.plan!.exit >> 1;
      };
      return { m, dry: plan(), plan, flood };
    };
    const { m, plan, flood } = [1, 2, 3, 4, 5, 6].map(planned).find(({ dry }) => dry === 1)!;
    m.junctionRoute = { key: 'taken', exits: [] };
    expect(plan(flood)).toBe(1);
    delete m.junctionRoute;
    expect(plan(flood)).toBe(2);
  });
});

it('lets no light vehicle appear in deep water', () => {
  const { add, life, step } = road();
  step();
  const fits = (x: number, vehicle: Mover['vehicle']) => {
    const m = add(point(x), { d: (200 + x) * pm, vehicle });
    return birthFits({ lives: [life] } as unknown as BirthContext, life, m, () => true);
  };
  expect([fits(0, 'tricycle'), fits(0, 'jeepney'), fits(-100, 'tricycle')]).toEqual([
    false,
    true,
    true,
  ]);
});

it('water over a clogged drain slows the lane that it covers, and no other', () => {
  // How long a car takes for the 60 m past it, on the left or right half of the street.
  const takes = (lane: number, dir: 1 | -1, wet = true) => {
    const { life, world, flood, add } = road();
    const m = add(point(-30 * dir), {
      d: (200 - 30 * dir) * pm,
      dir,
      hx: dir,
      lane,
      vehicle: 'car',
    });
    const right = life.offsetOf(m) * dir;
    const [x, y] = metersFrom(flood.anchor, ...tileToLngLat(tile, point(0, 2.6)));
    const pond = { at: [x, y] as const, way: [1, 0] as const, long: 7, deep: 0.2 };
    const dry: Flood = { ...flood, level: 0, lowlands: [], ponds: wet ? [pond] : [] };
    let time = 0;
    for (; (m.x - middle.x) * dir < 30 * pm && time < 60; time += 0.1)
      world.step(0.1, undefined, 18, undefined, undefined, { rain: 1, minutes: 600, flood: dry });
    return { time, right };
  };
  const [with_, against] = [1, -1].map((dir) => ({
    wet: takes(0, dir as 1 | -1),
    dry: takes(0, dir as 1 | -1, false),
  }));
  // One of the two drives on the side of the street where it stands.
  const [through, past] = with_!.wet.right > 0 ? [with_!, against!] : [against!, with_!];
  expect(through.wet.right).toBeGreaterThan(0.5);
  expect(through.wet.time).toBeGreaterThan(1.1 * through.dry.time);
  expect(past.wet.time).toBeCloseTo(past.dry.time, 0);
});

describe('people and animals in the water', () => {
  /** A path through the hollow, and a street beside it that nobody uses. */
  const path = () => streets((b) => b.line([point(-200), point(200)], LifeLine.path, 3));
  const person: Partial<Mover> = {
    ...{ kind: 'person', vehicle: undefined, speed: 1.3 * pm, v: undefined, group: [walker] },
  };

  it('go slowly, and stop for nothing until they are out of it', () => {
    const { add, step, depth, life, world } = path();
    const m = add(point(-55), { ...person, d: 145 * pm });
    const dog = add(point(-20, 0), { ...person, kind: 'dog', group: undefined, d: 180 * pm });
    dog.pause = 60;
    dog.lying = true;
    const fastest = { shallow: 0, deep: 0 },
      told = [0, 0];
    let i = 0;
    for (; i < 3000 && m.x < point(48).x; i++) {
      const { x } = m;
      if (depth(m) > 0.35) m.pause = 20;
      step();
      const pace = (m.x - x) / pm / 0.1;
      const deep = depth(m);
      if (deep > 0.45) fastest.deep = Math.max(fastest.deep, pace);
      else if (deep > 0.23) fastest.shallow = Math.max(fastest.shallow, pace);
      if (i === 5) expect(dog.pause).toBe(0);
      if (i === 5) expect(dog.lying).toBe(false);
      // How fast they go is told only while they are in it.
      if (i % 100 === 0) {
        const [seen] = world
          .visible(20, activityLevels(1), tileToLngLat(tile, m))
          .filter(({ people }) => people);
        // The path lies a kerb higher than the street beside it.
        const wades = deep - FLOOD.kerb > WADE.wet;
        told[wades ? 1 : 0]!++;
        if (wades) expect(seen!.speed).toBeCloseTo(m.v! / pm);
        else expect(seen).not.toHaveProperty('speed');
      }
    }
    expect(Math.min(...told)).toBeGreaterThan(2);
    expect(m.x).toBeGreaterThan(point(48).x);
    expect(life.movers).toContain(m);
    expect(fastest.shallow).toBeGreaterThan(0.5);
    expect(fastest.shallow).toBeLessThan(0.8);
    expect(fastest.deep).toBeLessThan(0.55);
    expect(fastest.deep).toBeGreaterThan(0.3);
  });

  it('step aside no faster than they wade, on their feet', () => {
    const { add, step, depth } = path();
    const dog: Partial<Mover> = { ...person, kind: 'dog', group: undefined };
    const both = [
      add(point(-6), { ...dog, d: 194 * pm, rank: 0.04 }),
      add(point(6), { ...dog, d: 194 * pm, dir: -1, from: 1, hx: -1, rank: 0.6 }),
    ];
    let aside = 0;
    for (let i = 0; i < 300; i++) {
      const before = both.map(({ avoid = 0, walked = 0 }) => ({ avoid, walked }));
      step();
      both.forEach((m, k) => {
        expect(depth(m)).toBeGreaterThan(0.4);
        const over = Math.abs((m.avoid ?? 0) - before[k]!.avoid);
        aside = Math.max(aside, over / 0.1);
        expect((m.walked ?? 0) - before[k]!.walked).toBeGreaterThanOrEqual(over - 1e-9);
      });
    }
    expect(aside).toBeGreaterThan(0.3);
    expect(aside).toBeLessThan(0.6);
  });
});

it('nobody runs for cover through deep water', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0, y: 30 },
      { x: 200, y: 30 },
    ],
    LifeLine.path,
  );
  b.site({ x: 60, y: 30 }, 2, 7, true);
  const covers = [Infinity, 0.45].map((stride) => {
    const scene = new LocalScenes(b.finish(), 1, 8, []);
    scene.stride = () => stride;
    const p: Mover = {
      ...{ kind: 'person', line: 0, from: 0, dir: 1, d: 30, speed: 1, paint: 0, lane: 0, pause: 0 },
      ...{ rank: 0, x: 30, y: 30, hx: 1, hy: 0, group: [{ ...walker, umbrella: 1 }] },
    };
    scene.reserve(p, 0);
    for (let i = 0; i < 50; i++) scene.step(0.1, [p], { rain: 1 });
    return p.x - 30;
  });
  expect(covers[0]).toBeGreaterThan(12);
  expect(covers[1]).toBeCloseTo(5 * 0.45);
});

describe('traffic about a deep hollow', () => {
  const heavy = (m: Mover) => ['jeepney', 'bus', 'truck'].includes(m.vehicle!);
  /** So many seconds of it: who has been in the deep, and how long anyone has stood at a stretch. */
  const watch = ({ life, step, depth }: ReturnType<typeof streets>, seconds: number) => {
    const all = [...life.movers];
    const stands = new Map<Mover, number>();
    const waded = new Set<Mover>();
    let longest = 0;
    for (let i = 0; i < seconds * 10; i++) {
      step();
      for (const m of all) {
        if (depth(m) > WADE.light) waded.add(m);
        const stood = (m.v ?? 0) < 0.05 * pm ? (stands.get(m) ?? 0) + 0.1 : 0;
        stands.set(m, stood);
        longest = Math.max(longest, stood);
      }
    }
    expect(life.movers).toEqual(all);
    return { waded: [...waded], longest };
  };

  it('does not lock up where light and heavy meet it on one street', () => {
    const town = road();
    const kinds = ['tricycle', 'jeepney', 'car', 'truck', 'motorcycle', 'bus'] as const;
    for (let i = 0; i < 12; i++) {
      const [vehicle, dir] = [kinds[(i * 5) % 6], i & 1 ? 1 : -1] as const;
      const d = (15 + 12 * i) * pm;
      town.add(point(dir * -200 + (dir * d) / pm), {
        ...{ vehicle, dir, d, hx: dir, from: dir === 1 ? 0 : 1, rank: i / 12, v: 0 },
        ...{ speed: (5 + (i % 4)) * pm, routing: { seed: i * 7919, turns: 0 } },
      });
    }
    const { waded, longest } = watch(town, 150);
    expect(waded.filter(heavy).length).toBe(6);
    expect(longest).toBeLessThan(15);
  });

  it('lets a light one give way where two cannot pass', () => {
    const lane = streets((b) => {
      b.line([point(-200), point(200)], LifeLine.roadMinor, 3, 1);
      const walls = [-2, 1.7].map((y) => [
        ...[point(-200, y), point(200, y), point(200, y + 0.3), point(-200, y + 0.3)],
        point(-200, y),
      ]);
      for (const wall of walls) b.area('blocked', [wall]);
    });
    const truck = lane.add(point(-28), { d: 172 * pm, vehicle: 'truck', speed: 4 * pm });
    const rider = lane.add(point(28), {
      ...{ d: 172 * pm, from: 1, dir: -1, hx: -1, vehicle: 'motorcycle', speed: 5 * pm },
    });
    const { longest } = watch(lane, 75);
    expect(rider.dir).toBe(1);
    expect(truck.x).toBeGreaterThan(point(40).x);
    expect(longest).toBeGreaterThan(5);
    expect(longest).toBeLessThan(15);
  });

  it('is no jam in a town, where the light go round and the heavy go through', () => {
    const BLOCK = 95;
    const blocks: { from: { x: number; y: number }; hx: number; hy: number }[] = [];
    // A line for each block, so that every corner is a choice.
    const town = streets((b) => {
      for (let street = -1; street <= 1; street++)
        for (let block = -1; block < 1; block++)
          for (const [hx, hy] of [
            [1, 0],
            [0, 1],
          ] as const) {
            const at = (along: number) =>
              point((hx ? along : street) * BLOCK, (hy ? along : street) * BLOCK);
            blocks.push({ from: at(block), hx, hy });
            b.line([at(block), at(block + 1)], LifeLine.roadMid, 9, blocks.length);
          }
    });
    const kinds = ['tricycle', 'jeepney', 'car', 'bus', 'motorcycle', 'truck'] as const;
    for (const [line, { from, hx, hy }] of [...blocks, ...blocks.slice(0, 2)].entries()) {
      const d = (line < 12 ? 40 : 65) * pm;
      town.add(
        { x: from.x + hx * d, y: from.y + hy * d },
        {
          ...{ line: line % 12, from: (line % 12) * 2, d, hx, hy, rank: line / 14, v: 0 },
          ...{ vehicle: kinds[line % 6], speed: (5 + (line % 4)) * pm },
          routing: { seed: line * 7919, turns: 0 },
        },
      );
    }
    const { waded, longest } = watch(town, 120);
    expect(waded.filter(heavy).length).toBeGreaterThan(3);
    // They wait their turn at the crossing, which takes as long when it is dry.
    expect(longest).toBeLessThan(35);
  });
});
