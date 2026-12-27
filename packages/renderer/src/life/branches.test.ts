import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import type { TreeRecord } from '../raster/tree-records';
import { BRANCHES, type BranchWorld } from './branches';
import { reachAcross, roadTreeOf, SPOT, spotFor, type SpotGround } from './branch-spots';
import { LifeBuilder, LifeLine } from './geometry';
import type { MomentOptions } from './moments-host';
import type { Narrow, NarrowState } from './narrows';
import type { Point } from './occupancy';
import type { Outing, Outings, OutingState } from './outings';
import type { LngLatBounds } from './procession';
import { LifeWorld, type LifeEnv, type Mover, type TileLife, type VisibleAgent } from './simulate';
import { Bubbles, STORM_LINES } from './testing/bubbles';
import { left } from './testing/continuity';

const pm = 1 / metersPerUnit(left);
/** A street that runs east, 8 m wide; the trees stand south of it, and so do the houses, m. */
const STREET = 200;
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
/** The weakest tree and the strongest of a few seeds, and where they hold on to their branches. */
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const tree = (x: number, y = 212, seed = 1, radius = 5): TreeRecord => [
  ...[x * pm, y * pm, radius * pm, 9, seed, 0],
] as unknown as TreeRecord; // prettier-ignore

let world: LifeWorld;
let life: TileLife;
let narrows: readonly Narrow[];
let placed: boolean;
let recall: MockInstance<Outings['recall']>;
/** Whoever was sent out, and how they are doing. */
let sent: (Outing & { state: OutingState })[];
/** Nobody sent out gets any further than this. */
let stuck: OutingState['state'] | undefined;

function town(
  trees: readonly TreeRecord[],
  houses: readonly number[] = [60, 100, 140, 300],
  speech?: MomentOptions,
) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
  for (const x of houses) {
    const ring = [at(x, 222), at(x + 9, 222), at(x + 9, 230), at(x, 230), at(x, 222)];
    b.area('blocked', [ring], false);
  }
  b.placeRoadTrees(trees, 1 / pm);
  world = new LifeWorld(undefined, undefined, speech, true);
  world.sync([{ key: 'town', tile: left, life: b.finish() }]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
  sent = [];
  stuck = undefined;
  const { outings } = world,
    send = outings.send.bind(outings);
  recall = vi.spyOn(outings, 'recall');
  vi.spyOn(outings, 'send').mockImplementation((outing) => {
    const state = send(outing);
    if (stuck) Object.assign(state, { state: stuck });
    sent.push({ ...outing, state: stuck ? { ...state } : state });
    return sent.at(-1)!.state;
  });
  narrows = [];
  placed = true;
  Object.assign(world.narrows, {
    set: (owner: string, all: readonly Narrow[]) => owner === 'storm' && (narrows = all),
    get: (id: string) =>
      narrows.some((one) => one.id === id) ? ({ placed } as NarrowState) : undefined,
  });
}

type Wind = { gust: number; strength?: number; dir?: [number, number]; own?: boolean } & Pick<
  LifeEnv,
  'windPreset' | 'storms'
>;
const DT = 0.1;
/** A step of the wind that breaks branches: it blows north, over the street. */
function step({ gust, strength = 1.6, dir = [0.3, -0.95], own, ...storm }: Wind, dt = DT) {
  const weather = { rain: 1, minutes: 600, windPreset: 'storm', storms: true, ...storm } as const;
  const stir = { lngLat: [0, 0], dir: [1, 0], strength: 1, radiusM: 5 } as never;
  world.step(dt, () => gust, 19, undefined, { dir, strength }, weather, 0.5, 1.6, 0.5, undefined, undefined, own ? stir : undefined); // prettier-ignore
}
const branches = (): VisibleAgent[] => see().filter(({ prop }) => prop === 'branch');
/** What there is to be seen, all over or within some bounds. */
const see = (bounds?: LngLatBounds) => world.visible(19, 1, tileToLngLat(left, at(300, 300)), undefined, bounds); // prettier-ignore
/** Steps for so many s, or until something is so; returns for how long. */
function blow(seconds: number, wind: Wind = { gust: 2 }, until: () => boolean = () => false) {
  let passed = 0;
  while (passed < seconds && !until()) {
    step(wind);
    passed += DT;
  }
  return passed;
}
const still: Wind = { gust: 0, strength: 0.3, windPreset: 'breeze' };
const placeOf = ({ lng, lat }: Pick<VisibleAgent, 'lng' | 'lat'>): Point => {
  const { x, y } = lngLatToTile(left, lng, lat);
  return { x: x / pm, y: y / pm };
};
const headingOf = (one: VisibleAgent) => {
  const [a, b] = [placeOf(one), placeOf({ lng: one.ahead![0], lat: one.ahead![1] })];
  return { x: b.x - a.x, y: b.y - a.y };
};

describe('which tree drops one', () => {
  beforeEach(() => town(SEEDS.map((seed) => tree(20 + 14 * seed, 212, seed))));

  it('takes a wind strong enough, and for a while', () => {
    blow(40, { gust: 0.9, strength: 1.6 });
    expect(narrows).toHaveLength(0);
    blow(60, { gust: 2, strength: 1 });
    expect(narrows).toHaveLength(0);
    // It has blown for 40 s already, but the lull after it was longer.
    expect(blow(60, { gust: 2 }, () => narrows.length > 0)).toBeCloseTo(BRANCHES.first, 0);
  });

  it('is only in a storm, in the city of today', () => {
    // A gusty day breathes, too, and is nearly as strong at times.
    blow(60, { gust: 1.3, strength: 1.3, windPreset: 'gusty' });
    blow(60, { gust: 2, storms: undefined });
    expect(narrows).toHaveLength(0);
    blow(60, { gust: 2 }, () => narrows.length > 0);
    expect(narrows).toHaveLength(1);
    // What is there already doesn't go with the storm, but with the day.
    step(still);
    expect(narrows).toHaveLength(1);
    step({ gust: 2, storms: undefined });
    expect(narrows).toHaveLength(0);
  });

  it('is not up to the visitor', () => {
    blow(40, { gust: 2, own: true });
    expect(narrows).toHaveLength(0);
  });

  it('is a few at a time, and one after the other', () => {
    const since: number[] = [];
    for (let s = 0; s < 120; s += DT) {
      const before = narrows.length;
      step({ gust: 2 });
      if (narrows.length > before) since.push(s);
      expect(narrows.length).toBeLessThanOrEqual(BRANCHES.most);
    }
    expect(since).toHaveLength(BRANCHES.most);
    expect(since[1]! - since[0]!).toBeGreaterThan(BRANCHES.apart - 1);
    expect(since[2]! - since[1]!).toBeGreaterThan(BRANCHES.apart - 1);
  });

  it('holds on in a gust that only breaks the weaker ones', () => {
    const breaks = (gust: number) =>
      SEEDS.slice(0, 16).filter((seed) => {
        town([tree(100, 212, seed)]);
        return blow(20, { gust }, () => narrows.length > 0) < 19;
      });
    const [weak, weakest] = [breaks(1.3), breaks(1.1)];
    expect(weak.length).toBeLessThan(16);
    expect(weakest.length).toBeLessThan(weak.length);
    expect(weak).toEqual(expect.arrayContaining(weakest));
  });
});

describe('where it lands', () => {
  const free: SpotGround = {
    ...{ quiet: () => true, passes: () => true, lies: () => true },
    ...{ fits: () => true, open: () => true, walks: () => true },
  };
  const one = (over: Partial<ReturnType<typeof roadTreeOf>> = {}) => ({
    ...{ at: { x: 100, y: 212 }, radius: 5, seed: 7, half: 4 },
    ...{ street: { x: 100, y: 200 }, heading: { x: 1, y: 0 } },
    ...over,
  });
  const north = { x: 0.3, y: -0.95 };

  it('is on the half of the street by its tree, partly over the lane, and down the wind', () => {
    for (const seed of SEEDS)
      for (const half of [2.5, 3, 4, 6]) {
        const spot = spotFor(one({ seed, half }), north, free)!;
        const { land, length, width, across, rest } = spot;
        expect(length).toBeGreaterThanOrEqual(SPOT.length[0]);
        expect(length).toBeLessThanOrEqual(SPOT.length[1]);
        expect(width).toBeLessThanOrEqual(SPOT.width[1]);
        const right = land.y - 200;
        expect(right).toBeGreaterThan(0);
        // Enough of the street stays free beside it, and enough of it is not.
        expect(half + across[0]).toBeGreaterThanOrEqual(SPOT.free - 1e-9);
        expect(half - across[0]).toBeGreaterThanOrEqual(SPOT.covers - 1e-9);
        expect(right - across[0]).toBeCloseTo(reachAcross(length, width, Math.asin(-land.hy)));
        // Its twigs point down the wind, and over the street; its butt is by the tree.
        expect(land.hx).toBeGreaterThan(0.8);
        expect(land.hy).toBeLessThan(0);
        expect(rest.y - 0.3 * width).toBeGreaterThan(200 + half);
        expect(rest.x).toBeLessThan(land.x);
      }
    const west = spotFor(one(), { x: -0.3, y: -0.95 }, free)!;
    expect([Math.sign(west.land.hx), Math.sign(west.land.hy)]).toEqual([-1, -1]);
    expect(west.rest.x).toBeGreaterThan(west.land.x);
    // The other way round, and turned: it is the same street.
    const turned = spotFor(one({ heading: { x: 0, y: 1 }, at: { x: 88, y: 200 } }), { x: 0.95, y: 0.3 }, free)!; // prettier-ignore
    expect(turned.land.x).toBeLessThan(100);
    expect(turned.land.hy).toBeGreaterThan(0.8);
    expect(turned.land.hx).toBeGreaterThan(0);
  });

  it('is beside its crown, but for as far as the wind carries it', () => {
    let some = 0;
    for (let turn = 0; turn < 16; turn++)
      for (const room of [0, 3, 6, 10]) {
        const wind = { x: Math.cos((turn * Math.PI) / 8), y: Math.sin((turn * Math.PI) / 8) };
        const tree = one({ at: { x: 100, y: 208 }, radius: 4 });
        const lies: SpotGround['lies'] = ({ x }, beside) => beside || Math.abs(x - 100) >= room;
        const spot = spotFor(tree, wind, { ...free, lies });
        if (!spot) continue;
        some++;
        const { x, y } = { x: spot.land.x - 100, y: spot.land.y - 208 };
        const [far, blown] = [Math.hypot(x, y) - 4, x * wind.x + y * wind.y];
        expect(blown).toBeGreaterThanOrEqual(0);
        expect(far).toBeLessThanOrEqual(Math.min(spot.length / 2 + blown, SPOT.flies));
      }
    expect(some).toBeGreaterThan(20);
  });

  it('is nowhere if there is no room, on the street or beside it', () => {
    expect(spotFor(one({ half: 2 }), north, free)).toBeUndefined();
    expect(spotFor(one(), north, { ...free, quiet: () => false })).toBeUndefined();
    expect(spotFor(one(), north, { ...free, passes: () => false })).toBeUndefined();
    expect(spotFor(one(), north, { ...free, lies: (_, beside) => beside })).toBeUndefined();
    expect(spotFor(one(), north, { ...free, lies: (_, beside) => !beside })).toBeUndefined();
    expect(spotFor(one(), north, { ...free, open: () => false })).toBeUndefined();
    expect(spotFor(one(), north, { ...free, walks: () => false })).toBeUndefined();
    // Not against the wind, unless it hangs over the street anyway.
    const far = one({ at: { x: 100, y: 214 } });
    expect(spotFor(far, { x: 0, y: 1 }, free)).toBeUndefined();
    const [over, wind] = [
      { x: 100, y: 206 },
      { x: 0.6, y: 0.8 },
    ];
    const { land } = spotFor(one({ at: over }), wind, free)!;
    expect((land.x - over.x) * wind.x + (land.y - over.y) * wind.y).toBeGreaterThan(0);
  });

  it('keeps clear of junctions, crowns, parked cars and walls', () => {
    const b = new LifeBuilder();
    b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
    b.line([at(150, -15), at(150, STREET), at(150, 620)], LifeLine.roadMinor, 6);
    // The last one is behind a house.
    const house = [at(495, 206), at(505, 206), at(505, 210), at(495, 210), at(495, 206)];
    b.area('blocked', [house], false);
    const trees = [tree(147), tree(170), tree(300), tree(309), tree(318), tree(400), tree(500, 211.8, 1, 1.9)]; // prettier-ignore
    b.placeRoadTrees(trees, 1 / pm);
    world = new LifeWorld(undefined, undefined, undefined, true);
    world.sync([{ key: 'town', tile: left, life: b.finish() }]);
    life = world.resident('town')!;
    life.parked.length = 0;
    world.step(DT);
    const { branches: asks } = world as unknown as { branches: { world: BranchWorld } };
    const ground = () => asks.world.ground(life);
    const spots = trees.map((_, i) =>
      spotFor(roadTreeOf(life.geo.roadTrees!, i, life.perMeter), north, ground()),
    );
    expect(spots[0]).toBeUndefined();
    expect(spots[6]).toBeUndefined();
    for (const spot of spots.slice(1, 6)) {
      expect(spot).toBeDefined();
      expect(Math.abs(spot!.land.x - 150)).toBeGreaterThan(SPOT.clear);
      for (const [x, y] of trees) {
        const crown = { x: x / pm, y: y / pm };
        for (const lying of [spot!.land, spot!.rest])
          expect(Math.hypot(lying.x - crown.x, lying.y - crown.y)).toBeGreaterThan(5);
      }
    }
    const { land } = spots[5]!;
    life.parked.push({ ...at(land.x, land.y), hx: 1, hy: 0, vehicle: 'car', paint: 1, line: 0 } as never); // prettier-ignore
    const moved = spotFor(roadTreeOf(life.geo.roadTrees!, 5, life.perMeter), north, ground());
    expect(moved && Math.hypot(moved.land.x - land.x, moved.land.y - land.y)).not.toBe(0);
  });
});

describe('a branch', () => {
  beforeEach(() => town([tree(100)]));
  const storm = { gust: 2 };
  const breaks = () => blow(20, storm, () => narrows.length > 0);

  it('falls once the street is clear, is dragged off by neighbors, and withers', () => {
    placed = false;
    breaks();
    const [narrow] = narrows;
    expect(narrow!.across[1]).toBeGreaterThan(narrow!.across[0] + 1);
    blow(5, still);
    expect(branches()).toHaveLength(0);
    placed = true;
    blow(0.5, still);
    // Its tree shakes first, with the branch still under the crown but for its twigs.
    const [cracks] = branches();
    expect(cracks!.branch!.fallen).toBe(0);
    const { x, y } = placeOf(cracks!);
    expect(Math.hypot(x - 100, y - 212)).toBeLessThan(5);
    blow(BRANCHES.cracks, still);
    const [falling] = branches();
    expect(falling!.branch!.fallen).toBeGreaterThan(0);
    expect(falling!.branch!.fallen).toBeLessThan(1);
    blow(BRANCHES.falls, still);
    const lying = branches()[0]!;
    expect(lying.branch).toMatchObject({ fallen: 1, withered: 0 });
    const from = placeOf(lying);
    expect(from.y - STREET).toBeGreaterThan(0);
    expect(from.y - STREET).toBeLessThan(5);

    // It lies still until they come, a while later, and take hold of its butt.
    const waited = blow(30, still, () => sent.length > 0);
    expect(waited).toBeGreaterThan(BRANCHES.lies[0] - 1);
    expect(waited).toBeLessThan(BRANCHES.lies[1] + 1);
    const [{ state, looks, who }] = sent as [(typeof sent)[number]];
    expect(who).toBe('crew');
    expect([2, 3]).toContain(looks.length);
    blow(60, still, () => state.stop > 0);
    const held = placeOf(branches()[0]!);
    expect(Math.hypot(held.x - from.x, held.y - from.y)).toBeLessThan(0.1);
    const way = headingOf(branches()[0]!);
    expect((from.x - state.x) * way.x + (from.y - state.y) * way.y).toBeGreaterThan(1.5);

    // They pull it, slowly, and it comes after them; the street is free before they let go.
    let last = from;
    let freed: OutingState | undefined;
    const hauls = new Set<number | undefined>();
    blow(60, still, () => {
      const [one] = branches();
      const now = placeOf(one!);
      if (state.stop < 3) hauls.add(one!.branch!.hauled);
      expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(
        3 * BRANCHES.drag * DT + 0.01,
      );
      last = now;
      if (state.stop < 3) {
        const heading = headingOf(one!);
        const far = Math.hypot(now.x - state.x, now.y - state.y);
        expect(((now.x - state.x) * heading.x + (now.y - state.y) * heading.y) / far).toBeGreaterThan(0.97); // prettier-ignore
        // They walk backwards, and look at it.
        expect((now.x - state.x) * state.hx + (now.y - state.y) * state.hy).toBeGreaterThan(0.6 * far); // prettier-ignore
      }
      if (!narrows.length) freed ??= { ...state };
      return state.stop > 2;
    });
    expect(freed!.stop).toBeLessThan(3);
    // Pull after pull, without a break where they turn along the road.
    expect(hauls.size).toBeGreaterThan(6);
    expect([...hauls]).toEqual(Array.from(hauls, (_, i) => i + 1));
    step(still);
    const rests = branches()[0]!;
    expect(placeOf(rests).y - STREET - 0.3 * rests.branch!.width).toBeGreaterThan(4);
    expect(Math.abs(headingOf(rests).y)).toBeLessThan(0.35);
    expect(rests.branch).not.toHaveProperty('hauled');

    // It lies there and dries, and then there is nothing left of it.
    blow(BRANCHES.withers / 2, still);
    expect(branches()[0]!.branch!.withered).toBeCloseTo(0.5, 0);
    expect(placeOf(branches()[0]!)).toEqual(placeOf(rests));
    expect(state.state).toBe('over');
    blow(BRANCHES.withers / 2 + 1, still);
    expect(branches()).toHaveLength(0);
    expect(recall).not.toHaveBeenCalled();
    // The tree has done with it.
    blow(60, storm);
    expect(narrows).toHaveLength(0);
  });

  it('waits by the roadside for a truck that is on its way, and is soon on its bed', () => {
    const calls = () => [...world.branches.calls()];
    blow(120, { gust: 2 }, () => calls().length > 0);
    const [call] = calls();
    expect(call).toMatchObject({ hauls: 'branches', takes: true });
    world.branches.tell(call!.id, 'comes');
    blow(BRANCHES.withers + 10, still);
    expect(branches()).toHaveLength(1);
    world.branches.tell(call!.id, 'there');
    blow(BRANCHES.lifts + 1, still);
    expect(branches()).toHaveLength(0);
    // Nor does it lie there for ever.
    town([tree(100, 212, 1)]);
    blow(120, { gust: 2 }, () => calls().length > 0);
    world.branches.tell(calls()[0]!.id, 'comes');
    blow(BRANCHES.waits + BRANCHES.withers + 2, still);
    expect(branches()).toHaveLength(0);
  });

  it('comes out of its crown and down in one move, and turns as it goes', () => {
    breaks();
    const poses: { at: Point; heading: Point }[] = [];
    const { cracks, falls, rocks } = BRANCHES;
    blow(cracks + falls + rocks + 1, still, () => {
      for (const one of branches()) poses.push({ at: placeOf(one), heading: headingOf(one) });
      return false;
    });
    expect(poses.length).toBeGreaterThan(20);
    const steps = poses.slice(1).map(({ at, heading }, i) => ({
      far: Math.hypot(at.x - poses[i]!.at.x, at.y - poses[i]!.at.y),
      turn: Math.hypot(heading.x - poses[i]!.heading.x, heading.y - poses[i]!.heading.y),
    }));
    for (const { far, turn } of steps) {
      expect(far).toBeLessThan(12 * DT);
      expect(turn).toBeLessThan(5 * DT);
    }
    // It starts and ends slowly, and has come to rest.
    expect(steps[0]!.far).toBeLessThan(0.1);
    expect(steps.slice(-3).every(({ far, turn }) => far + turn < 1e-6)).toBe(true);
  });

  it('hangs by a strip before it falls, and slides to a stop where it lands', () => {
    breaks();
    const dt = 1 / 30;
    const { cracks, falls, rocks } = BRANCHES;
    const poses: { at: Point; fallen: number }[] = [];
    for (let s = 0; s < cracks + falls + rocks + 1; s += dt) {
      step(still, dt);
      for (const one of branches()) poses.push({ at: placeOf(one), fallen: one.branch!.fallen });
    }
    const pace = poses.slice(1).map(({ at }, i) => Math.hypot(at.x - poses[i]!.at.x, at.y - poses[i]!.at.y) / dt); // prettier-ignore
    // It never stops or sets off at once, and has all but stopped just before it breaks off.
    for (const [i, v] of pace.slice(1).entries()) expect(Math.abs(v - pace[i]!)).toBeLessThan(1.6);
    const off = poses.findIndex(({ fallen }) => fallen > 0);
    expect(Math.max(...pace.slice(0, off))).toBeGreaterThan(1.5);
    expect(pace[off - 2]).toBeLessThan(0.5);
    const lands = poses.findIndex(({ fallen }) => fallen === 1);
    const slid = Math.hypot(poses.at(-1)!.at.x - poses[lands]!.at.x, poses.at(-1)!.at.y - poses[lands]!.at.y); // prettier-ignore
    expect(slid).toBeGreaterThan(0.3);
    expect(slid).toBeLessThan(0.6);
  });

  it('comes to nothing while the street under it is never clear', () => {
    placed = false;
    breaks();
    blow(BRANCHES.hangs + 1, still);
    expect(narrows).toHaveLength(0);
    expect(branches()).toHaveLength(0);
    // The tree still has it, and may lose it another time.
    placed = true;
    const { none, dropped } = BRANCHES.again;
    const later = blow(dropped, { gust: 2 }, () => branches().length > 0);
    expect(later).toBeGreaterThan(none - 1);
    expect(later).toBeLessThan(none + 20);
  });

  it('falls beside nobody, but whoever is not out doesn’t count', () => {
    const someone = (rank: number): Mover => ({
      ...{ kind: 'person', line: 0, from: 0, dir: 1, d: 0, ...at(100, STREET + 2), hx: 1, hy: 0 },
      ...{ speed: 0, paint: 0, lane: 0, pause: 1e6, rank },
    });
    for (const [rank, falls] of [
      [0, false],
      [5, true],
    ] as const) {
      town([tree(100)]);
      breaks();
      const { lng, lat } = ((spot) => ({ lng: spot[0], lat: spot[1] }))(narrows[0]!.at);
      const near = lngLatToTile(left, lng, lat);
      see();
      life.movers.push({ ...someone(rank), x: near.x, y: near.y });
      blow(3, still);
      expect([rank, branches().length > 0]).toEqual([rank, falls]);
    }
  });

  it.each([
    ['they find no way', () => void (stuck = 'lost')],
    ['nobody lives there', () => town([tree(100)], [])],
  ])('withers where it is when %s, and frees the street', (_, given) => {
    given();
    breaks();
    blow(BRANCHES.lies[1] + 5, still);
    const from = placeOf(branches()[0]!);
    expect(narrows).toHaveLength(1);
    blow(BRANCHES.left / 2, still);
    expect(placeOf(branches()[0]!)).toEqual(from);
    expect(branches()[0]!.branch!.withered).toBeGreaterThan(0.3);
    blow(BRANCHES.left / 2 + 1, still);
    expect(branches()).toHaveLength(0);
    expect(narrows).toHaveLength(0);
  });

  it('calls them off when they take forever, and when it goes itself', () => {
    stuck = 'going';
    breaks();
    blow(30, still, () => sent.length > 0);
    blow(BRANCHES.patience + 1, still);
    expect(recall).toHaveBeenCalledExactlyOnceWith(sent[0]!.state);
    expect(branches()).toHaveLength(1);

    town([tree(100)]);
    breaks();
    blow(30, still, () => sent.length > 0);
    world.clearTiles();
    expect(recall).toHaveBeenCalledOnce();
    expect(narrows).toHaveLength(0);
    expect(branches()).toHaveLength(0);
  });

  it('goes when the view leaves it', () => {
    breaks();
    blow(3, still);
    const [west, north] = tileToLngLat(left, at(400, 400)),
      [east, south] = tileToLngLat(left, at(500, 500));
    see([west, south, east, north]);
    step(still);
    expect(narrows).toHaveLength(0);
    expect(branches()).toHaveLength(0);
  });

  it('startles the nearest few as it comes down, and nobody further off', () => {
    const near = [1, 2, 3, 4, 5];
    world.enableTaps();
    breaks();
    const spot = placeOf({ lng: narrows[0]!.at[0], lat: narrows[0]!.at[1] });
    // They stand further along the street than where it comes down.
    life.movers.push(
      ...[...near, 14].map((far, i): Mover => ({
        ...{ kind: 'person', line: 0, from: 0, dir: 1, d: 0, hx: 1, hy: 0, rank: i / 100 },
        ...{ speed: 0, paint: 0, lane: 0, pause: 1e6, ...at(spot.x + 2.5 + far, spot.y) },
      })),
    );
    const scared = vi.spyOn(life, 'requestEmoji');
    blow(10, still, () => (see(), branches().some(({ branch }) => branch!.fallen === 1)));
    const [, most] = BRANCHES.startles;
    expect(
      scared.mock.calls.map(([who, , mood]) => [life.movers.indexOf(who as Mover), mood]),
    ).toEqual(Array.from({ length: most }, (_, i) => [i, 'scared']));
  });

  it.each([
    ['one of them counts off for the first pull', { dialogue: STORM_LINES }, 'pull'],
    ['one of them gets to work on it in a city without the words', {}, 'working'],
  ])('%s, and is content once it is off the street', (_, speech, first) => {
    town([tree(100)], undefined, speech);
    breaks();
    const bubbles = new Bubbles();
    let now = 0;
    blow(90, still, () => (bubbles.look(see(), (now += DT)), sent[0]?.state.state === 'over'));
    const shown = bubbles.all.map(({ shows }) => shows);
    expect(shown.filter((one) => [first, 'thumbs', 'sorry'].includes(one))).toEqual([
      first,
      expect.stringMatching(/^(thumbs|sorry)$/),
    ]);
  });
});
