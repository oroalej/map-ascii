import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CityMeta } from '@atlas/shared/schemas';
import { decodeLifeTiles, openArchive } from '../../scripts/archive';
import { packAreas } from '../life/areas';
import { LifeBuilder, LifeLine, type LifeGeometry } from '../life/geometry';
import { BODY_KIND, type Body, type Point } from '../life/occupancy';
import { EXTENT, lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { TileId } from '../tiles';
import { createPlayFrame } from './frame';
import { createPlayGround, type PlayTile } from './ground';

const HOME: TileId = { z: 16, x: 54613, y: 30190 };
const EAST: TileId = { ...HOME, x: HOME.x + 1 };
const PARENT: TileId = { z: 15, x: HOME.x >> 1, y: HOME.y >> 1 };
/** Play meters from the middle of the home tile, which reaches about 296 m each way. */
const frame = createPlayFrame(...tileToLngLat(HOME, { x: EXTENT / 2, y: EXTENT / 2 }));
const EDGE = frame.toMeters(...tileToLngLat(HOME, { x: EXTENT, y: EXTENT })).x;

/** Draws a tile with shapes given in play meters. */
class Drawing {
  readonly builder = new LifeBuilder();
  constructor(readonly tile: TileId) {}
  points(places: readonly (readonly [number, number])[]) {
    return places.map(([x, y]) => lngLatToTile(this.tile, ...frame.toLngLat({ x, y })));
  }
  box(x0: number, y0: number, x1: number, y1: number) {
    return this.points([
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ]);
  }
  building(x0: number, y0: number, x1: number, y1: number) {
    this.builder.area('blocked', [this.box(x0, y0, x1, y1)], false);
  }
  line(kind: LifeLine, places: [number, number][], width = 0, oneway: -1 | 0 | 1 = 0) {
    this.builder.line(this.points(places), kind, width, undefined, oneway);
  }
}

function draw(tile: TileId, shapes: (d: Drawing) => void, packed = false): PlayTile {
  const drawing = new Drawing(tile);
  shapes(drawing);
  const life = drawing.builder.finish();
  if (packed) packAreas(life);
  return { tile, life };
}

function groundOf(...tiles: PlayTile[]) {
  const ground = createPlayGround(frame, () => tiles);
  ground.refresh();
  return ground;
}

const person = (x: number, y: number): Body => ({
  x,
  y,
  hx: 1,
  hy: 0,
  length: 0.9,
  width: 1,
  kind: BODY_KIND.human,
});
const car = (x: number, y: number, hx = 1, hy = 0): Body => ({
  x,
  y,
  hx,
  hy,
  length: 4.4,
  width: 1.8,
  kind: BODY_KIND.vehicle,
});

describe.each([
  ['packed', true],
  ['unpacked', false],
])('what stands on a tile, its areas %s', (_, packed) => {
  it('stops at a building, but not in its courtyard', () => {
    const ground = groundOf(
      draw(
        HOME,
        (d) =>
          d.builder.area('blocked', [d.box(0, 0, 40, 40), d.box(10, 10, 30, 30).reverse()], false),
        packed,
      ),
    );
    expect(ground.blocked(person(5, 20))).toBe(true);
    expect(ground.blocked(person(20, 20))).toBe(false);
    expect(ground.blocked(person(10.2, 20))).toBe(true);
    expect(ground.blocked(person(-2, 20))).toBe(false);
    expect(ground.blocked(car(-2, 20))).toBe(true);
    // Turned along the wall, the same car has room.
    expect(ground.blocked(car(-2, 20, 0, 1))).toBe(false);
  });

  it('lets no one through a wall between two free places', () => {
    const ground = groundOf(draw(HOME, (d) => d.building(0, -20, 0.3, 20), packed));
    expect(ground.blocked(person(-1, 0))).toBe(false);
    expect(ground.blocked(person(1.3, 0))).toBe(false);
    expect(ground.sweeps(person(-1, 0), { x: 1.3, y: 0 })).toBe(true);
    expect(ground.sweeps(person(-1, 0), { x: -1, y: 8 })).toBe(false);
    // Farther than a tile is asked about at once.
    expect(ground.sweeps(person(-60, 0), { x: 60, y: 0 })).toBe(true);
    expect(ground.sweeps(person(-60, 25), { x: 60, y: 25 })).toBe(false);
  });

  it('keeps only a car off the curb of an island', () => {
    const ground = groundOf(
      draw(HOME, (d) => d.builder.area('vehicle-blocked', [d.box(0, 0, 10, 10)]), packed),
    );
    expect(ground.blocked(car(5, 5))).toBe(true);
    expect(ground.sweeps(car(-10, 5), { x: 5, y: 5 })).toBe(true);
    expect(ground.blocked(person(5, 5))).toBe(false);
    expect(ground.sweeps(person(-2, 5), { x: 1, y: 5 })).toBe(false);
  });

  it('lets everyone under trees and over grounds, fences and streams', () => {
    const ground = groundOf(
      draw(
        HOME,
        (d) => {
          for (const kind of ['parking-exclusion', 'peddler-exclusion', 'parking'] as const)
            d.builder.area(kind, [d.box(-20, -20, 20, 20)]);
          d.builder.obstacle(
            d.points([
              [0, -20],
              [0, 20],
            ]),
            false,
          );
        },
        packed,
      ),
    );
    for (const body of [person(0, 0), car(0, 0)]) {
      expect(ground.blocked(body)).toBe(false);
      expect(ground.sweeps(body, { x: 3, y: 3 })).toBe(false);
    }
  });
});

describe('water', () => {
  /** A river 40 m wide with a sandbank in it, a street that bends halfway across, and a footbridge. */
  const river = groundOf(
    draw(HOME, (d) => {
      d.builder.area(
        'blocked',
        [d.box(-20, -200, 20, 200), d.box(-5, 100, 5, 110).reverse()],
        true,
      );
      d.line(
        LifeLine.roadMinor,
        [
          [-60, 0],
          [0, 0],
          [60, 25],
        ],
        8,
      );
      d.line(LifeLine.path, [
        [-60, -100],
        [60, -100],
      ]);
    }),
  );

  it('stops people and cars, but not on the land in it', () => {
    expect(river.blocked(person(0, 60))).toBe(true);
    expect(river.blocked(car(0, 60))).toBe(true);
    expect(river.blocked(person(0, 105))).toBe(false);
    expect(river.sweeps(person(-21, 60), { x: -18, y: 60 })).toBe(true);
    expect(river.sweeps(person(-24, 60), { x: -21, y: 60 })).toBe(false);
  });

  it('is crossed on a street, around its bend too', () => {
    for (let x = -30; x <= 30; x++) {
      const y = x < 0 ? 0 : (x * 25) / 60;
      expect(
        river.blocked(car(x, y, ...(x < 0 ? ([1, 0] as const) : ([12 / 13, 5 / 13] as const)))),
      ).toBe(false);
    }
    // The outside of the bend, where the two straight stretches leave a gap between them.
    expect(river.blocked(person(0.6, -3))).toBe(false);
    expect(river.sweeps(car(-30, 1), { x: -5, y: 1 })).toBe(false);
  });

  it('is under whoever leaves the bridge', () => {
    expect(river.blocked(car(-10, 3.5))).toBe(true);
    expect(river.sweeps(car(-10, 0, 0, 1), { x: -10, y: 4 })).toBe(true);
    expect(river.blocked(person(-10, 3))).toBe(false);
    expect(river.blocked(person(-10, 4))).toBe(true);
  });

  it('is crossed on a footbridge of no known width', () => {
    expect(river.sweeps(person(-30, -100), { x: 30, y: -100 })).toBe(false);
    expect(river.blocked(person(0, -98))).toBe(true);
    expect(river.onStreet({ x: 0, y: -100 })).toBe(false);
  });
});

describe('several tiles', () => {
  it('meet without a seam', () => {
    const market = (d: Drawing) => d.building(EDGE - 5, 0, EDGE + 5, 10);
    const ground = groundOf(draw(HOME, market), draw(EAST, market));
    for (const x of [EDGE - 5.2, EDGE - 0.1, EDGE, EDGE + 0.1, EDGE + 5.2])
      expect(ground.blocked(person(x, 5))).toBe(true);
    for (const x of [EDGE - 0.1, EDGE, EDGE + 0.1]) {
      expect(ground.blocked(person(x, 11))).toBe(false);
      expect(ground.sweeps(person(x, 12), { x, y: 8 })).toBe(true);
      expect(ground.sweeps(person(x - 2, 12), { x: x + 2, y: 12 })).toBe(false);
    }
  });

  it('are asked one after another on a long way', () => {
    // Too far past the edge for the first tile to know of it.
    const ground = groundOf(
      draw(HOME, () => {}),
      draw(EAST, (d) => d.building(EDGE + 60, 0, EDGE + 61, 10)),
    );
    expect(ground.sweeps(person(EDGE - 30, 5), { x: EDGE + 100, y: 5 })).toBe(true);
    expect(ground.sweeps(person(EDGE - 30, 15), { x: EDGE + 100, y: 15 })).toBe(false);
  });

  it('are decided by the deepest, in any order', () => {
    const coarse = draw(PARENT, (d) => d.building(0, 0, 10, 10));
    const fine = draw(HOME, (d) => d.building(20, 0, 30, 10));
    for (const tiles of [
      [coarse, fine],
      [fine, coarse],
    ]) {
      const ground = groundOf(...tiles);
      expect(ground.blocked(person(5, 5))).toBe(false);
      expect(ground.blocked(person(25, 5))).toBe(true);
    }
    expect(groundOf(coarse).blocked(person(5, 5))).toBe(true);
  });

  it('know nothing where none has loaded', () => {
    const none = groundOf();
    expect(none.ready({ x: 0, y: 0 })).toBe(false);
    expect(none.blocked(person(0, 0))).toBe(false);
    expect(none.sweeps(person(0, 0), { x: 30, y: 0 })).toBe(false);
    expect(none.onStreet({ x: 0, y: 0 })).toBe(false);
    expect(none.nearestLane({ x: 0, y: 0 }, 150)).toBeUndefined();

    const home = groundOf(draw(HOME, () => {}));
    expect(home.ready({ x: 0, y: 0 })).toBe(true);
    expect(home.ready({ x: EDGE + 1, y: 0 })).toBe(false);
    // The tiles of a wide view have no buildings or streets to go by.
    expect(
      groundOf(draw({ z: 11, x: HOME.x >> 5, y: HOME.y >> 5 }, () => {})).ready(person(0, 0)),
    ).toBe(false);
  });
});

describe('a new frame', () => {
  it('takes the tiles that have changed', () => {
    let tiles = [draw(HOME, (d) => d.building(0, 0, 10, 10))];
    const ground = createPlayGround(frame, () => tiles);
    ground.refresh();
    expect(ground.blocked(person(5, 5))).toBe(true);
    tiles = [draw({ ...HOME, era: 1950 }, () => {})];
    ground.refresh();
    expect(ground.blocked(person(5, 5))).toBe(false);
    tiles = [];
    ground.refresh();
    expect(ground.ready({ x: 5, y: 5 })).toBe(false);
  });

  it('reads a tile once, and only when someone is on it', () => {
    let reads = 0;
    const counted = ({ tile, life }: PlayTile): PlayTile => ({
      tile,
      life: new Proxy(life, {
        get(target, key, receiver) {
          if (key === 'kinds') reads++;
          return Reflect.get(target, key, receiver) as LifeGeometry[keyof LifeGeometry];
        },
      }),
    });
    const home = counted(draw(HOME, (d) => d.building(0, 0, 10, 10)));
    const east = counted(draw(EAST, () => {}));
    let tiles = [home, east];
    const ground = createPlayGround(frame, () => tiles.map((t) => ({ ...t })));
    for (let i = 0; i < 3; i++) {
      ground.refresh();
      expect(ground.blocked(person(5, 5))).toBe(true);
    }
    expect(reads).toBe(1);
    // It is kept while it is away.
    tiles = [east];
    ground.refresh();
    tiles = [home];
    ground.refresh();
    expect(ground.blocked(person(5, 5))).toBe(true);
    expect(reads).toBe(1);
  });
});

describe('streets', () => {
  const across = (width: number, oneway: -1 | 0 | 1 = 0) =>
    draw(HOME, (d) =>
      d.line(
        LifeLine.roadMid,
        [
          [-200, 0],
          [200, 0],
        ],
        width,
        oneway,
      ),
    );
  const spot = (at: Point, within: number, ...tiles: PlayTile[]) =>
    groundOf(...tiles).nearestLane(at, within);

  it('are as wide as they are drawn', () => {
    const ground = groundOf(across(8));
    expect(ground.onStreet({ x: 0, y: 3.9 })).toBe(true);
    expect(ground.onStreet({ x: 0, y: 4.1 })).toBe(false);
    // One of no known width has the usual one.
    expect(groundOf(across(0)).onStreet({ x: 0, y: 2.9 })).toBe(true);
  });

  it('are driven on the right', () => {
    const south = spot({ x: 10, y: 30 }, 150, across(8))!;
    expect(south.x).toBeCloseTo(10, 3);
    expect(south.y).toBeCloseTo(2, 3);
    expect([south.hx, south.hy]).toEqual([expect.closeTo(1, 6), expect.closeTo(0, 6)]);
    const north = spot({ x: 10, y: -30 }, 150, across(8))!;
    expect(north.y).toBeCloseTo(-2, 3);
    expect(north.hx).toBeCloseTo(-1, 6);
  });

  it('are driven one way where they are one-way, in any of their lanes', () => {
    for (const oneway of [1, -1] as const)
      for (const side of [1, -1]) {
        const lane = spot({ x: 0, y: 30 * side }, 150, across(7, oneway))!;
        expect(lane.hx).toBeCloseTo(oneway, 6);
        expect(lane.y).toBeCloseTo(1.75 * side, 3);
      }
  });

  it('leave room for the cars parked along a wide one', () => {
    expect(spot({ x: 0, y: 30 }, 150, across(12))!.y).toBeLessThan(6 - 2.4 - 0.9);
  });

  it('are taken where they are free and in reach', () => {
    const roofed = (d: Drawing) => {
      d.building(-20, -10, 15, 10);
      d.line(
        LifeLine.roadMinor,
        [
          [-200, 0],
          [200, 0],
        ],
        6,
      );
    };
    const lane = spot({ x: 0, y: 5 }, 150, draw(HOME, roofed))!;
    expect(lane.x).toBeGreaterThan(15 + 2.2);
    expect(lane.x).toBeLessThan(15 + 2.2 + 3);
    expect(spot({ x: 0, y: 5 }, 15, draw(HOME, roofed))).toBeUndefined();
    expect(spot({ x: 0, y: 100 }, 90, across(6))).toBeUndefined();
  });

  it('are found in the next tile', () => {
    const east = draw(EAST, (d) =>
      d.line(
        LifeLine.roadMinor,
        [
          [EDGE + 50, -100],
          [EDGE + 50, 100],
        ],
        6,
      ),
    );
    const lane = spot(
      { x: EDGE - 20, y: 0 },
      150,
      draw(HOME, () => {}),
      east,
    )!;
    expect(lane.x).toBeCloseTo(EDGE + 48.5, 2);
    expect(lane.hy).toBeCloseTo(1, 6);
  });
});

const meta = new URL('../../../../apps/web/public/tiles/naga.meta.json', import.meta.url);
// Checkouts without the downloaded archive, such as CI's unit tests, leave this out.
describe.runIf(existsSync(meta))('a real tile', () => {
  it('has streets to drive on between buildings that stop a car', async () => {
    const { defaultCamera } = CityMeta.parse(JSON.parse(readFileSync(meta, 'utf8')));
    const { lng, lat } = defaultCamera;
    const local = await openArchive('naga');
    try {
      const { x, y } = lngLatToTile({ z: 0, x: 0, y: 0 }, lng, lat);
      const z = local.header.maxZoom;
      const tile = {
        z,
        x: Math.floor((x / EXTENT) * 2 ** z),
        y: Math.floor((y / EXTENT) * 2 ** z),
      };
      const tiles = await decodeLifeTiles(local.archive, [tile]);
      const real = createPlayFrame(lng, lat);
      const ground = createPlayGround(real, () => tiles);
      ground.refresh();
      let stopped = 0;
      for (const { kind, water, rings } of tiles[0]!.life.areas!) {
        if (kind !== 'blocked' || water) continue;
        const corner = real.toMeters(...tileToLngLat(tile, rings[0]![0]!));
        if (!ground.ready(corner)) continue;
        expect(ground.blocked(car(corner.x, corner.y))).toBe(true);
        stopped++;
      }
      expect(stopped).toBeGreaterThan(50);
      const lane = ground.nearestLane({ x: 0, y: 0 }, 150)!;
      expect(ground.onStreet(lane)).toBe(true);
      expect(ground.blocked(car(lane.x, lane.y, lane.hx, lane.hy))).toBe(false);
    } finally {
      await local.close();
    }
  });
});
