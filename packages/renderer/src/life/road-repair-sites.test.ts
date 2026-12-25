import type { ProcessionRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { tileToLngLat } from '../raster/tile-space';
import { complete } from './cooperate';
import { LifeLine } from './geometry';
import { NARROWS } from './narrows';
import {
  digsOn,
  lookAround,
  narrowOf,
  REPAIR_SITES,
  repaired,
  repairSite,
  type KeptClear,
} from './road-repair-sites';
import type { TileLife } from './simulate';
import { JUNCTION_X, TILE, town } from './testing/road-repair';

/** The least from their middle to a junction and the like, m, and to the edge of the tile. */
const REACH = REPAIR_SITES.around + NARROWS.site.room,
  EDGE = REPAIR_SITES.around + NARROWS.site.tile;

const DAY = 20_811;
const days = Array.from({ length: 40 }, (_, i) => DAY + i);
const FREE: KeptClear = { routes: [] };
/** Always, if there is room anywhere. */
const ALWAYS = 1;
const placeOn = (life: TileLife, day = DAY, kept = FREE) => repairSite(life, day, ALWAYS, kept);
/** Every place a tile's crews come to: by the time they have been all round. */
const places = (life: TileLife, kept = FREE) => {
  const all = Math.max(0, ...complete(lookAround(life)).map((list) => list.length));
  return Array.from({ length: 4 * all }, (_, i) => placeOn(life, DAY + i, kept) ?? []).flat();
};
/** A town with only the eastern part of its streets, from so far on, tile units. */
const eastern = (streets: number[], from: number) =>
  town({ streets, more: (b) => b.hospital('h', { x: from - 21_900, y: 2000 }, 21_900) });
const LIFE = town();
const { perMeter } = LIFE;

describe('where a street is dug up', () => {
  it('stays in one place all day, whichever tile of the timeline it is and whatever else is loaded', () => {
    const again = town({ tile: { ...TILE, era: 2015 } });
    for (const day of days) {
      const site = placeOn(LIFE, day);
      expect(site).toBeDefined();
      expect(placeOn(again, day)).toEqual(site);
    }
  });

  it('is in another street the next day', () => {
    for (const day of days) {
      const [today, tomorrow] = [placeOn(LIFE, day)!, placeOn(LIFE, day + 1)!];
      const apart = Math.hypot(today.x - tomorrow.x, today.y - tomorrow.y) / perMeter;
      expect(apart).toBeGreaterThan(20);
    }
    // With nowhere else to go, they rest a day.
    const one = eastern([2000], 2000);
    const digs = days.map((day) => !!placeOn(one, day));
    expect(digs.filter(Boolean)).toHaveLength(20);
    expect(digs.some((here, i) => here && digs[i + 1])).toBe(false);
  });

  it('is never in one street two days in a row, whichever of them events go through', () => {
    for (const streets of [
      [500, 1500, 3000],
      [500, 1300, 2100, 3000],
      [500, 1100, 1800, 2500, 3300],
    ]) {
      const life = eastern(streets, 1900);
      for (let closed = 0; closed < 2 ** streets.length - 1; closed++) {
        const open = streets.filter((_, i) => !(closed & (1 << i)));
        const routes = streets
          .filter((y) => !open.includes(y))
          .map((y) => ({
            id: `procession/${y}`,
            kind: 'procession',
            route: [0, 4096].map((x) => tileToLngLat(TILE, { x, y })),
            segments: [{ width_m: 6, sidewalk_m: 0 }],
          })) as unknown as ProcessionRoute[];
        const digs = Array.from({ length: 400 }, (_, i) => placeOn(life, DAY + i, { routes })?.y);
        expect(digs.some((y, i) => y !== undefined && y === digs[i + 1])).toBe(false);
        // Sooner or later each is dug up that can be.
        expect(new Set(digs.filter((y) => y !== undefined))).toEqual(new Set(open));
      }
    }
  });

  it('leaves junctions and the edge of the tile alone, and digs up either lane', () => {
    const all = places(LIFE);
    for (const { x, y, hx, hy } of all) {
      expect(Math.abs(x - JUNCTION_X) / perMeter).toBeGreaterThan(REACH);
      expect(Math.min(x, y, 4096 - x, 4096 - y) / perMeter).toBeGreaterThan(EDGE);
      expect(Math.abs(hx)).toBeCloseTo(1);
      expect(hy).toBeCloseTo(0);
    }
    expect(new Set(all.map(({ hx }) => Math.sign(hx))).size).toBe(2);
    expect(new Set(all.map(({ y }) => y)).size).toBe(4);
  });

  it('keeps clear of whatever else is in the street', () => {
    const at = { x: 3000, y: 2000 };
    const box = (dx: number, dy: number) =>
      [[-dx, -dy], [dx, -dy], [dx, dy], [-dx, dy], [-dx, -dy]].map(([x, y]) => ({ x: at.x + x!, y: at.y + y! })); // prettier-ignore
    const near = (more: Parameters<typeof town>[0]) =>
      Math.min(
        ...places(town({ streets: [2000], ...more })).map((p) => Math.abs(p.x - at.x) / perMeter),
      );
    expect(near({})).toBeLessThan(15);
    const north = [{ x: at.x, y: 1900 }, { x: at.x, y: 2100 }]; // prettier-ignore
    const { clear } = REPAIR_SITES;
    const cases = {
      crossing: [(b) => b.area('crossing', [box(10, 25)]), REACH],
      rails: [(b) => b.line(north, LifeLine.rail), REACH],
      lights: [(b) => b.signal(at, 5, 0, Math.PI / 2, true), REACH],
      river: [(b) => b.line(north, LifeLine.river), clear.bridge],
      wall: [(b) => b.area('blocked', [box(20, 40)]), REPAIR_SITES.walls.swing.to],
      hospital: [(b) => b.hospital('h', at, 20), clear.station],
      stop: [(b) => b.site({ x: at.x, y: at.y + 25 }, 0, 1), clear.stop - 1],
    } satisfies Record<
      string,
      [NonNullable<NonNullable<Parameters<typeof town>[0]>['more']>, number]
    >;
    for (const [what, [more, meters]] of Object.entries(cases))
      expect(near({ more }), what).toBeGreaterThan(meters);
  });

  it('leaves a bus room to swing its tail where it gets back into its lane', () => {
    // A house right at the south curb, 6 m wide.
    const at = 3000,
      [near, far] = [2000 + 3 * perMeter, 2000 + 12 * perMeter];
    const corners = [[-3, near], [3, near], [3, far], [-3, far], [-3, near]] as const; // prettier-ignore
    const life = town({
      streets: [2000],
      more: (b) => b.area('blocked', [corners.map(([x, y]) => ({ x: at + x * perMeter, y }))]),
    });
    const { from, to } = REPAIR_SITES.walls.swing;
    const around = { south: [] as number[], north: [] as number[] };
    // South is on the right of whoever goes east.
    for (const { x, hx } of places(life))
      around[hx > 0 ? 'south' : 'north'].push(Math.abs(x - at) / perMeter);
    const swings = (apart: number) => apart + 3 > from && apart - 3 < to;
    expect(around.south.length).toBeGreaterThan(5);
    expect(around.south.some(swings)).toBe(false);
    expect(around.north.some(swings)).toBe(true);
  });

  it('keeps off the streets of events, and out of the way of emergency crews', () => {
    const life = town({ streets: [1000, 3000] });
    const point = (x: number, y: number) => tileToLngLat(TILE, { x, y });
    const route = {
      id: 'procession/x',
      kind: 'procession',
      route: [point(0, 1000), point(4096, 1000)],
      segments: [{ width_m: 6, sidewalk_m: 0 }],
    } as unknown as ProcessionRoute;
    expect(new Set(places(life).map(({ y }) => y))).toEqual(new Set([1000, 3000]));
    const kept = places(life, { routes: [route] });
    expect(new Set(kept.map(({ y }) => y))).toEqual(new Set([3000]));
    // It may come later than the tiles do: whoever isn't in the way stays where they are.
    for (let day = DAY; day < DAY + 200; day++) {
      const free = placeOn(life, day)!;
      if (free.y === 3000) expect(placeOn(life, day, { routes: [route] })).toEqual(free);
    }
    // And whoever is goes on section by section too: nobody digs up twice what lies side by side.
    const round = kept.slice(0, 20).map(({ x, hx }) => `${x}/${hx}`);
    expect(new Set(round).size).toBe(round.length);
    const station = { id: 's', kind: 'fire', at: point(1000, 3000) } as const;
    const targets = new Map([['s', station]]) as unknown as KeptClear['targets'];
    for (const { x, y } of places(life, { routes: [], targets }))
      expect(Math.hypot(x - 1000, y - 3000) / perMeter).toBeGreaterThan(REPAIR_SITES.clear.station);
  });

  it('takes only public two-way streets of one lane each way, wide enough to pass', () => {
    for (const other of [
      { width: 5 },
      { width: 10, kind: LifeLine.roadMid },
      { width: 14, kind: LifeLine.roadMajor },
      { oneway: 1 },
      { service: true },
      { tile: { z: 15, x: TILE.x >> 1, y: TILE.y >> 1 } },
    ] as const)
      expect(places(town(other)), JSON.stringify(other)).toEqual([]);
    const wider = town({ width: 8, kind: LifeLine.roadMid });
    expect(days.filter((day) => placeOn(wider, day))).toHaveLength(days.length);
  });

  it('fences off one lane, from beside the center line to past the curb', () => {
    const site = placeOn(LIFE)!;
    const { across, length, at } = narrowOf(LIFE, site);
    expect(across[0]).toBeGreaterThan(0);
    expect(across[1]).toBeGreaterThan(site.width / 2);
    expect(length).toBeGreaterThan(site.dig);
    expect(at).toEqual(tileToLngLat(TILE, site));
  });
});

describe('how a crew works its way along a street', () => {
  const { round, section } = REPAIR_SITES;
  const sections = (life: TileLife) => complete(lookAround(life));

  it('goes along one lane from end to end, then back along the other', () => {
    const [list] = sections(eastern([2000], 1900));
    const back = list!.findIndex(({ hx }) => hx < 0);
    expect(back).toBeGreaterThan(5);
    expect(list!.length - back).toBeGreaterThan(5);
    list!.forEach(({ x, hx }, i) => {
      expect(hx).toBeCloseTo(i < back ? 1 : -1);
      if (i && i !== back) expect(((x - list![i - 1]!.x) * hx) / perMeter).toBeCloseTo(section);
    });
  });

  it('is in the same streets again after a month, further along', () => {
    const lists = sections(LIFE);
    let further = 0;
    for (const day of days) {
      const now = placeOn(LIFE, day)!;
      const list = lists.find((all) => all.includes(now.section))!;
      for (const months of [1, 2, 3, 11]) {
        // They come to each of three lists every third day.
        const then = (list.indexOf(now.section) + (months * round) / 3) % list.length;
        expect(placeOn(LIFE, day + months * round)!.section).toBe(list[then]);
      }
      const then = placeOn(LIFE, day + round)!;
      if (Math.abs(((then.x - now.x) * now.hx) / perMeter - 10 * section) < 1 && then.y === now.y)
        further++;
    }
    // Else they have turned round at the end of a lane, or are in the next street.
    expect(further / days.length).toBeGreaterThan(0.5);
  });

  it('gets to every section in turn, and never to the same a month later', () => {
    // Ten visits a month are one time round for the longer lists, and five for the shorter.
    for (const [from, length] of [
      [3170, 10],
      [3390, 2],
    ] as const) {
      // prettier-ignore
      const life = eastern([1700, 2000, 2300], from),
        lists = sections(life);
      expect(lists.map((list) => list.length)).toEqual([length, length, length]);
      const at = (day: number) => placeOn(life, day)!.section;
      const seen = new Set(days.map(at));
      expect(seen).toEqual(new Set(lists.flat()));
      for (const day of days) expect(at(day + round)).not.toBe(at(day));
    }
  });

  it('takes as long as a pack has crews for, still one section after the other', () => {
    const life = eastern([2000], 1900),
      list = sections(life)[0]!;
    const visits = Array.from(
      { length: 300 },
      (_, i) => repairSite(life, DAY + i, 0.36, FREE) ?? [],
    ).flat();
    expect(visits.length).toBeGreaterThan(20);
    expect(visits.length).toBeLessThan(90);
    const order = visits.map((site) => list.indexOf(site.section));
    order.slice(1).forEach((at, i) => expect(at).toBe((order[i]! + 1) % list.length));
  });

  it('leaves out a street with next to no room, if there are others', () => {
    // On the first street there is a wall at every place but the last.
    const wall = (to: number) => [[[-100, 700], [to, 700], [to, 900], [-100, 900], [-100, 700]].map(([x, y]) => ({ x: x!, y: y! }))]; // prettier-ignore
    const life = town({ streets: [800, 2500], more: (b) => b.area('blocked', wall(3480)) });
    const alone = town({ streets: [800], more: (b) => b.area('blocked', wall(3480)) });
    const few = sections(alone).flat();
    expect(few.length).toBeGreaterThan(0);
    expect(few.length).toBeLessThan(REPAIR_SITES.least);
    expect(new Set(sections(life).flat().map(({ y }) => y))).toEqual(new Set([2500])); // prettier-ignore
    expect(new Set(places(alone).map(({ y }) => y))).toEqual(new Set([800]));
  });

  it('comes every other month where a tile has a single place, so that its asphalt shows', () => {
    const wall = [[-100, 700], [3460, 700], [3460, 900], [-100, 900], [-100, 700]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
    const life = town({ streets: [800], more: (b) => b.area('blocked', [wall]) });
    const [one, other] = sections(life).flat();
    expect(sections(life).flat()).toHaveLength(2);
    // A station down the street leaves room at one of the two.
    const x = (one!.x + other!.x) / 2 - REPAIR_SITES.clear.station * perMeter;
    const targets = new Map([
      ['s', { at: tileToLngLat(TILE, { x, y: 800 }) }],
    ]) as unknown as KeptClear['targets'];
    const digs = days.map((day) => {
      const months = Array.from({ length: 12 }, (_, month) =>
        placeOn(life, day + month * REPAIR_SITES.round, { routes: [], targets }),
      );
      for (const [month, site] of months.entries())
        expect(!!site && !!months[month + 1]).toBe(false);
      return months.filter((site) => site).length;
    });
    expect(new Set(digs)).toEqual(new Set([0, 6]));
  });

  it('tells what they have repaired in runs of neighbors, by when that was', () => {
    const rules = { share: ALWAYS, kept: FREE };
    const all = (from: number, to: number) => repaired(LIFE, [from, to], rules, () => 1);
    expect(all(DAY, DAY - 1)).toEqual([]);
    const index = new Map(sections(LIFE).flatMap((list) => list.map((s, i) => [s, { list, i }] as const))); // prettier-ignore
    const covered = (runs: ReturnType<typeof all>) =>
      runs.flatMap(({ first, last }) => {
        const { list, i } = index.get(first)!;
        return list.slice(i, index.get(last)!.i + 1);
      });
    for (const to of [0, 40, 330]) {
      const runs = all(DAY, DAY + to);
      const been = Array.from({ length: to + 1 }, (_, i) => placeOn(LIFE, DAY + i)!.section);
      expect(new Set(covered(runs))).toEqual(new Set(been));
      for (const { first, last } of runs) {
        expect(Math.hypot(last.x - first.x, last.y - first.y) / perMeter).toBeLessThanOrEqual(
          REPAIR_SITES.joined - section + 0.01,
        );
        expect([last.y, last.hx]).toEqual([first.y, first.hx]);
      }
      if (to > 100) expect(runs.length).toBeLessThan(been.length / 3);
    }
    // What was done at different times is kept apart, by the last time.
    const days = repaired(LIFE, [DAY, DAY + 400], rules, (day) => day);
    for (const { first, last, as } of days) {
      expect(last).toBe(first);
      expect(placeOn(LIFE, as)!.section).toBe(first);
    }
  });
});

it('spreads the crews of a day evenly over the city', () => {
  const share = 0.42;
  let all = 0;
  for (const day of days)
    for (let x = 0; x < 12; x += 3)
      for (let y = 0; y < 12; y += 3) {
        const here = Array.from({ length: 9 }, (_, i) => ({
          x: x + (i % 3),
          y: y + Math.floor(i / 3),
        }));
        const crews = here.filter((tile) => digsOn(tile, day, share)).length;
        expect(crews).toBeGreaterThanOrEqual(2);
        expect(crews).toBeLessThanOrEqual(5);
        all += crews;
      }
  expect(all / (days.length * 144)).toBeCloseTo(share, 1);
  // Not the same squares every day, but the same again after a month.
  for (const day of days)
    for (let x = 0; x < 12; x++)
      expect(digsOn({ x, y: 5 }, day + REPAIR_SITES.round, share)).toBe(
        digsOn({ x, y: 5 }, day, share),
      );
  const chosen = (day: number) => days.map((x) => digsOn({ x, y: 0 }, day, share)).join();
  expect(new Set(days.map(chosen)).size).toBeGreaterThan(20);
});
