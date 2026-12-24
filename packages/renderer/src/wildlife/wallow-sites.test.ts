import { expect, it } from 'vitest';
import type { LngLatBounds } from '../life/procession';
import { PLACE_CODES, packFootprints, type LifeArea, type LifeField } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt } from './frog-testing';
import { depthIn } from './wallow-look';
import { SITES, WallowSites, type Site } from './wallow-sites';

type River = ReturnType<typeof riverOn>;
const HALF = 22;
/** A strip of land along the river, from so far off its middle to so far, m: to its right, or left if below 0. */
function strip({ tile, at }: River, kind: LifeArea['kind'], from: number, to: number) {
  const ring = [at(-400, from), at(400, from), at(400, to), at(-400, to)].map((spot) => {
    const { x, y } = lngLatToTile(tile.tile, ...placeAt(...spot));
    return { x, y };
  });
  tile.life.areas!.push({ kind, rings: [ring] });
  return ring;
}
/** The same as a field, as raster/geometry.ts hands one on: nobody sells there, and it is a farm. */
function field(river: River, from: number, to: number) {
  const { tile, at } = river;
  const ring = strip(river, 'peddler-exclusion', from, to);
  const farm: LifeField = { id: 'osm:way/1', kind: 'farmland', rings: [ring] };
  tile.life.fields = packFootprints([farm]);
  const { x, y } = lngLatToTile(tile.tile, ...placeAt(...at(0, (from + to) / 2)));
  tile.life.places = Float32Array.of(x, y, PLACE_CODES.indexOf('farm'), 900, 0);
}
/** All of a square so many meters to every side of `HERE`. */
const around = (far: number): LngLatBounds => [...placeAt(-far, far), ...placeAt(far, -far)];
const allIn = (sites: WallowSites, bounds = around(180)) => sites.within(bounds, Infinity)!;
function sitesOn(river: River, bounds?: LngLatBounds, level = 0): Site[] {
  const sites = new WallowSites();
  sites.update([river.tile], level);
  return allIn(sites, bounds);
}
/** How far down the river a place is, and to the right of its middle, m. */
function onRiver(degrees: number, { lng, lat }: { lng: number; lat: number }) {
  const turn = (degrees * Math.PI) / 180;
  const [east, south] = metersTo([lng, lat]);
  return [
    east * Math.cos(turn) - south * Math.sin(turn),
    east * Math.sin(turn) + south * Math.cos(turn),
  ] as const;
}
const WAYS = Array.from({ length: 24 }, (_, i) => i * 15 + (i % 3) * 5);

it('has a few herds in the shallows, always the same ones, and nobody in the middle of the river', () => {
  let herds = 0;
  for (const degrees of WAYS) {
    const river = riverOn({ degrees });
    field(river, 40, 120);
    const sites = sitesOn(river);
    herds += sites.length;
    expect(sitesOn(river)).toEqual(sites);
    // Not even half of 360 m of river is anybody's.
    expect(sites.length).toBeLessThan(6);
    for (const { bathers, pool, late } of sites) {
      expect(late).toBeLessThan(1);
      expect(bathers.length).toBeLessThanOrEqual(3);
      if (pool) continue;
      for (const { lng, lat, way } of bathers) {
        const [, right] = onRiver(degrees, { lng, lat });
        const bank = HALF - Math.abs(right);
        expect(bank).toBeGreaterThan(1.3);
        expect(bank).toBeLessThan(4);
        // From its nose to its tail.
        const [east, south] = metersTo([lng, lat]);
        for (const far of [1.8, -1.5])
          expect(river.land(east + Math.cos(way) * far, south - Math.sin(way) * far)).toBe(
            'water_river',
          );
      }
    }
  }
  expect(herds).toBeGreaterThan(5);
});

it('finds the same ones whatever part of the map is looked at, and none closer than others may be', () => {
  const river = riverOn({ degrees: 25 });
  field(river, 30, 120);
  const all = sitesOn(river);
  const [west, south, east, north] = around(180);
  const middle = (west + east) / 2;
  const halves = [
    ...sitesOn(river, [west, south, middle, north]),
    ...sitesOn(river, [middle, south, east, north]),
  ];
  expect(new Set(halves.map(({ key }) => key))).toEqual(new Set(all.map(({ key }) => key)));
  for (const a of all)
    for (const b of all) {
      const [[ax, ay], [bx, by]] = [metersTo([a.lng, a.lat]), metersTo([b.lng, b.lat])];
      if (a !== b) expect(Math.hypot(ax - bx, ay - by)).toBeGreaterThan(SITES.apart - 0.1);
    }
});

/** The tile so many to the east and to the south of the river's own, with the same river on it. */
function beside({ tile: { tile, life } }: River, east: number, south: number): LifeTile {
  const areas = life.areas!.map((area) => ({
    ...area,
    rings: area.rings.map((ring) =>
      ring.map(({ x, y }) => ({ x: x - east * EXTENT, y: y - south * EXTENT })),
    ),
  }));
  const next = { ...tile, x: tile.x + east, y: tile.y + south };
  return { key: `${east}/${south}`, tile: next, life: { ...life, areas } };
}

it('knows of all in a tile before the next one is there, or they would come to be in view', () => {
  let found = 0;
  let over = 0;
  for (const degrees of WAYS) {
    const river = riverOn({ degrees });
    river.tile.life.places = Float32Array.of(2000, 2000, PLACE_CODES.indexOf('farm'), 9000, 0);
    const alone = sitesOn(river, around(300));
    found += alone.length;
    const sites = new WallowSites();
    // A coarser one, which is only shown until the others are there, tells nobody anything.
    const coarse = {
      ...river.tile,
      tile: { ...river.tile.tile, z: 14 },
      life: { ...river.tile.life },
    };
    sites.update([coarse]);
    expect(allIn(sites, around(300))).toHaveLength(0);
    sites.update([river.tile, beside(river, 1, 0), beside(river, 0, 1), beside(river, 1, 1)]);
    const all = allIn(sites, around(300));
    const own = all.filter(({ lng, lat }) => {
      const { x, y } = lngLatToTile(river.tile.tile, lng, lat);
      return Math.max(x, y) < EXTENT;
    });
    expect(own).toEqual(alone);
    over += all.length - own.length;
  }
  expect(found).toBeGreaterThan(20);
  expect(over).toBeGreaterThan(5);
});

it('digs its pools of mud on open ground by the water, never in a field, on a road or by a house', () => {
  let pools = 0;
  for (const degrees of WAYS) {
    const river = riverOn({ degrees });
    // A road and houses to its right, and to its left a field some way off.
    strip(river, 'carriageway', HALF + 14, HALF + 20);
    field(river, -HALF - 90, -HALF - 25);
    for (const { pool, bathers } of sitesOn(river)) {
      if (!pool) continue;
      pools++;
      const middle = metersTo([pool.lng, pool.lat]);
      for (let turn = 0; turn < 12; turn++) {
        const way = (turn * Math.PI) / 6;
        const [east, south] = [Math.cos(way) * pool.long, Math.sin(way) * pool.long];
        const [lng, lat] = placeAt(middle[0] + east, middle[1] + south);
        const [, right] = onRiver(degrees, { lng, lat });
        expect(Math.abs(right)).toBeGreaterThan(HALF);
        expect(right).toBeLessThan(HALF + 14 - 6);
        expect(right).toBeGreaterThan(-HALF - 25);
      }
      for (const { lng, lat } of bathers) {
        const [east, south] = metersTo([lng, lat]);
        expect(depthIn(pool, east - middle[0], south - middle[1])).toBeLessThan(0.8);
      }
    }
  }
  expect(pools).toBeGreaterThan(1);
});

it('keeps off built banks, brooks and bridges', () => {
  for (const degrees of WAYS) {
    const built = riverOn({ degrees });
    for (const side of [1, -1]) strip(built, 'blocked', side * (HALF + 3), side * (HALF + 30));
    expect(sitesOn(built)).toHaveLength(0);
    expect(sitesOn(riverOn({ degrees, wide: 6 }))).toHaveLength(0);
    const bridges = Array.from({ length: 25 }, (_, i) => (i - 12) * 22);
    expect(sitesOn(riverOn({ degrees, bridges })).filter(({ pool }) => !pool)).toHaveLength(0);
  }
});

it('waits for the tiles it needs to tell', () => {
  const sites = new WallowSites();
  expect(allIn(sites)).toHaveLength(0);
  const river = riverOn();
  expect(sites.update([river.tile])).toBe(true);
  expect(sites.update([river.tile])).toBe(false);
  // Nor all of it in one frame.
  let found = sites.within(around(180), 4);
  expect(found).toBeUndefined();
  for (let i = 0; i < 30; i++) found ??= sites.within(around(180), 4);
  expect(found!.length).toBeGreaterThan(0);
  expect(found).toEqual(sitesOn(river));
});

it('lies in what water a low river has left, by its edge, and in no pool that a high one covers', () => {
  const found = { [-1]: 0, [-0.5]: 0, 1: 0 };
  let moved = 0;
  for (const degrees of WAYS) {
    const river = riverOn({ degrees });
    river.tile.life.places = Float32Array.of(2000, 2000, PLACE_CODES.indexOf('farm'), 9000, 0);
    const usual = sitesOn(river);
    for (const level of [-1, -0.5, 1] as const) {
      const drawn = river.landAt(level);
      for (const { bathers, pool } of sitesOn(river, undefined, level)) {
        found[level]++;
        if (pool) {
          const [east, south] = metersTo([pool.lng, pool.lat]);
          for (let turn = 0; turn < 12; turn++) {
            const way = (turn * Math.PI) / 6;
            const at = [east + Math.cos(way) * pool.long, south + Math.sin(way) * pool.long];
            expect(drawn(at[0]!, at[1]!)).toBe('grass');
          }
          continue;
        }
        for (const { lng, lat, way } of bathers) {
          const [east, south] = metersTo([lng, lat]);
          for (const far of [1.8, 0, -1.5])
            expect(drawn(east + Math.cos(way) * far, south - Math.sin(way) * far)).toBe(
              'water_river',
            );
          if (level > 0) continue;
          const dry = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).some(
            (turn) => drawn(east + Math.cos(turn) * 4, south + Math.sin(turn) * 4) === 'river_bed',
          );
          expect(dry).toBe(true);
          const [, right] = onRiver(degrees, { lng, lat });
          if (HALF - Math.abs(right) > 5) moved++;
        }
      }
    }
    // And back again as they were.
    expect(sitesOn(river)).toEqual(usual);
  }
  for (const count of Object.values(found)) expect(count).toBeGreaterThan(10);
  expect(moved).toBeGreaterThan(5);
});
