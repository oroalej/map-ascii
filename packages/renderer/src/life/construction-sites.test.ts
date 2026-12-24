import type { ProcessionRoute } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { tileToLngLat } from '../raster/tile-space';
import { buildsOn, siteOn, SITES } from './construction-sites';
import { encodeSeasonalPayload, LifeLine } from './geometry';
import type { TileLife } from './simulate';
import { eventAlong, TILE, town } from './testing/road-repair';

const DAY = 20_811;
const ALWAYS = { share: 1 };
/** A day of each of the next buildings: with a share of 1 one follows right after another. */
const turns = Array.from({ length: 160 }, (_, i) => DAY + i * SITES.days);
const places = (life: TileLife, routes: readonly ProcessionRoute[] = []) =>
  turns.flatMap((day) => siteOn(life, day, ALWAYS, routes)?.site ?? []);
const LIFE = town();
const { perMeter } = LIFE;
/** How far a place is from what is fenced off, m; 0 inside it. */
const apart = (site: { x: number; y: number; hx: number; hy: number }, x: number, y: number) => {
  const [dx, dy] = [(x - site.x) / perMeter, (y - site.y) / perMeter];
  const [along, away] = [dx * site.hx + dy * site.hy, dy * site.hx - dx * site.hy];
  const [long, deep] = SITES.lot;
  return Math.hypot(Math.max(0, Math.abs(along) - long / 2), Math.max(0, Math.abs(away) - deep / 2)); // prettier-ignore
};

describe('when a tile has a building going up', () => {
  const tiles = Array.from({ length: 900 }, (_, i) => ({ x: 55_800 + (i % 30), y: 30_200 + Math.floor(i / 30) })); // prettier-ignore

  it('is so for the share of all tiles that the pack says, on every day', () => {
    for (const share of [0.1, 0.25])
      for (let day = DAY; day < DAY + 60; day += 7) {
        const many = tiles.filter((tile) => buildsOn(tile, day, share)).length;
        expect(Math.abs(many / tiles.length - share)).toBeLessThan(0.02);
      }
  });

  it('is a day further on the next day, and another one after its last', () => {
    for (const tile of tiles.slice(0, 40))
      for (let day = DAY; day < DAY + 160; day++) {
        const [today, next] = [buildsOn(tile, day, 0.25), buildsOn(tile, day + 1, 0.25)];
        if (today && next && today.turn === next.turn) expect(next.age).toBe(today.age + 1);
        else if (today) expect(today.age).toBeGreaterThanOrEqual(SITES.days - 1);
        else if (next) expect(next.age).toBe(0);
      }
  });

  it('is at another stage next door', () => {
    const ages = tiles.flatMap((tile) => buildsOn(tile, DAY, 0.25)?.age ?? []);
    expect(new Set(ages).size).toBe(SITES.days);
  });
});

describe('where a building goes up', () => {
  it('stays in one place until it is over, whichever tile of the timeline it is, and then moves', () => {
    const again = town({ tile: { ...TILE, era: 2015 } });
    const all = Array.from({ length: 90 }, (_, i) => siteOn(LIFE, DAY + i, ALWAYS, [])!);
    for (const [i, { site, age }] of all.entries()) {
      expect(siteOn(again, DAY + i, ALWAYS, [])).toEqual({ site, age });
      const before = all[i - 1];
      if (age && before) expect(before).toEqual({ site, age: age - 1 });
      else if (before) expect(Math.hypot(site.x - before.site.x, site.y - before.site.y)).toBeGreaterThan(20 * perMeter); // prettier-ignore
    }
  });

  it('is right beside a public street, turned like it, inside its tile', () => {
    for (const { x, y, hx, hy, long, deep, storeys } of places(LIFE)) {
      expect([Math.abs(hx), Math.abs(hy)]).toEqual([1, 0]);
      const street = [800, 1700, 2500, 3300].find((at) => Math.abs(at - y) / perMeter < 20)!;
      // The street is on the left of whoever goes along it so.
      expect(Math.sign((street - y) * hx)).toBe(-1);
      expect(Math.abs(street - y) / perMeter - 3 - SITES.lot[1] / 2).toBeCloseTo(SITES.curb);
      expect(Math.min(x, y, 4096 - x, 4096 - y) / perMeter).toBeGreaterThan(SITES.lot[1] / 2);
      expect(long).toBeLessThan(SITES.lot[0] - 4);
      expect(deep).toBeLessThan(SITES.lot[1] - 6);
      expect(SITES.storeys).toContain(storeys);
    }
    expect(places(town({ service: true }))).toEqual([]);
    expect(places(town({ tile: { z: 15, x: TILE.x >> 1, y: TILE.y >> 1 } }))).toEqual([]);
  });

  it('is on no building, street, path, water, tree or ground that has its use', () => {
    const at = { x: 3000, y: 1816 };
    const box = (half: number) =>
      [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => ({ x: at.x + x! * half, y: at.y + y! * half })); // prettier-ignore
    const north = [{ x: at.x, y: 1740 }, { x: at.x, y: 2450 }]; // prettier-ignore
    const cases: Record<string, NonNullable<NonNullable<Parameters<typeof town>[0]>['more']>> = {
      building: (b) => b.area('blocked', [box(20)]),
      grounds: (b) => b.area('peddler-exclusion', [box(20)]),
      trees: (b) => b.area('parking-exclusion', [box(20)]),
      path: (b) => b.line(north, LifeLine.path, 2, 200),
      river: (b) => b.line(north, LifeLine.river, 12, 201),
      stop: (b) => b.site(at, 0, 1),
      lawn: (b) => b.lawn([box(20)]),
    };
    const near = (life: TileLife) =>
      Math.min(...places(life).map((site) => apart(site, at.x, at.y)));
    const only = { streets: [1700, 2500] };
    expect(near(town(only))).toBe(0);
    for (const [what, more] of Object.entries(cases))
      expect(near(town({ ...only, more })), what).toBeGreaterThanOrEqual(SITES.room);
    // What a season sets up has its place all year, a carnival also between its rides.
    const own = { version: 1, id: 'x', season: 's', installation: 'i', anchor: 'osm:node/1', seed: 1, at: tileToLngLat(TILE, at) }; // prettier-ignore
    for (const record of [
      { kind: 'carnival', style: 'midway', size_m: [12, 12], angle_deg: 0 },
      { kind: 'christmas-tree', radius_m: 6 },
    ]) {
      const life = town(only);
      life.geo.seasonalPayload = encodeSeasonalPayload([JSON.stringify({ ...own, ...record })]);
      expect(near(life), record.kind).toBeGreaterThan(SITES.room + 5);
    }
  });

  it('keeps off the streets of events', () => {
    const life = town({ streets: [1000, 3000] });
    const [without, sites] = [[], [eventAlong(1000)]].map((routes) => places(life, routes));
    const street = ({ y }: { y: number }) => (y < 2000 ? 1000 : 3000);
    expect(new Set(without!.map(street))).toEqual(new Set([1000, 3000]));
    expect(new Set(sites!.map(street))).toEqual(new Set([3000]));
    // They may load after the tile, and then only those in their way move.
    for (const [i, site] of without!.entries())
      if (street(site) === 3000) expect(sites![i]).toEqual(site);
  });

  it('goes where the next one won’t begin when an event is in its way', () => {
    const all = places(LIFE, [eventAlong(1700)]);
    for (const [i, site] of all.entries())
      if (i) expect(apart(site, all[i - 1]!.x, all[i - 1]!.y)).toBeGreaterThan(5);
  });
});
