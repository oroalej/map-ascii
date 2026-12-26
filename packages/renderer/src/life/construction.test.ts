import { describe, expect, it } from 'vitest';
import { JIB } from '../characters';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { FALL } from '../sunlight';
import { BUILDING, buildingAt, Construction, Site } from './construction';
import { buildsOn, SITES, sitesOn } from './construction-sites';
import type { LifeEnv, LifeWorld, VisibleAgent } from './simulate';
import { LEAP, StreetWorks, type WorksEnv } from './street-works';
import { eventAlong, TILE, town, worldOf } from './testing/road-repair';

const config = { hours: { from: 7, to: 17 }, share: 1 };
/** Days on which the building of the tile is so old. */
const dayOf = (age: number) =>
  Array.from({ length: SITES.days }, (_, i) => 20_811 + i).find(
    (day) => buildsOn(TILE, day, 1)[0]!.age === age,
  )!;

function siteAt(age: number, hour = 10, rain = 0) {
  const life = town();
  const { world, sent } = worldOf(life);
  const works = new Construction(config, world);
  /** Where a truck of 8 m stands by its site, m along that and away from the street. */
  const body: { at?: [number, number] } = {};
  const env: WorksEnv = { today: dayOf(age), minutes: hour * 60, rain };
  const step = (seconds: number, now: Partial<WorksEnv> = {}) => {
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
  const { site } = sitesOn(life, env.today!, config, [])[0]!;
  /** Where someone is, m along what is fenced off and away from the street. */
  const spot = ({ lng, lat }: VisibleAgent) => {
    const { x, y } = lngLatToTile(TILE, lng, lat);
    const [dx, dy] = [(x - site.x) / life.perMeter, (y - site.y) / life.perMeter];
    return [dx * site.hx + dy * site.hy, dy * site.hx - dx * site.hy] as const;
  };
  world.service.bodyOf = () => {
    const [along, away] = body.at!,
      { hx, hy } = site;
    return {
      x: site.x / life.perMeter + along * hx - away * hy,
      y: site.y / life.perMeter + along * hy + away * hx,
      ...{ hx, hy, length: 8, width: 2.5 },
    };
  };
  return { works, life, site, step, show, spot, sent, body, today: env.today! };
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
    const [morning, evening] = [0.1, 0.9].map((of) => buildingAt((21 + of) / SITES.days, 3));
    expect(evening!.amount).toBeGreaterThan(morning!.amount);
  });

  it('has only floors where its roof is flat, and is done with the last of them', () => {
    const all = Array.from({ length: 2000 }, (_, i) => buildingAt(i / 1999, 12, true));
    const stages = new Set(all.map(({ stage }) => stage));
    expect(stages).toEqual(new Set(['clear', 'pit', 'columns', 'deck', 'steel', 'slab', 'done']));
    expect(all.at(-1)).toMatchObject({ stage: 'done', high: 12 * BUILDING.high.storey });
    const high = all.map((one) => one.high);
    expect(high).toEqual([...high].sort((a, b) => a - b));
  });
});

describe('a tower on ground of its own', () => {
  const long = 34,
    deep = 17,
    lot = [40, 25.5] as const;
  const at = (share: number, open = true) => {
    const progress = buildingAt(share, 12, true);
    const life = { tile: TILE, perMeter: town().perMeter };
    const x = 4000,
      y = 4000;
    const site = new Site(life, { ...{ id: 'tower', seed: 7, x, y, hx: 1, hy: 0 }, ...{ long, deep, storeys: 12, flat: true, lot } }, 0); // prettier-ignore
    const see = () => [...site.agents(progress, 19, true)];
    const spot = ({ lng, lat }: VisibleAgent) => {
      const p = lngLatToTile(TILE, lng, lat);
      return [(p.x - x) / life.perMeter, (p.y - y) / life.perMeter] as const;
    };
    return { see, spot, step: (seconds: number) => { for (let t = 0; t < seconds; t += 0.1) site.step(0.1, progress, open, false); } }; // prettier-ignore
  };
  it('has all that belongs to it inside its fence, and its yard beside and before it', () => {
    const { see, spot, step } = at(0.5);
    for (let i = 0; i < 40; i++) {
      step(3);
      for (const agent of see()) {
        const [along, away] = spot(agent),
          name = agent.fieldLabel ?? agent.works?.kind;
        if (agent.works?.kind === 'crane') continue;
        expect(Math.abs(along), name).toBeLessThan(lot[0] / 2 + 0.1);
        expect(Math.abs(away), name).toBeLessThan(lot[1] / 2 + 0.1);
      }
    }
    const all = see(),
      building = thing(all, 'building')!;
    expect(building.works).toMatchObject({ length: long, width: deep, flat: true });
    const front = spot(building)[1] - deep / 2;
    for (const kind of ['sand', 'gravel'])
      if (thing(all, kind)) expect(spot(thing(all, kind)!)[1], kind).toBeLessThan(front);
  });
  it('has its crane go up with it', () => {
    const top = (share: number) => {
      const { see, step } = at(share);
      step(1);
      const { high = 0 } = thing(see(), 'building')!.works!;
      return [high, thing(see(), 'crane')?.works?.top ?? JIB.up] as const;
    };
    for (const share of [0.2, 0.5, 0.8]) {
      const [high, crane] = top(share);
      expect(crane).toBeGreaterThan(high + 8);
    }
    expect(top(0.8)[1]).toBeGreaterThan(top(0.2)[1]);
  });
});

describe('a construction site', () => {
  it('is the same for everyone, and only in today’s city', () => {
    const [mine, yours] = [siteAt(62), siteAt(62)].map(({ show }) => show());
    expect(mine).toEqual(yours);
    expect(thing(mine!, 'building')!.works).toMatchObject(buildingAt((62 + 0.3) / SITES.days, siteAt(62).site.storeys)); // prettier-ignore
    const { step, show, works, life, site } = siteAt(62);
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

  it('keeps its crane as high as it was, however far the building is', () => {
    for (let age = 25; age < SITES.days; age += 9)
      expect(thing(siteAt(age).show(), 'crane')?.works?.top, `day ${age}`).toBeUndefined();
  });

  it('is there while the shadow of its jib may reach into the view', () => {
    const { works, site } = siteAt(62);
    const { perMeter } = town();
    const seen = (east: number) => {
      const [lng, lat] = tileToLngLat(TILE, { x: site.x + east * perMeter, y: site.y });
      const agents: VisibleAgent[] = [];
      works.show(agents, 19, [lng, lat, lng + 0.001, lat + 0.001]);
      return agents.length > 0;
    };
    expect([0, 45, 60].map(seen)).toEqual([true, true, false]);
    expect(BUILDING.margin).toBeGreaterThanOrEqual(JIB.out + JIB.up * FALL.ratio);
  });

  it('has everyone and everything inside its fence, but for the jib', () => {
    for (const age of [0, 21, 41, 77, 139]) {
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

  it('has nobody there while water stands on its ground, a curb higher than the street', () => {
    const { life, step, show } = siteAt(62);
    const wading = { depth: () => 0.4 };
    Object.assign(life, { wading });
    step(60);
    expect(crewOf(show())).toEqual([]);
    wading.depth = () => 0.12;
    step(60);
    expect(crewOf(show())).not.toEqual([]);
  });

  it('has nobody there at night, in heavy rain, or once it is done', () => {
    const { step, show } = siteAt(62);
    expect(crewOf(show())).not.toEqual([]);
    step(60, { rain: 0.8 });
    expect(crewOf(show())).toEqual([]);
    step(60, { rain: 0 });
    expect(crewOf(show())).not.toEqual([]);
    step(60, { minutes: 18 * 60 });
    expect(crewOf(show())).toEqual([]);
    // Whoever comes by at night never saw them leave.
    expect(crewOf(siteAt(62, 22).show())).toEqual([]);
    expect(siteAt(SITES.days - 1).show().map(({ works }) => works?.kind)).toEqual(['lot', 'building']); // prettier-ignore
  });

  it('swings its crane slowly, once there is one, and rests it at night', () => {
    expect(thing(siteAt(21).show(), 'crane')).toBeUndefined();
    const { step, show } = siteAt(62);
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

  it('brings each load of the crane to the building before it fetches the next', () => {
    const { step, show, spot } = siteAt(62);
    const crane = () => {
      const agent = thing(show(), 'crane')!;
      const { lng, lat, ahead, works } = agent;
      const [x, y] = spot(agent),
        [toX, toY] = spot({ ...agent, lng: ahead![0], lat: ahead![1] });
      const out = works!.amount! * JIB.out;
      return { ...works!, still: `${lng}/${lat}/${ahead!.join('/')}`, hook: [x + (toX - x) * out, y + (toY - y) * out] as const }; // prettier-ignore
    };
    const { length, width } = thing(show(), 'building')!.works!,
      [, middle] = spot(thing(show(), 'building')!);
    const loads: string[] = [];
    let raised = 0;
    let last = crane();
    for (let i = 0; i < 4000; i++) {
      step(0.1);
      const now = crane();
      if (now.load !== last.load) {
        // On the ground, or on the floor: the hook is let down there.
        expect(now.high).toBeLessThan(0.3 * JIB.up);
        const [x, y] = now.hook;
        const over = Math.abs(x) < length / 2 && Math.abs(y - middle) < width / 2;
        expect(over, now.load).toBe(!now.load);
        loads.push(now.load ?? '');
      }
      // It is never let down for nothing, not even the first time.
      const low = 0.3 * JIB.up;
      if (last.high! < low && now.high! >= low) expect(loads.length).toBe(++raised);
      // Up in the air while it swings.
      if (now.still !== last.still && Math.abs(now.amount! - last.amount!) > 0.003)
        expect(now.high).toBeGreaterThan(0.95 * JIB.up);
      last = now;
    }
    expect(loads.length).toBeGreaterThan(6);
    expect(new Set(loads.filter((_, i) => i & 1)).size * new Set(loads.filter((_, i) => !(i & 1))).size).toBe(Math.max(1, new Set(loads.filter(Boolean)).size)); // prettier-ignore
    expect(new Set(loads.filter(Boolean)).size).toBeGreaterThan(1);
  });

  it('has a truck come to its gate now and then, while someone watches', () => {
    const { step, show, sent, works } = siteAt(62);
    const { again } = BUILDING.truck;
    step(again[1]);
    expect(sent).toEqual([]);
    show();
    step(1);
    const [{ order, run }] = sent as [(typeof sent)[number]];
    expect(order.craft).toBe('truck');
    expect(run.loading).toBe(true);
    const stop = order.next({ ...run } as Parameters<typeof order.next>[0]);
    if (typeof stop === 'string') throw new Error(stop);
    const { spot } = siteAt(62);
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
    const agents = siteAt(62).show();
    for (const { fieldLabel, builds } of agents) {
      expect(fieldLabel).toMatch(/^[A-Z].+ \(simulated\)$/);
      expect(builds).toBe(true);
    }
    expect(thing(agents, 'building')!.fieldLabel).toBe('Building under construction (simulated)');
    expect(new Set(agents.map(({ fieldLabel }) => fieldLabel)).size).toBe(10);
  });

  it('shows less from further away', () => {
    const { show } = siteAt(62);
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
      const [now, { site }] = [steps(3), sitesOn(life, env.today, config, events)[0]!];
      expect(Math.hypot(now.x - site.x, now.y - site.y)).toBeLessThan(0.01);
      if (Math.hypot(now.x - before.x, now.y - before.y) > 1) moved++;
    }
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(6);
  });

  it('has everyone in the yard in a place of their own, and round the building on their way', () => {
    const { step, show, spot } = siteAt(62);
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
    // Until a wall of two floors shows on that side.
    const tall = siteAt(84);
    expect(thing(tall.show(), 'building')!.works!.high).toBeGreaterThan(4);
    for (let i = 0; i < 300; i++) {
      tall.step(1);
      for (const agent of crewOf(tall.show())) expect(tall.spot(agent)[0]).toBeGreaterThan(-11);
    }
  });

  it('has everyone turn, set off and stop as people do, and out of the way of all else', () => {
    for (const age of [10, 21, 41, 62, 139]) {
      const { step, show, spot } = siteAt(age);
      const things = show().filter(({ works }) => ['sand', 'gravel', 'blocks', 'bars', 'hut', 'mixer'].includes(works?.kind ?? '')); // prettier-ignore
      const at = (agent: VisibleAgent) => {
        const [x, y] = spot(agent),
          [toX, toY] = spot({ ...agent, lng: agent.ahead![0], lat: agent.ahead![1] });
        return { x, y, way: Math.atan2(toY - y, toX - x), pace: NaN };
      };
      const last = new Map<number, ReturnType<typeof at>>();
      const building = thing(show(), 'building')!,
        [, middle] = spot(building);
      const looksOn = (agent: VisibleAgent) =>
        agent.work === 'lean' && spot(agent)[1] > middle - building.works!.width / 2 && Math.abs(spot(agent)[0]) < building.works!.length / 2; // prettier-ignore
      let close = 0;
      for (let i = 0; i < 600; i++) {
        step(0.1);
        const crew = crewOf(show());
        // Of those on the building one at most looks on while the others work.
        expect(crew.filter(looksOn).length, `${age}`).toBeLessThan(2);
        for (const agent of crew) {
          const now = at(agent),
            before = last.get(agent.drawSeed!);
          if (before) {
            now.pace = Math.hypot(now.x - before.x, now.y - before.y) / 0.1;
            const turn = Math.abs(Math.atan2(Math.sin(now.way - before.way), Math.cos(now.way - before.way))); // prettier-ignore
            expect(turn, `${age}`).toBeLessThan(BUILDING.turns * 0.1 + 0.01);
            if (before.pace >= 0) expect(Math.abs(now.pace - before.pace)).toBeLessThan(BUILDING.gains * 0.1 + 0.15); // prettier-ignore
            expect(now.pace).toBeLessThan(BUILDING.walk[1] + 0.01);
            if (now.pace > 0.3) expect(agent.work).toBeUndefined();
          }
          last.set(agent.drawSeed!, now);
          for (const heap of things) {
            const [x, y] = spot(heap),
              { kind, length, width } = heap.works!;
            const inIt = Math.abs(now.x - x) < length / 2 - 0.1 && Math.abs(now.y - y) < width / 2 - 0.1; // prettier-ignore
            expect(inIt, `${kind} on day ${age}`).toBe(false);
          }
        }
        const places = crew.map((agent) => last.get(agent.drawSeed!)!);
        if (places.some((a, j) => places.some((b, k) => k > j && Math.hypot(a.x - b.x, a.y - b.y) < 0.6))) close++; // prettier-ignore
      }
      expect(close / 600, `${age}`).toBeLessThan(0.04);
    }
  });

  it('comes in the morning and goes in the evening by the hut, the front and the stairs', () => {
    const { step, show, spot } = siteAt(62, 6.9);
    const building = thing(show(), 'building')!;
    const { length, width } = building.works!,
      [, middle] = spot(building);
    const [hut, front] = [spot(thing(show(), 'hut')!), middle - width / 2];
    /** Where somebody comes out or goes in. */
    const doors = () => {
      const found: string[] = [];
      const there = () => new Map(crewOf(show()).map((agent) => [agent.drawSeed!, spot(agent)]));
      let last = there();
      for (let i = 0; i < 700; i++) {
        step(0.1);
        const now = there();
        for (const [one, other] of [
          [now, last],
          [last, now],
        ] as const)
          for (const [id, [x, y]] of one)
            if (!other.has(id))
              found.push(
                Math.hypot(x - hut[0], y - hut[1]) < 3.2
                  ? 'hut'
                  : Math.abs(y - front) < 0.8 && Math.abs(x) < length / 2
                    ? 'front'
                    : y > middle && Math.abs(x) < length / 2
                      ? 'stairs'
                      : `${x}/${y}`,
              );
        last = now;
      }
      return new Set(found);
    };
    expect(crewOf(show())).toEqual([]);
    step(0.1, { minutes: 7 * 60 + 1 });
    expect(doors()).toEqual(new Set(['hut', 'front', 'stairs']));
    const many = crewOf(show()).length;
    expect(many).toBeGreaterThanOrEqual(4);
    step(0.1, { minutes: 17 * 60 + 1 });
    // Nobody drops what they do at once.
    expect(crewOf(show()).length).toBe(many);
    expect(doors()).toEqual(new Set(['hut', 'front', 'stairs']));
    expect(crewOf(show())).toEqual([]);
  });

  it('has nobody come out from under the floors right on top of another', () => {
    for (const age of [41, 62, 84]) {
      const { step, show, spot } = siteAt(age, 6.9);
      step(0.1, { minutes: 7 * 60 + 1 });
      let last = new Set<number>();
      for (let i = 0; i < 700; i++) {
        step(0.1);
        const now = crewOf(show()).map((agent) => ({ id: agent.drawSeed!, at: spot(agent) }));
        for (const { id, at } of now)
          if (last.size && !last.has(id))
            for (const other of now)
              if (other.id !== id && last.has(other.id))
                expect(Math.hypot(other.at[0] - at[0], other.at[1] - at[1])).toBeGreaterThan(0.6);
        last = new Set(now.map(({ id }) => id));
      }
    }
  });

  it('goes home from where they are on their way when the day ends', () => {
    const { step, show, spot } = siteAt(62, 16.9);
    const [, front] = spot(thing(show(), 'building')!);
    const { width } = thing(show(), 'building')!.works!;
    const inYard = () => crewOf(show()).filter((agent) => spot(agent)[1] < front - width / 2 - 0.5);
    let tried = 0;
    for (let i = 0; i < 12; i++) {
      step(7, { minutes: 16 * 60 });
      let before = inYard();
      step(0.3);
      // On their way, and not with a sack that somebody waits for.
      const moves = inYard().filter((agent) => {
        const was = before.find(({ drawSeed }) => drawSeed === agent.drawSeed);
        return was && !agent.work && !agent.bag && Math.hypot(...([0, 1] as const).map((n) => spot(was)[n] - spot(agent)[n])) > 0.2; // prettier-ignore
      });
      step(0.1, { minutes: 17 * 60 + 1 });
      for (let j = 0; j < 60; j++) {
        step(0.5);
        before = crewOf(show());
        for (const { drawSeed } of moves)
          expect(before.find((agent) => agent.drawSeed === drawSeed)?.work).toBeUndefined();
      }
      tried += moves.length;
      step(60);
    }
    expect(tried).toBeGreaterThan(3);
  });

  it('has the steel for its roof brought up and nothing else, and those round it at work', () => {
    const { site } = siteAt(1);
    const roof = Array.from({ length: SITES.days }, (_, age) => age).filter((age) =>
      ['rafters', 'sheets'].includes(buildingAt((age + 0.4) / SITES.days, site.storeys).stage),
    );
    for (const age of [roof[1]!, roof.at(-2)!]) {
      const { step, show, spot } = siteAt(age);
      const loads = new Set<string>();
      const building = thing(show(), 'building')!,
        yard = spot(building)[1] - building.works!.width / 2 - 0.5;
      let [there, works] = [0, 0];
      for (let i = 0; i < 1500; i++) {
        step(0.2);
        const agents = show();
        loads.add(thing(agents, 'crane')!.works!.load ?? '');
        for (const agent of crewOf(agents).filter((agent) => spot(agent)[1] < yard)) {
          there++;
          if (agent.work && agent.work !== 'lean') works++;
        }
      }
      expect(loads).toEqual(new Set(['', 'bars']));
      expect(works / there).toBeGreaterThan(0.2);
    }
  });

  it('has the truck unloaded, sack by sack, and goes on without it', () => {
    const { step, show, spot, sent, body } = siteAt(62);
    show();
    step(BUILDING.truck.again[1]);
    const [{ run, order }] = sent as [(typeof sent)[number]];
    const stop = order.next({ ...run } as Parameters<typeof order.next>[0]);
    if (typeof stop === 'string') throw new Error(stop);
    const [along, away] = spot({ lng: stop.at[0], lat: stop.at[1] } as VisibleAgent);
    body.at = [along, away - 1.6];
    Object.assign(run, { life: siteAt(62).life, standing: 0 });
    /** How many carry a sack, and are out in the street, at most. */
    const most = (seconds: number) => {
      let [bags, out] = [0, 0];
      for (let i = 0; i < seconds * 5; i++) {
        step(0.2);
        const crew = crewOf(show());
        bags = Math.max(bags, crew.filter(({ bag }) => bag).length);
        out = Math.max(out, crew.filter((one) => spot(one)[1] < -SITES.lot[1] / 2).length);
        for (const one of crew) {
          const [x, y] = spot(one);
          // On the sidewalk, not in the lane, and through the gate.
          expect(y).toBeGreaterThan(-SITES.lot[1] / 2 - SITES.curb - 0.1);
          if (Math.abs(y + SITES.lot[1] / 2) < 0.4) expect(Math.abs(x - 9)).toBeLessThan(2.6);
        }
      }
      return [bags, out];
    };
    const [bags, out] = most(80);
    expect(bags).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(0);
    expect(out).toBeLessThanOrEqual(BUILDING.truck.hands);
    delete run.standing;
    run.over = 'done';
    most(30);
    expect(most(30)[1]).toBe(0);
  });

  it('tells which ways come near its fence', () => {
    const { works, life, site } = siteAt(62);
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

describe('on the way to another month', () => {
  const look = (agents: VisibleAgent[]) => agents.map(({ works, fieldLabel }) => `${works?.kind ?? 'worker'} ${fieldLabel}`); // prettier-ignore

  it('rises day by day under the same crane, and is as far as it was when the month is left', () => {
    const { step, show, today } = siteAt(62);
    const building = () => thing(show(), 'building')!.works!;
    const way = () => thing(show(), 'crane')!.ahead!;
    const jobs = () => crewOf(show()).filter(({ work }) => work).map(({ work, drawSeed }) => `${work} ${drawSeed}`); // prettier-ignore
    const [before, swung] = [building(), way()];
    let looks = jobs();
    let high = before.high!;
    for (let ahead = 1; ahead <= 60; ahead++) {
      step(0.01, { today: today + ahead, since: today, flying: true });
      expect(building().high).toBeGreaterThanOrEqual(high);
      ({ high } = building() as { high: number });
      expect(crewOf(show()).length).toBeGreaterThan(3);
      // They go on with what they do, and don't all start for somewhere else with each new floor.
      const now = jobs();
      expect(looks.filter((look) => !now.includes(look)).length).toBeLessThan(2);
      looks = now;
    }
    expect(building()).toMatchObject(buildingAt((122 + 0.3) / SITES.days, siteAt(62).site.storeys));
    expect(high).toBeGreaterThan(before.high! + BUILDING.high.storey);
    // Hardly any time has gone by for it.
    expect(Math.hypot(way()[0] - swung[0], way()[1] - swung[1])).toBeLessThan(1e-4);
    step(0.01, { today, since: today });
    expect(building()).toEqual(before);
  });

  it('is finished in the end, and then has neither a fence nor anyone about', () => {
    const { step, show, today, works, life, site } = siteAt(62);
    step(0.1, { today: today + 110, since: today });
    expect(look(show())).toEqual(['lot Construction site (simulated)', 'building New building (simulated)']); // prettier-ignore
    for (const ahead of [118, 330]) {
      step(0.1, { today: today + ahead, since: today });
      const at = show().filter(({ lng, lat }) => {
        const { x, y } = lngLatToTile(TILE, lng, lat);
        return Math.hypot(x - site.x, y - site.y) / life.perMeter < 10;
      });
      expect(look(at), `${ahead}`).toEqual(['building New building (simulated)']);
      expect(works.covers(life, { x: site.x / life.perMeter, y: site.y / life.perMeter })).toBe(true); // prettier-ignore
    }
    // Once that day has come it is gone, and the next one is begun.
    step(0.1, { today: today + 118, since: today + 118 });
    expect(thing(show(), 'building')!.works!.stage).toBe('clear');
    step(0.1, { today, since: undefined });
    expect(thing(show(), 'building')!.works!.stage).not.toBe('done');
  });

  it('goes along in every tile whose land is known, all of them in one step', () => {
    const lives = Array.from({ length: 6 }, (_, i) => town({ tile: { ...TILE, x: TILE.x + i } }));
    const { world } = worldOf(...lives);
    const works = new Construction(config, world);
    const today = 20_811;
    const ages = () => {
      const agents: VisibleAgent[] = [];
      works.show(agents, 17, undefined);
      return agents.filter(({ works }) => works?.kind === 'building').map(({ works }) => works!);
    };
    const step = (ahead: number) =>
      works.step(0.1, { today: today + ahead, since: today, minutes: 600, rain: 0, flying: ahead > 0 }); // prettier-ignore
    for (let i = 0; i < 400; i++) step(0);
    expect(ages()).toHaveLength(lives.length);
    for (const ahead of [1, 17, 80, 200, 330, 40, 0]) {
      step(ahead);
      const wanted = lives.flatMap((life) => sitesOn(life, today + ahead, config, world.eventRoutes, today)); // prettier-ignore
      const looks = wanted.map(({ site, age }) => buildingAt((age + 0.3) / SITES.days, site.storeys)); // prettier-ignore
      expect(ages()).toMatchObject(looks);
    }
  });

  it('has its heaps stay as they are while the days fly by', () => {
    const { step, show, today } = siteAt(62);
    const sand = () => thing(show(), 'sand')!.works!.amount;
    const before = sand();
    for (let ahead = 1; ahead < 9; ahead++) {
      step(0.01, { today: today + ahead, since: today, flying: true });
      expect(sand()).toBe(before);
    }
    const amounts = Array.from({ length: 4 }, (_, i) => {
      step(0.01, { today: today + 9 + i, since: today, flying: false });
      return sand();
    });
    expect(new Set(amounts).size).toBe(4);
  });

  it('sends no truck on the way, and calls one off where nothing is wanted any more', () => {
    const { step, show, sent, today } = siteAt(62);
    const { again } = BUILDING.truck;
    show();
    step(again[1], { today: today + 1, since: today, flying: true });
    expect(sent).toEqual([]);
    step(again[1], { today, flying: false });
    const [{ run }] = sent as [(typeof sent)[number]];
    step(0.1, { today: today + 5, flying: true });
    expect(run.over).toBeUndefined();
    step(0.1, { today: today + 118 });
    expect(run.over).toBe('done');
  });

  it('is there at once for whoever opens the map so, or comes back from an earlier year', () => {
    const life = town();
    const street = new StreetWorks({ construction: config }, worldOf(life).world as unknown as LifeWorld); // prettier-ignore
    const env: LifeEnv = { today: dayOf(62), ahead: 90, minutes: 600, rain: 0 };
    const [west, north] = tileToLngLat(TILE, { x: 9, y: 9 }),
      [east, south] = tileToLngLat(TILE, { x: 900, y: 900 });
    const step = (seconds: number, now: Partial<LifeEnv> = {}) => {
      Object.assign(env, now);
      for (let t = 0; t < seconds; t += 0.1)
        street.step(0.1, env, 19, { bounds: [west, south, east, north], spawnMarginM: 0 }); // prettier-ignore
      const agents: VisibleAgent[] = [];
      street.show(agents, 19, undefined);
      return thing(agents, 'building')?.works;
    };
    const { storeys } = siteAt(62).site;
    const as = (age: number) => buildingAt((age + 0.3) / SITES.days, storeys);
    expect(step(0.1)).toMatchObject(as(152));
    expect(street.leaps).toBe(false);
    expect(step(1, { today: undefined, ahead: 0 })).toBeUndefined();
    expect(step(0.1, { today: dayOf(62), ahead: 90 })).toMatchObject(as(152));
    expect(street.leaps).toBe(false);
    expect(step(0.1, { ahead: 80 })).toMatchObject(as(142));
    expect(street.leaps).toBe(true);
    step(LEAP.clears + 0.2);
    expect(street.leaps).toBe(false);
  });
});
