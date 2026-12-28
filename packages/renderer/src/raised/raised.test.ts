import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { packRaised, Raised, type RaisedKind } from '../raster/raised-records';
import { RaisedThings, type RaisedScene, sitesOf } from '.';
import { vinesOn } from './fences';
import { GAME, gameAt } from './game';
import { clipped, layoutOf, type Roof } from './layout';
import { atPumps, baysAt, BELOW, Games, lightUnder, onFloors, sidesAt } from './people';
import { benchesOf, columnsUnder, COLUMNS, COURT, courtOf, lampsUnder, pumpsOf } from './roofs';
import { floorsOf, FLOORS } from './sites';

const TILE = { z: 16, x: 55195, y: 30262 };
const UNIT = metersPerUnit(TILE);
/** A roof so many m long and wide, with its middle there in its tile. */
const box = (long: number, wide: number, [x, y] = [2000, 2000], tile = TILE) => {
  const [a, b] = [long / 2 / UNIT, wide / 2 / UNIT];
  return { tile, points: [[-a, -b], [a, -b], [a, b], [-a, b]].map(([dx, dy]) => ({ x: x + dx!, y: y + dy! })) }; // prettier-ignore
};
const roof = (kind: RaisedKind, long: number, wide: number, own = 7): Roof => {
  const raised = packRaised([{ kind, own, size: 6, points: box(long, wide).points }])!;
  return layoutOf([{ tile: TILE, raised }]).roofs[0]!;
};

describe('layoutOf', () => {
  it('lays a roof out along its long side', () => {
    const { half, corners, high } = roof(Raised.court, 18, 32);
    expect(half[0]).toBeCloseTo(16, 1);
    expect(half[1]).toBeCloseTo(9, 1);
    expect([corners.length, high]).toEqual([4, 6]);
  });
  it('makes one of what two tiles have of a roof', () => {
    // A tile keeps a little of what goes on in the next one, and cuts it straight off there.
    const margin = 80;
    const cut = (tile: typeof TILE, x: number) => ({
      tile,
      raised: packRaised([
        {
          ...{ kind: Raised.court, own: 9, size: 6 },
          points: box(30, 16, [x, 2000]).points.map((p) => ({
            ...p,
            x: Math.min(EXTENT + margin, Math.max(-margin, p.x)),
          })),
        },
      ])!,
    });
    const { roofs } = layoutOf([cut(TILE, EXTENT), cut({ ...TILE, x: TILE.x + 1 }, 0)]);
    expect(roofs).toHaveLength(1);
    expect(roofs[0]!.half[0]).toBeCloseTo(15, 0);
    expect(roofs[0]!.half[1]).toBeCloseTo(8, 0);
  });
  it('has each part of a wall from one tile only', () => {
    expect(clipped({ x: -50, y: 5 }, { x: 50, y: 5 })).toEqual([{ x: 0, y: 5 }, { x: 50, y: 5 }]); // prettier-ignore
    expect(clipped({ x: -50, y: 5 }, { x: -5, y: 5 })).toBeUndefined();
    expect(clipped({ x: 3, y: EXTENT }, { x: 90, y: EXTENT })).toBeUndefined();
  });
});

describe('what is under a roof', () => {
  it('has columns along its edge, never far apart, and none in the way', () => {
    const one = roof(Raised.court, 32, 18);
    const columns = columnsUnder(one);
    for (const [x, y] of columns)
      expect(Math.min(one.half[0] - Math.abs(x), one.half[1] - Math.abs(y))).toBeCloseTo(COLUMNS.inset, 1); // prettier-ignore
    expect(columns).toHaveLength(2 * (6 + 3));
  });
  it('has a court only where one fits, and benches where there is room', () => {
    expect(courtOf(roof(Raised.court, 32, 18))).toEqual([COURT.full[0] / 2, COURT.full[1] / 2]);
    expect(courtOf(roof(Raised.court, 9, 8))).toBeUndefined();
    expect(courtOf(roof(Raised.shelter, 32, 18))).toBeUndefined();
    expect(benchesOf(roof(Raised.court, 32, 18))).toEqual([]);
    const wide = roof(Raised.court, 38, 33);
    expect(benchesOf(wide)).toHaveLength(COURT.benches.rows);
    expect(Math.max(...benchesOf(wide))).toBeLessThan(wide.half[1]);
  });
  it('has pumps under a canopy, with its columns between them', () => {
    const one = roof(Raised.fuel, 28, 8);
    expect(pumpsOf(one)).toHaveLength(3);
    expect(pumpsOf(roof(Raised.fuel, 18, 16))).toHaveLength(2);
    for (const [x] of columnsUnder(one))
      for (const [pump] of pumpsOf(one)) expect(Math.abs(x - pump)).toBeGreaterThan(2);
  });
});

describe('the light under a roof', () => {
  it('comes from lamps, which only a court and a gas station have', () => {
    for (const one of [roof(Raised.court, 32, 18), roof(Raised.fuel, 28, 8)]) {
      const lamps = lampsUnder(one);
      expect(lamps.length).toBeGreaterThan(1);
      for (const [x, y] of lamps) {
        expect(Math.abs(x)).toBeLessThan(one.half[0]);
        expect(Math.abs(y)).toBeLessThan(one.half[1]);
      }
    }
    expect(lampsUnder(roof(Raised.shelter, 32, 18))).toEqual([]);
    expect(lampsUnder(roof(Raised.walk, 32, 3))).toEqual([]);
  });
  it('burns as long as somebody plays, or all night at a gas station, and never without power', () => {
    const at = (hour: number, powered = true) =>
      [Raised.court, Raised.fuel, Raised.shelter].map((kind) => lightUnder(kind, { minutes: hour * 60, powered })); // prettier-ignore
    expect(at(12)).toEqual(['day', 'day', 'day']);
    expect(at(19)).toEqual(['lamps', 'lamps', 'dark']);
    expect(at(22)).toEqual(['dark', 'lamps', 'dark']);
    expect(at(3)).toEqual(['dark', 'lamps', 'dark']);
    expect(at(19, false)).toEqual(['dark', 'dark', 'dark']);
  });
});

describe('gameAt', () => {
  const half = [14, 7.5] as const;
  it('keeps everybody on the court, and nothing jumps', () => {
    let last = gameAt(0, half, 5, 42);
    for (let time = 0.05; time < 6 * GAME.lasts; time += 0.05) {
      const now = gameAt(time, half, 5, 42);
      expect(now.players).toHaveLength(10);
      now.players.forEach(({ at }, i) => {
        expect(Math.abs(at[0])).toBeLessThan(half[0] + 1);
        expect(Math.abs(at[1])).toBeLessThan(half[1] + 1);
        const was = last.players[i]!.at;
        expect(Math.hypot(at[0] - was[0], at[1] - was[1])).toBeLessThan(0.6);
      });
      expect(now.ball.high).toBeGreaterThan(0);
      expect(now.ball.high).toBeLessThan(6);
      expect(Math.hypot(now.ball.at[0] - last.ball.at[0], now.ball.at[1] - last.ball.at[1])).toBeLessThan(2.2); // prettier-ignore
      last = now;
    }
  });
  it('has one with the ball until it is shot', () => {
    const holders = (time: number) => gameAt(time, half, 3, 1).players.filter(({ hasBall }) => hasBall); // prettier-ignore
    expect(holders(0.6 * GAME.lasts)).toHaveLength(1);
    expect(holders((GAME.shot + 0.02) * GAME.lasts)).toHaveLength(0);
  });
});

describe('who is under them', () => {
  const hour = (minutes: number, time = 0) => ({ time, minutes, powered: true });
  it('plays in the evening, not at night, nor in the dark', () => {
    const half = [14, 7.5] as const;
    expect(sidesAt(hour(18 * 60), 5, half)).toBe(5);
    expect(sidesAt(hour(18 * 60), 5, [7, 4])).toBe(3);
    expect(sidesAt(hour(2 * 60), 5, half)).toBe(0);
    expect(sidesAt({ ...hour(19 * 60), powered: false }, 5, half)).toBe(0);
    expect(sidesAt({ ...hour(17 * 60 + 10), powered: false }, 5, half)).toBe(5);
  });
  it('is heard: the ball on the floor, and each basket once', () => {
    const games = new Games(),
      court = roof(Raised.court, 38, 33);
    const heard: string[] = [];
    let baskets = 0;
    const turns = 12;
    for (let time = 0; time < turns * GAME.lasts; time += 0.1) {
      const cues: Parameters<Games['on']>[2] = [];
      const agents = games.on(court, hour(18 * 60, time), cues);
      expect(new Set(agents.map(({ drawSeed }) => drawSeed)).size).toBe(agents.length);
      heard.push(...cues.map(({ kind }) => kind));
      baskets += cues.filter(({ kind }) => kind === 'basket').length;
    }
    expect(baskets).toBeGreaterThan(1);
    expect(baskets).toBeLessThan(turns);
    expect(heard.filter((kind) => kind === 'dribble').length).toBeGreaterThan(5 * turns);
  });
  it('fills up beside the pumps, with an attendant and now and then the hose', () => {
    const canopy = roof(Raised.fuel, 28, 10);
    const all = Array.from({ length: 24 }, (_, i) =>
      baysAt(canopy, hour(i * 60 + 30, i * 7)),
    ).flat();
    expect(all.length).toBeGreaterThan(10);
    expect(new Set(all.map(({ fills }) => fills)).size).toBe(2);
    for (const { at, pump } of all) expect(Math.abs(at[1] - pump[1])).toBeGreaterThan(0.5);
    expect(atPumps(canopy, all.slice(0, 1)).map(({ kind }) => kind)).toEqual(['vehicle', 'person']);
  });
});

const site = (works: Partial<NonNullable<VisibleAgent['works']>>) =>
  ({
    ...{ kind: 'person', lng: 123.19, lat: 13.62, flap: 0, builds: true, drawSeed: 5 },
    works: { kind: 'building', length: 20, width: 12, amount: 0.5, ...works },
  }) as VisibleAgent;

describe('building sites', () => {
  it('knows its floors by how high it is', () => {
    const { high, roof: top } = FLOORS;
    expect(floorsOf(site({ stage: 'steel', high: 2 * high }).works!)).toMatchObject({ up: 2, done: 1, casting: true }); // prettier-ignore
    expect(floorsOf(site({ stage: 'columns', high: 2 * high }).works!)).toMatchObject({ up: 2, done: 2 }); // prettier-ignore
    expect(floorsOf(site({ stage: 'done', high: 3 * high + top }).works!)).toMatchObject({ up: 3, closed: true }); // prettier-ignore
  });
  it('has as many floors as a flat roof is high', () => {
    expect(floorsOf(site({ stage: 'done', flat: true, high: 4 * FLOORS.high }).works!)).toMatchObject({ up: 4, closed: true }); // prettier-ignore
  });
  it('has workers on every floor that is up, each on that floor', () => {
    const crew = onFloors(site({ stage: 'steel', high: 2 * FLOORS.high }), 40);
    expect(crew).toHaveLength(2 * BELOW.each);
    expect(crew.map(({ up }) => up)).toEqual([0, 0, FLOORS.high, FLOORS.high]);
  });
  it('goes by the fence and the crane beside it', () => {
    const near = { ...site({ kind: 'lot' }), lng: 123.19005 };
    const far = { ...site({ kind: 'crane' }), lng: 123.195 };
    const [one] = sitesOf([site({}), near, far]);
    expect([one!.lot, one!.crane]).toEqual([near, undefined]);
    expect(sitesOf([])).toEqual([]);
  });
});

it('has vines on some walls once they are out, and on none in a city without', () => {
  const of = (overgrown?: number) => Array.from({ length: 200 }, (_, i) => vinesOn(i, 0, overgrown)).filter(Boolean).length; // prettier-ignore
  expect(of()).toBe(0);
  expect(of(0.1)).toBe(0);
  expect(of(1)).toBeGreaterThan(60);
  expect(of(0.5)).toBeLessThan(of(1));
});

describe('RaisedThings', () => {
  const court = roof(Raised.court, 38, 33);
  const [lng, lat] = court.plot.middle;
  const tiles = [
    { tile: TILE, mesh: { raised: packRaised([{ kind: Raised.court, own: 7, size: 6, points: box(38, 33).points }])! } }, // prettier-ignore
  ];
  const scene = (over: Partial<RaisedScene> = {}): RaisedScene => ({
    ...{
      camera: { lng, lat, zoom: 20.4 },
      bounds: [lng - 0.0005, lat - 0.0005, lng + 0.0005, lat + 0.0005],
    },
    ...{ tiles, agents: [], time: 10, now: 10, minutes: 18 * 60, overgrown: undefined, dark: () => false, peopled: true }, // prettier-ignore
    ...over,
  });
  const lists = (all: RaisedThings) =>
    (['stands', 'lies', 'rising'] as const).map((name) => (all as unknown as Record<string, { length: number; version: number }>)[name]!); // prettier-ignore

  it('is filled once, and again only when what it shows has changed', () => {
    const all = new RaisedThings();
    all.step(scene());
    const [stands] = lists(all) as [{ length: number; version: number }];
    expect(stands.length).toBeGreaterThan(0);
    const { version } = stands;
    for (let time = 11; time < 30; time += 0.5) all.step(scene({ time, now: time }));
    expect(stands.version).toBe(version);
    // Also while the city's own clock stands still.
    all.step(scene({ time: 29.5, now: 40, dark: () => true }));
    expect(stands.version).toBe(version + 1);
  });
  it('is drawn anew as its lamps go out', () => {
    const all = new RaisedThings();
    all.step(scene({ minutes: 19 * 60 }));
    const [stands] = lists(all) as [{ length: number; version: number }];
    const { version } = stands;
    all.step(scene({ minutes: 20 * 60 }));
    expect(stands.version).toBe(version);
    all.step(scene({ minutes: 22 * 60 }));
    expect(stands.version).toBe(version + 1);
  });
  it('has the hoses in a list of their own, filled again only as one goes in or out', () => {
    const fuel = { kind: Raised.fuel, own: 7, size: 5, points: box(24, 14).points };
    const all = new RaisedThings();
    const station = [{ tile: TILE, mesh: { raised: packRaised([fuel])! } }];
    const of = (name: string) =>
      (all as unknown as Record<string, { length: number; version: number }>)[name]!;
    const step = (time: number, minutes = 17 * 60) =>
      all.step(scene({ tiles: station, time, now: time, minutes }));
    step(0);
    const [stands, versions, lengths] = [of('stands').version, new Set<number>(), new Set<number>()]; // prettier-ignore
    for (let time = 0; time < 26; time += 0.1) {
      step(time);
      versions.add(of('hoses').version);
      lengths.add(of('hoses').length);
    }
    expect(of('stands').version).toBe(stands);
    expect(lengths.size).toBeGreaterThan(1);
    // Each of at most eight cars has its hose put in and taken out once.
    expect(versions.size).toBeLessThanOrEqual(17);
  });
  it('has the wall that is nearest to a place, and none under a roof without a slack', () => {
    const line = (y: number) => [{ x: 1000, y }, { x: 1400, y }]; // prettier-ignore
    const raised = packRaised([
      { kind: Raised.hedge, own: 1, size: 0, points: line(1000) },
      { kind: Raised.wall, own: 2, size: 0, points: line(1010) },
    ])!;
    const all = new RaisedThings();
    all.step(scene({ tiles: [{ tile: TILE, mesh: { raised } }] }));
    const place = tileToLngLat(TILE, { x: 1200, y: 1009 });
    expect(all.at(place, 3)?.of).toBe('wall');
    expect(all.at(place)).toBeUndefined();
  });
  it('answers for the court that one points at', () => {
    const all = new RaisedThings();
    expect(all.at([lng, lat], 1)).toBeUndefined();
    all.step(scene());
    expect(all.at([lng, lat], 1)?.of).toBe('court');
    expect(all.at([lng + 0.01, lat], 1)).toBeUndefined();
    expect(all.names(scene().bounds)).toEqual(['courts']);
    expect(all.agents.length).toBeGreaterThan(10);
  });
  it('has nobody on a map that is quiet, and nothing at all from afar or without a tilt', () => {
    const all = new RaisedThings();
    all.step(scene({ peopled: false }));
    expect(all.agents).toEqual([]);
    expect(all.names(scene().bounds)).toEqual(['courts']);
    all.step(scene({ camera: { lng, lat, zoom: 17 } }));
    expect(all.names(scene().bounds)).toEqual([]);
    all.step(undefined);
    expect(all.at([lng, lat], 1)).toBeUndefined();
  });
  it('has no building site in a quiet story either', () => {
    const building = { kind: 'person', prop: 'box', lng, lat, drawSeed: 5, flap: 0, builds: true, works: { kind: 'building', stage: 'columns', length: 14, width: 10, high: 2, amount: 0.5 } } as unknown as VisibleAgent; // prettier-ignore
    const all = new RaisedThings();
    all.step(scene({ agents: [building] }));
    expect(all.raises(building)).toBe(true);
    all.step(scene({ agents: [building], peopled: false }));
    expect(all.raises(building)).toBe(false);
  });
});
