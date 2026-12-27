import { beforeEach, describe, expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import type { TreeRecord } from '../raster/tree-records';
import { BOUGH_SPOT, besideTree, type Bough, boughSize } from './bough-spots';
import { BRANCHES } from './branches';
import { LifeBuilder, LifeLine } from './geometry';
import type { Point } from './occupancy';
import {
  type Gatherer,
  LifeWorld,
  type LifeEnv,
  type TileLife,
  type VisibleAgent,
} from './simulate';
import type { LifeTap } from './tap';
import { left } from './testing/continuity';

const pm = 1 / metersPerUnit(left);
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
/** A street that runs east, 8 m wide, houses south of it, and a lawn beyond them, m. */
const STREET = 200;
const lawn = { x: 300, y: 330 };
const DT = 0.1;
const day = { rain: 0, minutes: 600, windPreset: 'breeze', storms: true } as const;

let world: LifeWorld;
let life: TileLife;

function town(trees: readonly Point[] = [], walls: readonly (readonly Point[])[] = []) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
  for (const x of [60, 100, 140, 300]) {
    const ring = [at(x, 222), at(x + 9, 222), at(x + 9, 230), at(x, 230), at(x, 222)];
    b.area('blocked', [ring], false);
  }
  for (const wall of walls) b.area('blocked', [wall.map(({ x, y }) => at(x, y))], false);
  b.placeRoadTrees(
    trees.map(({ x, y }) => [x * pm, y * pm, 5 * pm, 9, 1, 0]) as unknown as TreeRecord[],
    1 / pm,
  );
  world = new LifeWorld(undefined, undefined, undefined, true);
  world.enableTaps();
  world.sync([{ key: 'town', tile: left, life: b.finish() }]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
  step();
}
const see = () => world.visible(19, 1, tileToLngLat(left, at(300, 300)));
const branches = () => see().filter(({ prop }) => prop === 'branch');
const placeOf = ({ lng, lat }: { lng: number; lat: number }): Point => {
  const { x, y } = lngLatToTile(left, lng, lat);
  return { x: x / pm, y: y / pm };
};
function step(weather: Partial<LifeEnv> = {}, bough?: Bough) {
  see();
  const tap = bough && {
    ...{ id: 1, generation: 1, frame: world.tapSources!.frame, at: bough.at, pointer: 'mouse' },
    ...{ cellMeters: 0.3, ground: 'crown', bough },
  };
  world.step(DT, undefined, 19, undefined, { dir: [1, 0], strength: 0.3 }, { ...day, ...weather }, 0.3, 0.3, 0.5, undefined, undefined, undefined, tap ? [tap as LifeTap] : undefined); // prettier-ignore
}
function pass(seconds: number, weather?: Partial<LifeEnv>, until = () => false) {
  for (let s = 0; s < seconds && !until(); s += DT) step(weather);
}
const bough = (place: Point, over: Partial<Bough> = {}): Bough => ({
  ...{ does: 'breaks', radius: 5, seed: 1, ...over },
  at: tileToLngLat(left, at(place.x, place.y)),
});
const { cracks, falls } = BRANCHES;
const down = cracks + falls + 0.5;
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

describe('where it lands', () => {
  const open = { lies: () => true, fits: () => true, open: () => true };
  const tree = { at: { x: 0, y: 0 }, radius: 4, seed: 3 };
  it('is beside the crown, on the first side that has room', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { land, length, width } = besideTree({ ...tree, seed }, 1, open, () => true);
      expect(Math.atan2(land.y, land.x)).toBeCloseTo(1);
      expect(Math.hypot(land.x, land.y)).toBeGreaterThan(4);
      expect(Math.hypot(land.x, land.y)).toBeLessThan(4 + length);
      expect(boughSize({ ...tree, seed })).toEqual({ length, width });
    }
    const east = { ...open, fits: ({ x }: Point) => x > 3 };
    expect(besideTree(tree, Math.PI, east, () => true).land.x).toBeGreaterThan(3);
  });
  it('is smaller where there is less room, rather free of people, and hidden only at last', () => {
    const size = boughSize(tree);
    const narrow = {
      ...open,
      fits: ({ length }: { length: number }) => length < 0.8 * size.length,
    };
    expect(besideTree(tree, 0, narrow, () => true).length).toBeCloseTo(0.72 * size.length);
    expect(besideTree(tree, 0, open, ({ x }) => x < -2).land.x).toBeLessThan(-2);
    expect(besideTree(tree, 0, open, () => false).land.x).toBeGreaterThan(4);
    const shade = { ...open, lies: ({ x }: Point) => x < -4 };
    expect(besideTree(tree, 0, shade, () => true).land.x).toBeLessThan(-4);
    expect(besideTree(tree, 0, { ...open, lies: () => false }, () => true)).toBeDefined();
    // Between walls it stays under its own crown.
    for (const walls of [{ fits: () => false }, { open: () => false }]) {
      const { land, length } = besideTree(tree, 0, { ...open, ...walls }, () => true);
      expect([land.x, land.y]).toEqual([0, 0]);
      expect(length).toBeLessThan(tree.radius);
    }
  });
  it('fits its tree, and a palm has a slim frond', () => {
    const long = (radius: number) => boughSize({ radius, seed: 1 }).length;
    expect(long(1)).toBeLessThan(2);
    expect(long(3)).toBeGreaterThan(long(1));
    expect(long(17)).toBe(BOUGH_SPOT.length[1]);
    const frond = boughSize({ radius: 3, seed: 1, palm: true });
    expect(frond.width).toBeLessThan(frond.length / 2);
  });
});

describe('a bough that a visitor shakes loose', () => {
  beforeEach(() => town());

  it('cracks, comes down on the ground beside its tree and withers there', () => {
    step({}, bough(lawn));
    step();
    expect(branches()[0]!.branch).toMatchObject({ fallen: 0, shaken: true, crown: 5 });
    pass(down);
    pass(1);
    const [one] = branches();
    expect(one!.branch).toMatchObject({ fallen: 1, withered: 0 });
    const place = placeOf(one!);
    expect(far(place, lawn)).toBeGreaterThan(5);
    expect(far(place, lawn)).toBeLessThan(12);
    pass(BRANCHES.lies[1] + BRANCHES.left / 2);
    expect(placeOf(branches()[0]!)).toEqual(place);
    // It is in nobody's way: neither a neighbor nor a truck comes for it.
    expect([...world.branches.calls()]).toEqual([]);
    expect(world.outings.idle).toBe(true);
    pass(BRANCHES.left / 2 + 1);
    expect(branches()).toEqual([]);
  });

  it('only creaks at first', () => {
    step({}, bough(lawn, { does: 'creaks' }));
    pass(down);
    expect(branches()).toEqual([]);
  });

  it('is dead wood off a bare tree or a palm', () => {
    step({}, bough(lawn, { palm: true, dry: true }));
    pass(down);
    const { branch } = branches()[0]!;
    expect(branch!.withered).toBe(BRANCHES.shaken.dry);
    expect(branch!.width).toBeLessThan(1);
  });

  it('comes down in a year before today too, and in a wood, but never on a house', () => {
    step({ storms: undefined }, bough(lawn));
    pass(down, { storms: undefined });
    expect(branches()).toHaveLength(1);
    // Between walls there is no room for one.
    const [x, y] = [400, 400];
    const wall = (dx: number, dy: number, w: number, h: number) =>
      [[0, 0], [w, 0], [w, h], [0, h], [0, 0]].map(([a, b]) => ({ x: x + dx + a!, y: y + dy + b! })); // prettier-ignore
    town([], [wall(-14, -14, 28, 10), wall(-14, 4, 28, 10), wall(-14, -4, 10, 8), wall(4, -4, 10, 8)]); // prettier-ignore
    step({}, bough({ x, y }));
    pass(down + 1);
    expect(far(placeOf(branches()[0]!), { x, y })).toBeLessThan(0.1);
  });

  it('waits for whoever is under it, who goes elsewhere', () => {
    // Somebody stands wherever it could fall.
    const around = Array.from({ length: 900 }, (_, i) => {
      const [turn, off] = [i * 2.4, 5.2 + 8 * ((i % 31) / 31)];
      return { x: lawn.x + Math.cos(turn) * off, y: lawn.y + Math.sin(turn) * off };
    });
    let there = true;
    const targets = around.map((place) => {
      const [lng, lat] = tileToLngLat(left, at(place.x, place.y));
      return { owner: {}, agent: { kind: 'person', lng, lat, flap: 0 } };
    });
    const shooed: Gatherer[] = [];
    life.shoo = (g) => void shooed.push(g);
    life.engaged = () => false;
    life.gatherers.push(
      ...around.map((place) => ({ ...at(place.x, place.y), hx: 1, hy: 0 }) as unknown as Gatherer),
    );
    const latest = world.tapSources!.latest.bind(world.tapSources!);
    world.tapSources!.latest = () => (there ? (targets as never) : latest());
    const { branches: falling } = world;
    falling.shaken(bough(lawn));
    const wait = () => falling.step(DT, { ...day, wind: null } as never, 19, undefined);
    for (let s = 0; s < 4; s += DT) wait();
    expect(shooed.length).toBeGreaterThan(3);
    const shown = () => {
      const all: VisibleAgent[] = [];
      falling.show(all, 19, undefined, 10);
      return all;
    };
    expect(shown()).toEqual([]);
    there = false;
    for (let s = 0; s < down; s += DT) wait();
    expect(shown()[0]!.branch!.fallen).toBe(1);
  });

  it('is one of a few that lie about, each on its own ground', () => {
    for (let i = 0; i < 12; i++) step({}, bough(lawn, { seed: i }));
    pass(down);
    const all = branches().map((one) => ({ ...placeOf(one), length: one.branch!.length }));
    expect(all.length).toBeGreaterThan(3);
    expect(all.length).toBeLessThanOrEqual(BRANCHES.shaken.most);
    for (const [i, one] of all.entries())
      for (const other of all.slice(i + 1))
        expect(far(one, other)).toBeGreaterThan((one.length + other.length) / 2 - 0.1);
  });
});

describe('off a tree by the street', () => {
  const tree = { x: 100, y: 212 };
  beforeEach(() => town([tree]));

  it('comes down on the road without any storm, and neighbors drag it off', () => {
    step({}, bough(tree));
    pass(BRANCHES.shaken.hangs + down, {}, () => branches()[0]?.branch!.fallen === 1);
    const { y } = placeOf(branches()[0]!);
    expect(Math.abs(y - STREET)).toBeLessThan(5);
    expect([...world.branches.lying(life)]).toHaveLength(1);
    pass(90, {}, () => !!branches()[0]?.branch!.hauled);
    expect(branches()[0]!.branch!.hauled).toBeGreaterThan(0);
    pass(60, {}, () => ![...world.branches.lying(life)].length);
    expect(placeOf(branches()[0]!).y - STREET).toBeGreaterThan(3.5);
  });

  it('falls beside it where the road stays busy, and in a past year', () => {
    world.narrows.get = () => ({ placed: false }) as never;
    step({}, bough(tree));
    pass(BRANCHES.shaken.hangs + down + 0.5);
    expect(Math.abs(placeOf(branches()[0]!).y - STREET)).toBeGreaterThan(4);
    town([tree]);
    step({ storms: undefined });
    step({ storms: undefined }, bough(tree));
    pass(down, { storms: undefined });
    expect(Math.abs(placeOf(branches()[0]!).y - STREET)).toBeGreaterThan(4);
  });
});
