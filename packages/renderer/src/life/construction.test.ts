import { describe, expect, it } from 'vitest';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { BUILDING, buildingAt, Construction } from './construction';
import { buildsOn, siteOn, SITES } from './construction-sites';
import type { VisibleAgent } from './simulate';
import { eventAlong, TILE, town, worldOf } from './testing/road-repair';

const config = { hours: { from: 7, to: 17 }, share: 1 };
/** Days on which the building of the tile is so old. */
const dayOf = (age: number) =>
  Array.from({ length: SITES.days }, (_, i) => 20_811 + i).find(
    (day) => buildsOn(TILE, day, 1)!.age === age,
  )!;

function siteAt(age: number, hour = 10, rain = 0) {
  const life = town();
  const { world, sent } = worldOf(life);
  const works = new Construction(config, world);
  const env = { today: dayOf(age) as number | undefined, minutes: hour * 60, rain };
  const step = (seconds: number, now: Partial<typeof env> = {}) => {
    Object.assign(env, now);
    for (let t = 0; t < seconds; t += 0.1) works.step(0.1, env);
  };
  const show = (zoom = 19) => {
    const agents: VisibleAgent[] = [];
    works.show(agents, zoom, undefined);
    return agents;
  };
  // By then it has looked round the tile.
  step(12);
  const { site } = siteOn(life, env.today!, config, [])!;
  /** Where someone is, m along what is fenced off and away from the street. */
  const spot = ({ lng, lat }: VisibleAgent) => {
    const { x, y } = lngLatToTile(TILE, lng, lat);
    const [dx, dy] = [(x - site.x) / life.perMeter, (y - site.y) / life.perMeter];
    return [dx * site.hx + dy * site.hy, dy * site.hx - dx * site.hy] as const;
  };
  return { works, life, site, step, show, spot, sent };
}
const crewOf = (agents: VisibleAgent[]) => agents.filter(({ people }) => people);
const thing = (agents: VisibleAgent[], kind: string) =>
  agents.find(({ works }) => works?.kind === kind);

describe('how far a building is', () => {
  const days = (storeys: number) =>
    Array.from({ length: SITES.days }, (_, day) => buildingAt((day + 0.5) / SITES.days, storeys));

  it('goes from the stakes over floor after floor to the roof, and then stands there', () => {
    for (const storeys of SITES.storeys) {
      const stages = Array.from({ length: 2000 }, (_, i) => buildingAt(i / 2000, storeys))
        .map(({ stage }) => stage)
        .filter((stage, i, all) => stage !== all[i - 1]);
      const floors = Array.from({ length: storeys }, () => ['columns', 'deck', 'steel', 'slab']);
      expect(stages).toEqual(['clear', 'pit', ...floors.flat(), 'rafters', 'sheets', 'done']);
      expect(days(storeys).filter(({ stage }) => stage === 'done').length).toBeGreaterThan(3);
    }
  });

  it('gets a floor higher with each floor, and never lower', () => {
    const all = days(3).map(({ high }) => high);
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(new Set(all.map((high) => Math.floor(high / BUILDING.high.storey)))).toEqual(new Set([0, 1, 2, 3])); // prettier-ignore
  });

  it('looks different every day until it is done, and more is done in the evening', () => {
    for (const storeys of SITES.storeys) {
      const looks = days(storeys).filter(({ stage }) => stage !== 'done');
      expect(new Set(looks.map((look) => JSON.stringify(look))).size).toBe(looks.length);
    }
    const [morning, evening] = [0.1, 0.9].map((of) => buildingAt((4 + of) / SITES.days, 3));
    expect(evening!.amount).toBeGreaterThan(morning!.amount);
  });
});

describe('a construction site', () => {
  it('is the same for everyone, and only in today’s city', () => {
    const [mine, yours] = [siteAt(12), siteAt(12)].map(({ show }) => show());
    expect(mine).toEqual(yours);
    expect(thing(mine!, 'building')!.works).toMatchObject(buildingAt((12 + 0.3) / 35, siteAt(12).site.storeys)); // prettier-ignore
    const { step, show, works, life, site } = siteAt(12);
    const middle = { x: site.x / life.perMeter, y: site.y / life.perMeter };
    expect(works.covers(life, middle)).toBe(true);
    expect(works.covers(life, { x: middle.x, y: middle.y + 30 })).toBe(false);
    step(1, { today: undefined });
    expect(show()).toEqual([]);
    expect(works.covers(life, middle)).toBe(false);
  });

  it('is there at once where the visitor looks, and a bit later elsewhere', () => {
    const env = { today: dayOf(12), minutes: 600, rain: 0 };
    for (const [tile, at] of [
      [{ ...TILE }, 1],
      [{ ...TILE, x: TILE.x + 1 }, 0],
    ] as const) {
      // prettier-ignore
      const works = new Construction(config, worldOf(town()).world);
      const [west, north] = tileToLngLat(tile, { x: 9, y: 9 }),
        [east, south] = tileToLngLat(tile, { x: 900, y: 900 });
      works.step(0.1, env, { bounds: [west, south, east, north], spawnMarginM: 0 });
      const agents: VisibleAgent[] = [];
      works.show(agents, 19, undefined);
      expect(Math.sign(agents.length)).toBe(at);
    }
  });

  it('has everyone and everything inside its fence, but for the jib', () => {
    for (const age of [0, 4, 8, 15, 27]) {
      const { step, show, spot } = siteAt(age);
      for (let i = 0; i < 20; i++) {
        step(3);
        const agents = show();
        expect(crewOf(agents).length).toBeGreaterThanOrEqual(4);
        expect(crewOf(agents).length).toBeLessThanOrEqual(7);
        for (const agent of agents) {
          const [along, away] = spot(agent);
          const { length, width } = agent.works?.kind === 'crane' ? { length: 0, width: 0 } : (agent.works ?? { length: 0.5, width: 0.5 }); // prettier-ignore
          const what = `${agent.works?.kind ?? 'worker'} on day ${age}`;
          expect(Math.abs(along) + length / 2, what).toBeLessThan(SITES.lot[0] / 2 + 0.01);
          expect(Math.abs(away) + width / 2, what).toBeLessThan(SITES.lot[1] / 2 + 0.01);
        }
        const seeds = agents.map(({ drawSeed }) => drawSeed);
        expect(new Set(seeds).size).toBe(agents.length);
      }
    }
  });

  it('has nobody there at night, in heavy rain, or once it is done', () => {
    const { step, show } = siteAt(12);
    expect(crewOf(show())).not.toEqual([]);
    step(40, { rain: 0.8 });
    expect(crewOf(show())).toEqual([]);
    step(40, { rain: 0 });
    expect(crewOf(show())).not.toEqual([]);
    step(40, { minutes: 18 * 60 });
    expect(crewOf(show())).toEqual([]);
    // Whoever comes by at night never saw them leave.
    expect(crewOf(siteAt(12, 22).show())).toEqual([]);
    expect(siteAt(SITES.days - 1).show().map(({ works }) => works?.kind)).toEqual(['lot', 'building']); // prettier-ignore
  });

  it('swings its crane slowly, once there is one, and rests it at night', () => {
    expect(thing(siteAt(4).show(), 'crane')).toBeUndefined();
    const { step, show } = siteAt(12);
    const way = () => {
      const { lng, lat, ahead } = thing(show(), 'crane')!;
      return Math.atan2(ahead![1] - lat, ahead![0] - lng);
    };
    const turned = (from: number, to: number) => Math.abs(Math.atan2(Math.sin(to - from), Math.cos(to - from))); // prettier-ignore
    let [before, most] = [way(), 0];
    const seen = new Set<number>();
    for (let i = 0; i < 300; i++) {
      step(0.1);
      const now = way();
      most = Math.max(most, turned(before, now));
      seen.add(Math.round(now * 10));
      before = now;
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(most).toBeLessThan(BUILDING.crane.swings * 0.1 + 0.001);
    step(60, { minutes: 20 * 60 });
    before = way();
    step(5);
    expect(turned(before, way())).toBeLessThan(0.01);
  });

  it('has a truck come to its gate now and then, while someone watches', () => {
    const { step, show, sent, works } = siteAt(12);
    const { again } = BUILDING.truck;
    step(again[1]);
    expect(sent).toEqual([]);
    show();
    step(1);
    const [{ order, run }] = sent as [(typeof sent)[number]];
    expect(order.craft).toBe('truck');
    const stop = order.next({ ...run } as Parameters<typeof order.next>[0]);
    if (typeof stop === 'string') throw new Error(stop);
    const { spot } = siteAt(12);
    const [along, away] = spot({ lng: stop.at[0], lat: stop.at[1] } as VisibleAgent);
    expect(Math.abs(along)).toBeLessThan(SITES.lot[0] / 2);
    expect(-away - SITES.lot[1] / 2).toBeCloseTo(SITES.curb, 1);
    expect(order.next({ ...run, made: 1 } as Parameters<typeof order.next>[0])).toBe('done');
    // One at a time, and the next one later.
    step(again[1]);
    expect(sent).toHaveLength(1);
    run.over = 'done';
    step(again[0] - 5);
    expect(sent).toHaveLength(1);
    step(again[1]);
    expect(sent).toHaveLength(2);
    works.clear();
    expect(sent).toHaveLength(1);
  });

  it('has a name for each of them, and belongs together', () => {
    const agents = siteAt(12).show();
    for (const { fieldLabel, builds } of agents) {
      expect(fieldLabel).toMatch(/^[A-Z].+ \(simulated\)$/);
      expect(builds).toBe(true);
    }
    expect(thing(agents, 'building')!.fieldLabel).toBe('Building under construction (simulated)');
    expect(new Set(agents.map(({ fieldLabel }) => fieldLabel)).size).toBe(10);
  });

  it('shows less from further away', () => {
    const { show } = siteAt(12);
    const kinds = (zoom: number) => show(zoom).map(({ works }) => works?.kind);
    expect(kinds(16)).toEqual([]);
    expect(kinds(17)).toEqual(['lot', 'building', 'crane']);
  });

  it('stands where whoever comes later sees it, once the events have loaded', () => {
    const events = [eventAlong(1000)];
    let moved = 0;
    for (let i = 0; i < 6; i++) {
      const life = town({ streets: [1000, 3000] });
      const { world } = worldOf(life);
      const works = new Construction(config, world);
      const env = { today: 20_811 + i * SITES.days, minutes: 600, rain: 0 };
      const steps = (many: number) => {
        for (let k = 0; k < many; k++) works.step(0.1, env);
        const agents: VisibleAgent[] = [];
        works.show(agents, 17, undefined);
        const { lng, lat } = thing(agents, 'lot')!;
        return lngLatToTile(TILE, lng, lat);
      };
      const before = steps(120);
      Object.assign(world, { eventRoutes: events });
      const [now, { site }] = [steps(3), siteOn(life, env.today, config, events)!];
      expect(Math.hypot(now.x - site.x, now.y - site.y)).toBeLessThan(0.01);
      if (Math.hypot(now.x - before.x, now.y - before.y) > 1) moved++;
    }
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(6);
  });

  it('has everyone in the yard in a place of their own, and round the building on their way', () => {
    const { step, show, spot } = siteAt(12);
    const { length, width } = thing(show(), 'building')!.works!,
      [, middle] = spot(thing(show(), 'building')!);
    const indoors = ([along, away]: readonly [number, number]) =>
      Math.abs(along) < length / 2 && Math.abs(away - middle) < width / 2;
    const places = () => crewOf(show()).map(spot);
    const yard = places().map((at) => !indoors(at));
    expect(yard.filter(Boolean).length).toBeGreaterThan(1);
    const inYard = () => places().filter((_, i) => yard[i]);
    const been = inYard().map(() => new Set<string>());
    let last = inYard();
    for (let i = 0; i < 900; i++) {
      step(0.5);
      const now = inYard();
      expect(now.some(indoors), `${i}`).toBe(false);
      const stands = now.filter(([x, y], k) => x === last[k]![0] && y === last[k]![1]);
      expect(new Set(stands.map(([x, y]) => `${x.toFixed(1)}/${y.toFixed(1)}`)).size).toBe(stands.length); // prettier-ignore
      now.forEach(([x], k) => been[k]!.add(x.toFixed()));
      last = now;
    }
    // All the same they come by every place, those beside the building among them.
    for (const all of been) expect(all.has('-12')).toBe(true);
  });

  it('tells which ways come near its fence', () => {
    const { works, life, site } = siteAt(12);
    const at = (along: number, away: number) => ({
      x: site.x + (along * site.hx - away * site.hy) * life.perMeter,
      y: site.y + (along * site.hy + away * site.hx) * life.perMeter,
    });
    const [long, deep] = SITES.lot;
    const crossed = (away: number, room: number) => works.crossed(life, at(-40, away), at(40, away), room); // prettier-ignore
    expect(crossed(0, 1)).toBe(true);
    expect([2, 4].map((room) => crossed(deep / 2 + 3, room))).toEqual([false, true]);
    expect(works.crossed(life, at(long / 2 + 3, -40), at(long / 2 + 3, 40), 2)).toBe(false);
    expect(works.crossed(town(), at(0, 0), at(0, 0), 1)).toBe(false);
  });
});
