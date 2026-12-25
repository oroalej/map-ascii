import { describe, expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { Potholes } from './potholes';
import { LifeWorld, type Mover, type TileLife } from './simulate';
import { metersPerUnit } from '../raster/geometry';
import { worldTiles } from './testing/scenarios';
import { fixedBend } from './tile/lanes';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);

/** A road that bends by a house's corner, and a jeepney at any place on it. */
function street() {
  const b = new LifeBuilder();
  const at = (x: number, y: number) => ({ x: 600 + x * pm, y: 1200 + y * pm });
  b.line([at(0, 0), at(40, 0), at(70, 25), at(70, 80)], LifeLine.roadMid, 7, 1);
  b.area('blocked', [[at(20, 2), at(32, 2), at(32, 14), at(20, 14), at(20, 2)]]);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'road', tile, life: b.finish() }]);
  const life = worldTiles(world).get('road')!;
  life.movers.length = life.parked.length = 0;
  const legs = [
    [at(0, 0), at(40, 0)],
    [at(40, 0), at(70, 25)],
    [at(70, 25), at(70, 80)],
  ] as const;
  const mover = (leg: number, share: number): Mover => {
    const [from, to] = legs[leg]!,
      length = Math.hypot(to.x - from.x, to.y - from.y),
      hx = (to.x - from.x) / length,
      hy = (to.y - from.y) / length,
      d = share * length;
    return {
      kind: 'vehicle', vehicle: 'jeepney', line: 0, from: leg, dir: 1, d, hx, hy,
      x: from.x + hx * d, y: from.y + hy * d,
      speed: 4 * pm, paint: 0, lane: 0.6, pause: 0, rank: 7,
    }; // prettier-ignore
  };
  return { life, mover };
}

const driven = Array.from({ length: 3 }, (_, leg) =>
  Array.from({ length: 24 }, (_, i) => [leg, (i + 0.5) / 24] as const),
).flat();

describe("what is remembered of a vehicle's lane", () => {
  it('is what working it out again gives, all the way along a street', () => {
    const { life, mover } = street();
    expect(life.laneTerrain).toBeDefined();
    const places = new Set<number>();
    for (const [leg, share] of driven) {
      const m = mover(leg, share),
        first = life.pose(m);
      expect(life.pose(m)).toEqual(first);
      life.memos.changed();
      expect(life.pose(m)).toEqual(first);
      places.add(Math.round(((first.y - m.y) / pm) * 10));
    }
    expect(places.size).toBeGreaterThan(5);
  });

  it('is not used once the vehicle chooses another lane or has come from elsewhere', () => {
    const { life, mover } = street();
    const fresh = (m: Mover) => {
      const own = street().life;
      return own.pose(m);
    };
    for (const [leg, share] of driven) {
      const m = mover(leg, share);
      for (const change of [
        {},
        { chosenLane: 0.1 },
        { lane: 0.9, chosenLane: undefined },
        { vehicle: 'motorcycle' as const },
        { lat: 0.4 * pm },
        { lat: undefined, dir: -1 as const },
      ]) {
        Object.assign(m, change);
        expect(life.pose(m)).toEqual(fresh(m));
      }
    }
  });

  it('goes with the holes in the road that it went round', () => {
    const { life, mover } = street();
    const m = mover(0, 0.2),
      before = life.pose(m);
    const cleared = { clear() {} };
    const holes = { tiles: new Map([[life, {}]]), hits: cleared, walks: cleared };
    life.holes = { bend: () => new Float32Array(200).fill(0.5), reground() {} } as unknown as NonNullable<TileLife['holes']>; // prettier-ignore
    life.memos.changed();
    expect(life.pose(m)).not.toEqual(before);
    Potholes.prototype.clear.call(holes as unknown as Potholes);
    expect(life.pose(m)).toEqual(before);
  });

  it('forgets those who are gone', () => {
    const { life, mover } = street();
    for (let rank = 0; rank < 200; rank++) life.pose({ ...mover(0, 0.5), rank });
    const kept = life.memos as unknown as { lanes: Map<number, unknown> };
    life.memos.step(150);
    expect(kept.lanes.size).toBeGreaterThanOrEqual(200);
    life.memos.step(20);
    expect(kept.lanes.size).toBe(0);
  });
});

describe('the frame that all tiles are measured in', () => {
  const piece = (x: number) => {
    const b = new LifeBuilder();
    b.line([{ x: 0, y: 2000 }, { x: 4096, y: 2000 }], LifeLine.roadMid, 7, 1); // prettier-ignore
    return { key: `16/${x}/${tile.y}`, tile: { ...tile, x }, life: b.finish() };
  };
  const pieces = Array.from({ length: 24 }, (_, i) => piece(tile.x + i));
  const on = (...at: number[]) => at.map((i) => pieces[i]!);

  it('stays when its tile is dragged out of view, and so do the lanes', () => {
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync(on(0, 1, 2));
    const stays: TileLife = worldTiles(world).get(pieces[2]!.key)!,
      frame = world.groundTerrain!.ref,
      lanes = stays.laneTerrain;
    world.sync(on(1, 2, 3));
    world.sync(on(2, 3, 4));
    expect(world.groundTerrain!.ref).toBe(frame);
    expect(stays.laneTerrain).toBe(lanes);
  });

  it('is another one far away', () => {
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync(on(0, 1));
    const frame = world.groundTerrain!.ref;
    world.sync(on(22, 23));
    expect(world.groundTerrain!.ref).not.toBe(frame);
    expect(world.groundTerrain!.ref!.tile.x).toBe(tile.x + 22);
  });
});

describe('the lanes of a tile when another one comes in beside it', () => {
  const house = (b: LifeBuilder, x: number, y: number) =>
    b.area('blocked', [[
      { x, y }, { x: x + 12 * pm, y }, { x: x + 12 * pm, y: y + 9 * pm }, { x, y: y + 9 * pm }, { x, y },
    ]]); // prettier-ignore
  const upright = (b: LifeBuilder, x: number, id: number) =>
    b.line([{ x, y: 1000 }, { x, y: 2500 }], LifeLine.roadMid, 7, id); // prettier-ignore
  /** A street by the seam and one far from it, each with a house at its side. */
  const own = () => {
    const b = new LifeBuilder();
    upright(b, 1000, 1);
    upright(b, 4070, 2);
    house(b, 1000 + 2 * pm, 1500);
    return b.finish();
  };
  const next = () => {
    const b = new LifeBuilder();
    house(b, 4070 + 2 * pm - 4096, 1500);
    return b.finish();
  };
  const entry = (x: number, life: ReturnType<typeof own>) => ({
    key: `16/${x}/${tile.y}`,
    tile: { ...tile, x },
    life,
  });

  it('are worked out again only along the seam, as if all had been', () => {
    const [here, there] = [entry(tile.x, own()), entry(tile.x + 1, next())];
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    const lanes = (of: LifeWorld) => {
      const life = worldTiles(of).get(here.key)!;
      return [0, 1].map((line) => fixedBend(life, 'car', line, -1, 0));
    };
    world.sync([here]);
    const [far, seam] = lanes(world);
    expect(far).toBeDefined();
    expect(seam).toBeUndefined();
    world.sync([here, there]);
    const [farAfter, seamAfter] = lanes(world);
    expect(farAfter).toBe(far);
    expect(seamAfter).toBeDefined();
    const fresh = new LifeWorld(undefined, undefined, { enabled: false });
    fresh.sync([here, there]);
    expect(lanes(fresh)).toEqual([farAfter, seamAfter]);
    world.sync([here]);
    expect(lanes(world)[0]).toBe(far);
    expect(lanes(world)[1]).toBeUndefined();
  });
});
