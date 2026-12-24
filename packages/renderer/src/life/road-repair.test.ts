import type { ProcessionRoute } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LifeViewContext } from './births';
import { activityLevels } from './config';
import { LifeWorld, type Mover, type TileLife, type VisibleAgent } from './simulate';
import { REPAIR, REPAIR_LABELS, RoadRepair, repairAt } from './road-repair';
import { lookedAround, narrowOf, REPAIR_SITES, repairSite } from './road-repair-sites';
import type { LngLatBounds } from './procession';
import {
  driver,
  placeOf,
  streetGeometry,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { JUNCTION_X, TILE, town, worldOf } from './testing/road-repair';

const DAY = 20_811;
const hours = { from: 7, to: 17 };
const config = { hours, share: 1 };
/** An hour at which they do each part. */
const AT = { cut: 7.5, dig: 10, fill: 13.5, roll: 15.5, open: 16.8 };

type Env = { today: number | undefined; flying?: boolean; minutes: number; rain: number }; // prettier-ignore
function crewAt(hour = AT.dig, { past = false, rain = 0 } = {}) {
  const life = town();
  const { world, tiles, narrows } = worldOf(life);
  const repair = new RoadRepair(config, world);
  const env: Env = { today: past ? undefined : DAY, minutes: hour * 60, rain };
  const step = (seconds: number, now: Partial<Env> = {}) => {
    Object.assign(env, now);
    for (let t = 0; t < seconds; t += 0.1) repair.step(0.1, env);
  };
  const site = repairSite(life, DAY, 1, { routes: [] })!;
  const narrow = narrowOf(life, site);
  /** What there is at today's place. */
  const show = (zoom = 18, east = 0, at = narrow.at) => {
    const [lng, lat] = [at[0] + east / 111_000, at[1]];
    const bounds = [lng, lat, lng, lat] as const;
    const agents: VisibleAgent[] = [];
    repair.show(agents, zoom, bounds);
    return agents;
  };
  /** All there is of them, wherever they are. */
  const everywhere = () => {
    const agents: VisibleAgent[] = [];
    repair.show(agents, 18, undefined);
    return agents;
  };
  // By then they have looked round the tile.
  step(8);
  return { repair, life, tiles, narrows, step, show, everywhere, site, narrow };
}
const at = ([x, y]: [number, number], { tile } = { tile: TILE }) => tileToLngLat(tile, { x, y });
const things = (agents: VisibleAgent[]) => agents.map(({ works }) => works?.kind ?? 'other');
const count = (agents: VisibleAgent[], kind: string) =>
  things(agents).filter((k) => k === kind).length;
const labeled = (agents: VisibleAgent[], label: string) =>
  agents.filter(({ fieldLabel }) => fieldLabel === label);
const crewOf = (agents: VisibleAgent[]) => labeled(agents, REPAIR_LABELS.worker);

describe('how far a repair is', () => {
  it('follows from the hour alone', () => {
    for (const [stage, hour] of Object.entries(AT))
      expect(repairAt(hour, hours)?.stage).toBe(stage);
    for (const hour of [0, 6.9, 17, 23]) expect(repairAt(hour, hours)).toBeUndefined();
  });

  it('digs deeper and piles up the soil, then fills it in with gravel and covers it', () => {
    const [cut, dug, filled, rolled] = [7.5, 12.5, 14, 16].map((hour) => repairAt(hour, hours)!);
    expect(cut!.pit).toBeLessThan(dug!.pit);
    expect(cut!.soil).toBeLessThan(dug!.soil);
    expect([cut!.gravel, dug!.gravel > 0]).toEqual([0, true]);
    expect(filled!.pit).toBeLessThan(dug!.pit);
    expect(filled!.soil).toBeLessThan(dug!.soil);
    expect([rolled!.soil, rolled!.gravel, rolled!.surfaced]).toEqual([0, 0, true]);
    expect([dug!.surfaced, filled!.surfaced]).toEqual([false, false]);
  });
});

describe('a crew that repairs a street', () => {
  it('fences off its place through the working hours, and no longer', () => {
    const { narrows, narrow, step } = crewAt(6);
    expect(narrows.wanted).toEqual([]);
    step(0.1, { minutes: AT.cut * 60 });
    expect(narrows.wanted).toEqual([narrow]);
    const { calls } = narrows;
    step(5, { minutes: AT.roll * 60 });
    expect(narrows.calls).toBe(calls);
    step(0.1, { minutes: AT.open * 60 });
    expect(narrows.wanted).toEqual([]);
  });

  it('is only there once the traffic goes round it, and until the last car has', () => {
    const { narrows, step, show } = crewAt();
    narrows.placed = false;
    expect(show()).toEqual([]);
    narrows.placed = true;
    expect(count(show(), 'pit')).toBe(1);
    step(0.1, { minutes: AT.open * 60 });
    expect(labeled(show(), REPAIR_LABELS.flagger)).toHaveLength(2);
    narrows.placed = false;
    step(0.1);
    expect(things(show())).toEqual([]);
  });

  it('keeps everyone and everything inside what is fenced off, all day long', () => {
    const { step, show, life, site, narrow } = crewAt(AT.cut);
    const [along, across] = [narrow.length / 2 + 0.01, narrow.across];
    for (let hour = 7; hour < 16.5; hour += 0.25) {
      step(6, { minutes: hour * 60 });
      const agents = show();
      expect(agents.length).toBeLessThanOrEqual(25);
      for (const agent of agents) {
        const { x, y } = lngLatToTile(TILE, agent.lng, agent.lat);
        const [dx, dy] = [x - site.x, y - site.y].map((d) => d / life.perMeter) as [number, number];
        const place = [dx * site.hx + dy * site.hy, dy * site.hx - dx * site.hy] as const;
        const [length, width] = agent.works
          ? [agent.works.length / 2, agent.works.width / 2]
          : agent.vehicle
            ? [1.4, 0.7]
            : [0.25, 0.25];
        const what = `${agent.fieldLabel ?? agent.vehicle} at ${hour}`;
        expect(Math.abs(place[0]) + length, what).toBeLessThanOrEqual(along);
        expect(place[1] - width, what).toBeGreaterThanOrEqual(across[0] - 0.01);
        expect(place[1] + width, what).toBeLessThanOrEqual(across[1] + 0.01);
      }
    }
  });

  it('is five people and a roller, each of whom can be told apart', () => {
    for (const hour of Object.values(AT).slice(0, 4)) {
      const { show } = crewAt(hour);
      const agents = show();
      expect(crewOf(agents)).toHaveLength(3);
      expect(labeled(agents, REPAIR_LABELS.flagger)).toHaveLength(2);
      expect(agents.filter(({ vehicle }) => vehicle === 'roller')).toHaveLength(1);
      expect(agents.filter(({ people }) => people).every(({ stays }) => stays)).toBe(true);
      const seeds = agents.map(({ drawSeed }) => drawSeed);
      expect(new Set(seeds).size).toBe(agents.length);
      expect(seeds).not.toContain(undefined);
    }
  });

  it('has nobody hidden by the roller', () => {
    for (const hour of Object.values(AT).slice(0, 4)) {
      const { step, show, life } = crewAt(hour);
      for (let i = 0; i < 40; i++) {
        step(1);
        const agents = show().map((agent) => ({ agent, at: lngLatToTile(TILE, agent.lng, agent.lat) })); // prettier-ignore
        const roller = agents.find(({ agent }) => agent.vehicle)!;
        for (const { agent, at } of agents.filter(({ agent }) => agent.people)) {
          const apart = Math.hypot(at.x - roller.at.x, at.y - roller.at.y) / life.perMeter;
          expect(apart, `${agent.fieldLabel} at ${hour}`).toBeGreaterThan(2);
        }
      }
    }
  });

  it('is there from the start where the visitor looks, and a little later elsewhere', () => {
    const first = (elapsed: number, view?: LifeViewContext) => {
      const life = town();
      vi.spyOn(life, 'present', 'get').mockReturnValue(elapsed);
      const { world, narrows } = worldOf(life);
      const repair = new RoadRepair(config, world);
      const env = { today: DAY, minutes: AT.dig * 60, rain: 0 };
      repair.step(0.1, env, view);
      const once = narrows.wanted.length;
      for (let i = 0; i < 80; i++) repair.step(0.1, env, view);
      return [once, narrows.wanted.length];
    };
    const [lng, lat] = tileToLngLat(TILE, { x: 2000, y: 2000 });
    const at = (lng: number): LifeViewContext => ({
      bounds: [lng, lat, lng + 0.001, lat + 0.001],
      spawnMarginM: 0,
    });
    expect([first(0), first(0, at(lng))]).toEqual(Array(2).fill([1, 1]));
    expect([first(1), first(0, at(lng + 0.01))]).toEqual(Array(2).fill([0, 1]));
  });

  it('does what there is to do by then, and takes turns at it', () => {
    const doing = (hour: number, rain = 0) => {
      const { step, show } = crewAt(hour, { rain });
      const seen = new Set<string>();
      const drills = new Set<number | undefined>();
      for (let i = 0; i < 60; i++) {
        step(2);
        for (const { work, drawSeed } of crewOf(show())) {
          if (work) seen.add(work);
          if (work === 'drill') drills.add(drawSeed);
        }
      }
      return { seen, drills: drills.size };
    };
    const cut = doing(AT.cut);
    expect(cut.seen).toEqual(new Set(['dig', 'lean', 'drill']));
    expect(cut.drills).toBe(3);
    expect(doing(AT.dig).seen).toEqual(new Set(['dig', 'lean', 'rake']));
    expect(doing(AT.roll).seen).toEqual(new Set(['rake', 'lean']));
    // It rains too hard to dig; the street stays closed.
    expect(doing(AT.dig, 1).seen).toEqual(new Set());
    const { narrows } = crewAt(AT.dig, { rain: 1 });
    expect(narrows.wanted).toHaveLength(1);
    // Nobody stands in the hole then.
    const { step, show, site, life } = crewAt(AT.dig, { rain: 1 });
    step(20);
    for (const { lng, lat } of crewOf(show())) {
      const { x, y } = lngLatToTile(TILE, lng, lat);
      const across = (y - site.y) * site.hx - (x - site.x) * site.hy;
      expect(across / life.perMeter).toBeCloseTo(site.width / 2, 1);
    }
  });

  it('rolls the gravel flat, and leaves the roller standing otherwise', () => {
    const roller = (hour: number) => {
      const { step, show, life } = crewAt(hour);
      const xs: number[] = [];
      let parked = 0;
      for (let i = 0; i < 80; i++) {
        step(0.5);
        const agent = show().find(({ vehicle }) => vehicle === 'roller')!;
        xs.push(lngLatToTile(TILE, agent.lng, agent.lat).x / life.perMeter);
        parked += +!!agent.parked;
      }
      const steps = xs.slice(1).map((x, i) => x - xs[i]!);
      return { parked, steps, turns: steps.filter((d, i) => i && d * steps[i - 1]! < 0).length };
    };
    const still = roller(AT.dig);
    expect(still.parked).toBe(80);
    expect(Math.max(...still.steps.map(Math.abs))).toBe(0);
    const rolling = roller(AT.roll);
    expect(rolling.parked).toBe(0);
    expect(rolling.turns).toBeGreaterThan(2);
    expect(Math.max(...rolling.steps.map(Math.abs))).toBeLessThanOrEqual(REPAIR.rolls * 0.51);
  });

  it('shows the cars at each end whose turn it is', () => {
    const { narrows, show, site } = crewAt();
    for (const [turn, works] of [
      [1, ['go', 'stop']],
      [-1, ['stop', 'go']],
      [0, ['stop', 'stop']],
    ] as const) {
      narrows.turn = turn;
      const flaggers = labeled(show(), REPAIR_LABELS.flagger);
      const along = flaggers.map(({ lng, lat, ahead, work }) => {
        const [at, to] = [lngLatToTile(TILE, lng, lat), lngLatToTile(TILE, ahead![0], ahead![1])];
        const end = Math.sign((at.x - site.x) * site.hx);
        // They look at whoever waits.
        expect(Math.sign((to.x - at.x) * site.hx)).toBe(end);
        return [end, work];
      });
      expect(along).toEqual([[-1, works[0]], [1, works[1]]]); // prettier-ignore
    }
  });

  it('shows only the hole from afar, and nobody out of view', () => {
    const { show } = crewAt();
    expect(things(show(17))).toEqual(['pit']);
    expect(show(18, 50)).toEqual([]);
  });

  it('shows in the world however many others there are: the traffic goes round it', () => {
    const { tile, geo } = town();
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'practice', tile, life: geo }]);
    world.setWorks({ repairs: config });
    const weather = { today: DAY, minutes: AT.dig * 60, rain: 0 };
    for (let i = 0; i < 80; i++)
      world.step(0.1, undefined, undefined, undefined, undefined, weather);
    const seen = (most: number) =>
      world
        .visible(18, 1, [0, 0], undefined, undefined, 1, most)
        .filter(({ prop, fieldLabel }) => prop === 'works' || fieldLabel === REPAIR_LABELS.worker);
    expect(things(seen(0))).toContain('pit');
    expect(crewOf(seen(0)).length).toBeGreaterThan(0);
    expect(seen(0)).toEqual(seen(500));
  });
});

describe('on a day months ahead', () => {
  const siteOn = (life: TileLife, day: number) => repairSite(life, day, 1, { routes: [] })!;

  it('has the crew further along, and nobody at work while the days fly by', () => {
    const { step, everywhere, narrows, life } = crewAt();
    const today = things(everywhere()).sort();
    for (const months of [1, 2, 11, 0]) {
      const day = DAY + months * 30;
      step(0.1, { today: day, flying: true });
      expect(narrows.wanted).toEqual([]);
      expect(everywhere()).toEqual([]);
      step(0.1, { flying: false });
      expect(narrows.wanted).toEqual([narrowOf(life, siteOn(life, day))]);
      expect(crewOf(everywhere())).toHaveLength(3);
    }
    expect(things(everywhere()).sort()).toEqual(today);
  });

  it('knows its streets at once in a tile that comes in later, and in a page that opens so', () => {
    const life = town();
    vi.spyOn(life, 'present', 'get').mockReturnValue(0);
    const { world, narrows } = worldOf(life);
    const repair = new RoadRepair({ ...config, share: 0.36 }, world);
    repair.step(0.1, { today: DAY + 90, minutes: 60, rain: 0 });
    expect(narrows.wanted).toEqual([]);
    expect(lookedAround(life)).toBe(true);
  });

  it('waits until an event is over before it looks for room, and only there', () => {
    const { tile, geo } = town();
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    const [x0, x1] = [0, 4096].map((x) => tileToLngLat(TILE, { x, y: 1700 }));
    const route = {
      ...{ id: 'procession/x', kind: 'procession', name: 'x', route: [x0, x1], stops: [] },
      ...{ segments: [{ width_m: 30, sidewalk_m: 0 }], cast: {} },
    } as unknown as ProcessionRoute;
    const next = { ...tile, x: tile.x + 2 };
    world.sync([
      { key: 'here', tile, life: geo },
      { key: 'there', tile: next, life: town({ tile: next }).geo },
    ]);
    world.setProcessions([route]);
    world.step(0.1);
    const [here, there] = [...world.tiles.values()] as [TileLife, TileLife];
    expect([here, there].map((life) => world.closes(life))).toEqual([false, false]);
    world.setLive(route.id, 0.5, '2026');
    expect([here, there].map((life) => world.closes(life))).toEqual([true, false]);
    // What there is room for with the street closed would be another choice than everyone else has.
    const stand = worldOf(town());
    const repair = new RoadRepair(config, stand.world);
    const closes = vi.spyOn(stand.world, 'closes').mockReturnValue(true);
    const look = () => {
      for (let i = 0; i < 80; i++) repair.step(0.1, { today: DAY, minutes: AT.dig * 60, rain: 0 });
      return stand.narrows.wanted.length;
    };
    expect(look()).toBe(0);
    closes.mockReturnValue(false);
    expect(look()).toBe(1);
  });

  it('goes there and back in the world, with the traffic out of its way', () => {
    const { tile, geo } = town();
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'practice', tile, life: geo }]);
    world.setWorks({ repairs: config });
    const step = (seconds: number, ahead?: number) => {
      const weather = { today: DAY, ...(ahead && { ahead }), minutes: AT.dig * 60, rain: 0 };
      for (let t = 0; t < seconds; t += 0.05)
        world.step(0.05, undefined, undefined, undefined, undefined, weather);
    };
    const life = [...world.tiles.values()][0]!;
    /** The one place that is closed, if traffic goes round it by now. */
    const closed = () => {
      const all = [...world.narrows.all()];
      expect(all.length).toBeLessThan(2);
      return all.find(({ id }) => world.narrows.get(id)?.placed)?.id;
    };
    step(6);
    expect(closed()).toBe(siteOn(life, DAY).id);
    for (const months of [3, 1, 0]) {
      step(0.1, months * 30 + 1);
      expect(closed()).toBeUndefined();
      step(2, months * 30);
      expect(closed()).toBe(siteOn(life, DAY + months * 30).id);
    }
  });

  it('comes and goes with the months in view of everyone, and nobody hops aside for it', () => {
    const geo = streetGeometry({ more: (b) => b.peddlerStreet(7) });
    const { world, life, center } = streetWorld(geo, undefined, true);
    const today = [DAY, DAY + 1].find((day) => repairSite(life, day, 1, { routes: [] }))!;
    world.setWorks({ repairs: config });
    const [west, north, east, south] = [...at([0, 0], life), ...at([4096, 4096], life)] as LngLatBounds; // prettier-ignore
    world.updateView({ bounds: [west, south, east, north], spawnMarginM: 0 });
    // As seldom as on the slowest devices.
    const dt = 0.1;
    const kinds = ['car', 'jeepney', 'tricycle', 'truck'] as const;
    const last = new Map<Mover, number>();
    let [now, ahead, born, aside] = [0, 0, 0, 0];
    const step = () => {
      now += dt;
      const dir = born % 2 ? 1 : -1;
      const room = life.movers.every((m) => m.dir !== dir || dir * placeOf(life, m).x > -125);
      if (born <= now / 3 && room)
        life.movers.push(driver(life, kinds[(born++ >> 1) % 4]!, -dir * 150, dir));
      const weather = { today, ...(ahead && { ahead }), minutes: AT.dig * 60, rain: 0 };
      world.step(dt, undefined, 18, undefined, undefined, weather);
      for (const m of [...life.movers]) {
        const { x, y } = placeOf(life, m);
        if (m.dir * x > 150) life.movers.splice(life.movers.indexOf(m), 1);
        aside = Math.max(aside, Math.abs(y - (last.get(m) ?? y)));
        last.set(m, y);
      }
    };
    const placed = () => [...world.narrows.all()].some(({ id }) => world.narrows.get(id)?.placed);
    const rounds = () => life.movers.find((m) => m.dir * placeOf(life, m).y < 0);
    for (let i = 0; i < 400; i++) step();
    for (const [month, rides] of [
      [1, false],
      [0, false],
      [1, true],
    ] as const) {
      expect(placed()).toBe(true);
      // Someone is just going round it.
      for (let i = 0; i < 900 && !rounds(); i++) step();
      const one = rounds()!;
      expect(one).toBeDefined();
      if (rides) {
        const inspection = world.inspection!;
        const seen = world.visible(18, activityLevels(1), center).map((a) => a.inspectionId!);
        const followed = seen.find((id) => inspection.ownerOf(id) === one)!;
        inspection.select({ id: null, revision: 1, time: now, followed }, now);
      }
      for (let i = 1; i <= 16; i++) {
        ahead = Math.round(30 * (month ? i / 16 : 1 - i / 16));
        step();
      }
      expect(placed()).toBe(false);
      // Whoever goes round it is gone with it, but not the one the camera rides along with.
      expect(life.movers.includes(one)).toBe(rides);
      // Its cones stand before anyone has driven far.
      for (let i = 0; i < 8; i++) step();
      expect(placed()).toBe(true);
      for (let i = 0; i < 100; i++) step();
    }
    expect(aside).toBeLessThan(0.5);
  });

  it.each([
    ['is there at once with the month, whoever was in its way in view', true],
    ['waits for them on a day like any other', false],
  ])('%s', (_, flies) => {
    const { tile, geo } = town();
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'practice', tile, life: geo }]);
    world.setWorks({ repairs: config });
    const life = [...world.tiles.values()][0]!;
    const [west, north, east, south] = [...at([0, 0]), ...at([4096, 4096])] as LngLatBounds;
    const bounds: LngLatBounds = [west, south, east, north];
    world.updateView({ bounds, spawnMarginM: 0 });
    const step = (seconds: number, ahead: number, hour: number) => {
      const weather = { today: DAY, ...(ahead && { ahead }), minutes: hour * 60, rain: 0 };
      for (let t = 0; t < seconds; t += 0.05) world.step(0.05, undefined, 18, bounds, undefined, weather); // prettier-ignore
    };
    const site = siteOn(life, DAY + 90);
    // Before they come, someone has stopped where they are to dig, and stays.
    step(6, flies ? 0 : 90, 4);
    const line = Array.from({ length: geo.starts.length - 1 }, (_, i) => i).find(
      (i) => geo.coords[geo.starts[i]! * 2 + 1] === site.y && geo.coords[geo.starts[i]! * 2 + 3] === site.y, // prettier-ignore
    )!;
    const dir = site.hx > 0 ? 1 : -1;
    const from = geo.starts[line]! + (site.x < JUNCTION_X ? 0 : 1);
    const start = dir > 0 ? from : from + 1;
    const stopped = driver(life, 'car', 0, dir, 0, {
      ...{ line, from: start, x: site.x, y: site.y, pause: 1e6 },
      d: Math.abs(site.x - geo.coords[start * 2]!),
    });
    life.movers.push(stopped);
    step(2, 90, AT.dig);
    expect(world.narrows.get(site.id)?.placed).toBe(flies);
    expect(life.movers.includes(stopped)).toBe(!flies);
  });
});

describe('when there is no road repair', () => {
  it('fences off nothing in a past year, and clears up when it ends', () => {
    const { narrows, show, step, repair, tiles } = crewAt(AT.dig, { past: true });
    expect([narrows.wanted, show()]).toEqual([[], []]);
    const again = () => step(3, { today: DAY });
    for (const end of [
      () => step(0.1, { today: undefined }),
      () => repair.clear(),
      () => (tiles.clear(), step(0.1)),
    ]) {
      // prettier-ignore
      narrows.placed = true;
      again();
      expect(narrows.wanted).toHaveLength(1);
      expect(show().length).toBeGreaterThan(5);
      end();
      expect(narrows.wanted).toEqual([]);
      narrows.placed = false;
      step(0.1);
      if (!tiles.size) expect(show()).toEqual([]);
    }
  });

  it('is nowhere in a world whose city has none, and goes when it is turned off', () => {
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    const { tile, geo } = town();
    world.sync([{ key: 'practice', tile, life: geo }]);
    const weather = { today: DAY, minutes: AT.dig * 60, rain: 0 };
    const set = vi.spyOn(world.narrows, 'set'),
      { narrows } = world;
    const step = () => {
      for (let i = 0; i < 80; i++)
        world.step(0.1, undefined, undefined, undefined, undefined, weather);
    };
    step();
    world.setWorks({ collection: { hours } });
    step();
    expect(set).not.toHaveBeenCalled();
    world.setWorks({ repairs: config });
    step();
    expect([...narrows.all()]).toHaveLength(1);
    expect(narrows.size).toBe(1);
    world.setWorks(undefined);
    // At once, though somebody may still be on the way round it: so it is in a past year too.
    expect(narrows.size).toBe(0);
    expect([...narrows.rings()]).toEqual([]);
  });
});

it('gets through a whole day on a street full of traffic', () => {
  const { world, life } = streetWorld(streetGeometry({ more: (b) => b.peddlerStreet(7) }));
  const works = { hours, share: 1 };
  // One street in all: they rest every other day.
  const today = [DAY, DAY + 1].find((day) => repairSite(life, day, 1, { routes: [] }))!;
  const site = repairSite(life, today, 1, { routes: [] })!;
  const narrow = narrowOf(life, site);
  const env = { today, minutes: 0, rain: 0 };
  const repair = new RoadRepair(works, world);
  const seen = new Set<string>();
  const [seconds, hz] = [130, 12];
  /** Which of the two flaggers has let somebody through. */
  const went = new Set<number>();
  let wrong = 0;
  const { through, sideways } = trafficThrough(world, life, narrow, {
    seconds,
    hz,
    edge: 120,
    every: 9,
    tick: (time) => {
      env.minutes = 60 * (6.5 + (14 * time) / seconds);
      repair.step(1 / hz, env);
      const agents: VisibleAgent[] = [];
      repair.show(agents, 18, undefined);
      const state = world.narrows.get(narrow.id);
      for (const kind of things(agents)) seen.add(kind);
      const signs = labeled(agents, REPAIR_LABELS.flagger).map(({ work }) => work);
      // Whoever swings round it sees what is in the way, and nothing is there without being fenced off.
      if (signs.length !== (state?.placed ? 2 : 0)) wrong++;
      if (signs.includes('go')) went.add(signs.indexOf('go'));
      if (signs.filter((sign) => sign === 'go').length > 1) wrong++;
    },
  });
  expect(wrong).toBe(0);
  expect(went.size).toBe(2);
  expect([...seen].sort()).toEqual(['cone', 'gravel', 'other', 'pit', 'soil']);
  expect(Math.min(through.east, through.west)).toBeGreaterThan(4);
  expect(sideways).toBeLessThan(1.5);
  // Everyone has gone home, and the street is whole again.
  expect(world.narrows.size).toBe(0);
  const after: VisibleAgent[] = [];
  repair.show(after, 18, undefined);
  expect(things(after)).toEqual([]);
});
