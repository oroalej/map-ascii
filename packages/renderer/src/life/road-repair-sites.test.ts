import type { ProcessionRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { tileToLngLat } from '../raster/tile-space';
import { LifeLine } from './geometry';
import {
  digsOn,
  narrowOf,
  REPAIR_SITES,
  repairSite,
  type KeptClear,
  type RepairTile,
} from './road-repair-sites';
import { JUNCTION_X, TILE, town } from './testing/road-repair';

const DAY = 20_811;
const days = Array.from({ length: 40 }, (_, i) => DAY + i);
const FREE: KeptClear = { routes: [] };
/** Always, if there is room anywhere. */
const ALWAYS = 1;
const placeOn = (life: RepairTile, day = DAY, kept = FREE) => repairSite(life, day, ALWAYS, kept);
/** Every place a tile's crews come to in 40 days. */
const places = (life: RepairTile, kept = FREE) =>
  days.flatMap((day) => placeOn(life, day, kept) ?? []);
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
      expect(apart).toBeGreaterThan(REPAIR_SITES.reach);
    }
    // With nowhere else to go, they rest a day.
    const one = town({ streets: [2000], more: (b) => b.hospital('h', { x: 0, y: 2000 }, 2000) });
    const digs = days.map((day) => !!placeOn(one, day));
    expect(digs.filter(Boolean)).toHaveLength(20);
    expect(digs.some((here, i) => here && digs[i + 1])).toBe(false);
  });

  it('leaves junctions and the edge of the tile alone, and digs up either lane', () => {
    const all = places(LIFE);
    const { reach, tile } = REPAIR_SITES;
    for (const { x, y, hx, hy } of all) {
      expect(Math.abs(x - JUNCTION_X) / perMeter).toBeGreaterThan(reach);
      expect(Math.min(x, y, 4096 - x, 4096 - y) / perMeter).toBeGreaterThanOrEqual(tile);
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
    const { reach, clear, walls } = REPAIR_SITES;
    const cases = {
      crossing: [(b) => b.area('crossing', [box(10, 25)]), reach],
      rails: [(b) => b.line(north, LifeLine.rail), reach],
      lights: [(b) => b.signal(at, 5, 0, Math.PI / 2, true), reach],
      river: [(b) => b.line(north, LifeLine.river), clear.bridge],
      wall: [(b) => b.area('blocked', [box(20, 40)]), walls.own.reach],
      hospital: [(b) => b.hospital('h', at, 20), clear.station],
      stop: [(b) => b.site({ x: at.x, y: at.y + 25 }, 0, 1), clear.stop - 1],
    } satisfies Record<
      string,
      [NonNullable<NonNullable<Parameters<typeof town>[0]>['more']>, number]
    >;
    for (const [what, [more, meters]] of Object.entries(cases))
      expect(near({ more }), what).toBeGreaterThan(meters);
  });

  it('leaves room for a bus to swing round them where a house stands at the curb', () => {
    const house = { x: 3000, reaches: 20 };
    const corners = [[-1, 2015], [1, 2015], [1, 2080], [-1, 2080], [-1, 2015]] as const; // prettier-ignore
    const life = town({
      streets: [2000],
      more: (b) => {
        const ring = corners.map(([by, y]) => ({ x: house.x + by * house.reaches, y }));
        b.area('blocked', [ring]);
      },
    });
    const { own, other } = REPAIR_SITES.walls;
    const all = places(life).filter(({ x }) => Math.abs(x - house.x) / perMeter < own.reach);
    expect(all.length).toBeGreaterThan(0);
    for (const { x, hx } of all) {
      // On the side across from it: south is on the right of whoever goes east.
      expect(hx).toBeLessThan(0);
      expect(Math.abs(x - house.x) / perMeter).toBeGreaterThan(other.reach);
    }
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
    const station = { id: 's', kind: 'fire', at: point(1000, 3000) } as const;
    const targets = new Map([['s', station]]) as unknown as KeptClear['targets'];
    for (const { x, y } of places(life, { routes: [], targets }))
      expect(Math.hypot(x - 1000, y - 3000) / perMeter).toBeGreaterThan(REPAIR_SITES.clear.station);
    // Nor where whoever leads the traffic round them says that it can't.
    const west = places(life, { routes: [...[]], fits: (_, { at }) => at[0] < point(1900, 0)[0] });
    expect(Math.max(...west.map(({ x }) => x))).toBeLessThan(1900);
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
    expect(places(town({ width: 8, kind: LifeLine.roadMid }))).toHaveLength(days.length);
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
  // Not the same squares every day.
  const chosen = (day: number) => days.map((x) => digsOn({ x, y: 0 }, day, share)).join();
  expect(new Set(days.map(chosen)).size).toBeGreaterThan(20);
});
