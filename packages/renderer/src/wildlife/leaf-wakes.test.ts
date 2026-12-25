import { expect, it } from 'vitest';
import type { GridPlacement } from '../grid';
import { DRIFTS, type WakePoint } from '../life/drifts';
import { LifeLine } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { cityTrees, type TreeTile } from '../species';
import type { LiveTouch } from '../touch/touches';
import { curbsBy, litterAt } from './drift-curbs';
import { metersTo, placeAt, sceneOn, tileOn } from './frog-testing';
import { FLIGHT, flightOf, flownAt, type Leaf } from './leaf-flight';
import { LEAF_WAKES, LeafWakes } from './leaf-wakes';
import type { WildScene } from './scene';

/** A street from west to east, 6 m wide, and one that comes in from the south at 40 m. */
const HALF = 3;
const street = tileOn({
  lines: [
    { kind: LifeLine.roadMinor, points: [[-100, 0], [100, 0]] }, // prettier-ignore
    { kind: LifeLine.roadMinor, points: [[40, 0], [40, 60]] }, // prettier-ignore
  ],
});
street.life.widths = Float32Array.from([2 * HALF, 2 * HALF]);

type Tree = readonly [east: number, south: number, radius: number];
/** Trees of the one kind there is. */
function treesOn(trees: readonly Tree[]): TreeTile {
  const { tile } = street;
  const records = trees.flatMap(([east, south, radius]) => {
    const { x, y } = lngLatToTile(tile, ...placeAt(east, south));
    return [x, y, radius / metersPerUnit(tile), 8, 512 << 14, 0];
  });
  return { tile, mesh: { trees: { records: Float32Array.from(records) } } };
}
const species = cityTrees({
  mix: { dome: 1 },
  kinds: [{ name: 'Narra', look: 'dome', share: 1, leaves: Array<number>(12).fill(1) }],
} as Parameters<typeof cityTrees>[0]);
const kinds = [{ flowers: 0, leaves: 0.3, turning: 0, lately: 1, before: 1 }];
/** The wind blows from the north, so the leaves lie along the south curb. */
const SOUTH = [0, 1] as const;
const base = sceneOn(() => 'terrain', {
  tiles: [street],
  trees: [treesOn([[0, 6, 2.5]])],
  species,
  year: { dry: 1, river: 0, kinds },
  lay: SOUTH,
});
const scene = (over: Partial<WildScene> = {}): WildScene => ({ ...base, ...over });

const car = (east: number, over: Partial<VisibleAgent> = {}, south = HALF / 2): VisibleAgent => {
  const [lng, lat] = placeAt(east, south);
  return {
    ...{ kind: 'vehicle', vehicle: 'car', lng, lat, flap: 0, inspectionId: 7 },
    ahead: placeAt(east + 1, south),
    ...over,
  };
};
const FRAME = 1 / 30;
type Seen = { clock: number; touches: readonly LiveTouch[]; cues: number; points: WakePoint[] };
/** Cells of a meter, with `HERE` in the middle. */
const grid = { toCell: (lng: number, lat: number) => metersTo([lng, lat]) } as GridPlacement;
/** A car that goes east through all of it, so many m/s. */
function drive(
  pace: number,
  { over = {}, of = {}, seconds = 60 / pace, wakes = new LeafWakes(), from = 0 }: { over?: Partial<WildScene>; of?: Partial<VisibleAgent>; seconds?: number; wakes?: LeafWakes; from?: number } = {}, // prettier-ignore
) {
  const seen: Seen[] = [];
  for (let i = 0; i <= seconds / FRAME; i++) {
    const clock = from + i * FRAME;
    const wild = wakes.update(scene({ clock, agents: [car(-30 + pace * i * FRAME, of)], ...over }));
    seen.push({
      clock,
      touches: (wild.touches ?? []).map((leaf) => ({ ...leaf })),
      cues: wild.cues?.length ?? 0,
      points: [...wakes.project(grid)],
    });
  }
  return { seen, wakes };
}
const leavesOf = ({ seen }: ReturnType<typeof drive>) =>
  new Set(seen.flatMap(({ touches }) => touches.map(({ id }) => id))).size;

it('finds the curbs on either side of a vehicle, and none where a street comes in', () => {
  const at = (east: number, south: number, most = 9) =>
    curbsBy([street], placeAt(east, south), [1, 0], most).map(({ out, off }) => [
      Math.round(out[1]),
      Number(off.toFixed(1)),
    ]);
  expect(at(0, 1)).toEqual([[1, 2], [-1, 4]]); // prettier-ignore
  expect(at(0, 1, 3)).toEqual([[1, 2]]);
  // The other way round, the right is the north.
  expect(curbsBy([street], placeAt(0, 1), [-1, 0], 9).map(({ out }) => Math.round(out[1]))).toEqual(
    [-1, 1],
  );
  expect(at(40, 1)).toEqual([[-1, 4]]);
  // Off the street, or across it, there is no curb to follow.
  expect(at(0, 9)).toEqual([]);
  expect(curbsBy([street], placeAt(0, 1), [0, 1], 9)).toEqual([]);
});

it('knows how many leaves lie at a curb: by the tree, how far that is, and the wind', () => {
  const lies = (east: number, south = HALF, over: Partial<WildScene> = {}) =>
    litterAt(scene(over), placeAt(east, south), [0, Math.sign(south)]).lies;
  expect(lies(0)).toBeGreaterThan(0.8);
  expect(lies(9)).toBeLessThan(lies(0));
  expect(lies(30)).toBe(0);
  // The wind blows away from the north curb, and carries them south.
  expect(lies(0, -HALF)).toBeLessThan(0.5 * lies(0));
  expect(lies(0, HALF, { year: { dry: 0, river: 0, kinds } })).toBe(0);
  expect(lies(0, HALF, { year: { dry: 1, river: 0, kinds: [{ ...kinds[0]!, leaves: 1 }] } })).toBe(
    0,
  );
  // A crown with leaves hides those right under it.
  const full = { year: { dry: 1, river: 0, kinds: [{ ...kinds[0]!, leaves: 0.7 }] } };
  const { hidden } = litterAt(scene(full), placeAt(0, 5), [0, 1]);
  expect(hidden).toBe(true);
  expect(litterAt(scene(), placeAt(0, 5), [0, 1]).hidden).toBe(false);
});

it('stirs leaves up behind a vehicle that is fast enough, by where it was before', () => {
  const fast = drive(8);
  expect(leavesOf(fast)).toBeGreaterThan(5);
  // It is heard as the first of them fly up.
  expect(fast.seen.filter(({ cues }) => cues)).toHaveLength(1);
  expect(leavesOf(drive(5))).toBeGreaterThan(2);
  expect(leavesOf(drive(2.5))).toBe(0);
  // `speed` says nothing: on dry streets nobody has one (life/simulate.ts).
  expect(leavesOf(drive(2.5, { of: { speed: 9 } }))).toBe(0);
  expect(leavesOf(drive(8, { of: { parked: true } }))).toBe(0);
  // Whoever cannot be told from another is not followed.
  expect(leavesOf(drive(8, { of: { inspectionId: undefined } }))).toBe(0);
  expect(leavesOf(drive(5, { of: { vehicle: 'bicycle' } }))).toBe(0);
  // More for a truck than for a motorcycle.
  expect(leavesOf(drive(8, { of: { vehicle: 'truck' } }))).toBeGreaterThan(
    leavesOf(drive(8, { of: { vehicle: 'motorcycle' } })),
  );
  // Only behind it, and never far from the curb.
  for (const { clock, touches } of fast.seen)
    for (const { at, age } of touches) {
      const [east, south] = metersTo(at);
      expect(south).toBeGreaterThan(HALF - DRIFTS.band);
      expect(south).toBeLessThan(HALF);
      expect(east).toBeLessThan(-30 + 8 * (clock - age) - 2.2 + 1);
    }
});

it('leaves a place each step of its way, once its tail is there', () => {
  const { seen } = drive(8, { seconds: 7 });
  const ages = new Map<string, number[]>();
  for (const { points } of seen)
    for (const [x, y, age, reach] of points) {
      expect(y).toBeCloseTo(HALF - 0.4 * DRIFTS.band, 1);
      expect(reach).toBeGreaterThan(1.3);
      expect(reach).toBeLessThan(3);
      const key = x.toFixed(2);
      ages.set(key, [...(ages.get(key) ?? []), age]);
    }
  const places = [...ages.keys()].map(Number).sort((a, b) => a - b);
  expect(places.length).toBeGreaterThan(3);
  for (let i = 1; i < places.length; i++) {
    expect(places[i]! - places[i - 1]!).toBeGreaterThan(LEAF_WAKES.step - 0.01);
    expect(places[i]! - places[i - 1]!).toBeLessThan(LEAF_WAKES.step + 0.5);
  }
  for (const age of ages.values()) {
    expect(age[0]).toBeLessThan(2 * FRAME);
    for (let i = 1; i < age.length; i++) expect(age[i]! - age[i - 1]!).toBeCloseTo(FRAME, 5);
  }
});

it('has no more places than the shader takes, and forgets them once leaves lie there again', () => {
  const trees = [treesOn(Array.from({ length: 24 }, (_, i) => [-92 + 8 * i, 6, 2.5]))];
  const wakes = new LeafWakes();
  let most = 0;
  // Two of them, one after the other, along a street full of leaves.
  for (let i = 0; i <= 14 / FRAME; i++) {
    const clock = i * FRAME;
    const agents = [0, 40].map((behind, n) => car(-60 + 9 * clock - behind, { inspectionId: n }));
    wakes.update(scene({ clock, agents, trees }));
    const points = wakes.project(grid);
    most = Math.max(most, points.length);
    // Where the second has been as well, the shader has it once.
    if (i % 30 === 0) {
      const old = points.filter(([, , age]) => age > LEAF_WAKES.opens);
      for (const [i, [x]] of old.entries())
        for (const [other] of old.slice(0, i))
          expect(Math.abs(x - other)).toBeGreaterThan(LEAF_WAKES.same - 0.01);
    }
  }
  expect(most).toBeGreaterThan(LEAF_WAKES.easy);
  expect(most).toBeLessThanOrEqual(DRIFTS.wakes);
  const from = 14 + FRAME;
  for (let i = 0; i <= DRIFTS.settles; i++) wakes.update(scene({ clock: from + i * 0.99 }));
  wakes.update(scene({ clock: from + DRIFTS.settles + 0.5 }));
  expect(wakes.project(grid)).toEqual([]);
});

it.each<[string, Partial<WildScene>]>([
  ['out of season', { year: { dry: 0, river: 0, kinds } }],
  ['while every tree has its leaves', { year: { dry: 1, river: 0, kinds: [{ ...kinds[0]!, leaves: 1 }] } }], // prettier-ignore
  ['on wet streets', { wet: 0.5 }],
  ['where quality leaves them out', { lay: undefined }],
  ['without trees', { trees: [] }],
  ['from too far', { wide: 1.7 }],
])('leaves everything as it is %s', (_, over) => {
  const { seen } = drive(8, { over });
  expect(seen.every(({ touches, points }) => !touches.length && !points.length)).toBe(true);
});

it('looks at no street and no tree while nobody drives by', () => {
  const never = () => {
    throw new Error('looked');
  };
  const tiles = [{ ...street, life: new Proxy(street.life, { get: never }) }];
  const trees = [{ tile: street.tile, mesh: { get trees() { return never(); } } }] as unknown as TreeTile[]; // prettier-ignore
  const wakes = new LeafWakes();
  for (let i = 0; i < 90; i++)
    wakes.update(scene({ clock: i * FRAME, tiles, trees, agents: [car(0), car(9, { inspectionId: 8 })] })); // prettier-ignore
  expect(wakes.project(grid)).toEqual([]);
});

it('is never a swarm, and is heard only now and then', () => {
  const trees = [treesOn(Array.from({ length: 24 }, (_, i) => [-92 + 8 * i, 6, 2.5]))];
  const wakes = new LeafWakes();
  let [most, cues] = [0, 0];
  for (let i = 0; i <= 10 / FRAME; i++) {
    const clock = i * FRAME;
    const agents = [0, 1, 2, 3, 4].map((n) =>
      car(-90 + 11 * clock + 13 * n, { inspectionId: n, vehicle: 'truck' }),
    );
    const wild = wakes.update(scene({ clock, agents, trees, wide: 0.3 }));
    const aloft = (wild.touches ?? []).filter(
      (leaf) => leaf.age < (leaf as unknown as { flight: { seconds: number } }).flight.seconds,
    );
    most = Math.max(most, aloft.length);
    cues += wild.cues?.length ?? 0;
  }
  expect(most).toBeGreaterThan(20);
  expect(most).toBeLessThanOrEqual(LEAF_WAKES.aloft);
  expect(cues).toBeGreaterThan(0);
  expect(cues).toBeLessThanOrEqual(3);
});

it('leaves no gap in the trail of a bus, however long the leaves go on', () => {
  const trees = [treesOn(Array.from({ length: 24 }, (_, i) => [-92 + 8 * i, 6, 2.5]))];
  const born = drive(9, { over: { trees, wide: 0.3 }, of: { vehicle: 'bus' } })
    .seen.flatMap(({ touches }) => touches.map((leaf) => (leaf as unknown as Leaf).born))
    .sort((a, b) => a - b);
  expect(born.length).toBeGreaterThan(0);
  const pauses = born.slice(1).map((at, i) => at - born[i]!);
  expect(Math.max(...pauses)).toBeLessThan((0.8 * LEAF_WAKES.step) / 9);
});

it('flies in one bend, from where it lay to not far from there', () => {
  let farthest = 0;
  for (let n = 0; n < 300; n++) {
    const dice = (tag: number) => (n * 0.754877 + tag * 0.569841) % 1;
    const flight = flightOf(dice, { way: [1, 0], out: [0, 1], lay: [-0.7, 0.7], stirred: dice(1) });
    expect(flight.seconds).toBeGreaterThanOrEqual(FLIGHT.seconds[0]);
    expect(flight.seconds).toBeLessThanOrEqual(FLIGHT.seconds[1]);
    expect(Math.hypot(...flownAt(flight, 0))).toBeCloseTo(0, 6);
    let last = flownAt(flight, 0),
      fast = 0;
    for (let t = FRAME; t < flight.seconds + 0.2; t += FRAME) {
      const at = flownAt(flight, t);
      const pace = Math.hypot(at[0] - last[0], at[1] - last[1]) / FRAME;
      // It neither jumps nor stops dead.
      expect(pace).toBeLessThan(5.5);
      expect(Math.abs(pace - fast) / FRAME).toBeLessThan(60);
      expect(Math.hypot(...at)).toBeLessThan(FLIGHT.most);
      [last, fast] = [at, pace];
    }
    expect(fast).toBe(0);
    farthest = Math.max(farthest, Math.hypot(...last));
  }
  expect(farthest).toBeGreaterThan(1.8);
});

it('shows one character that turns ever slower, and dims as it lies', () => {
  const { seen } = drive(8, { over: { wide: 0.5 } });
  const all = seen.flatMap(({ touches }) => touches);
  const first = all.find(({ id }) => id === all[0]!.id)!;
  expect(first).toMatchObject({ layer: 'ground', under: true, glides: true, seconds: Infinity });
  const marks: [string, number][] = [];
  for (let age = 0; age < 4; age += FRAME)
    first.draw!({
      ...{ age, wide: 0.5, tall: 0.8, night: 0 },
      mark: (glyph, _x, _y, color) => marks.push([glyph, color]),
      bird: () => undefined,
      art: () => undefined,
    });
  const kept: number[] = [];
  for (const [i, [glyph]] of marks.entries())
    if (i && glyph === marks[i - 1]![0]) kept[kept.length - 1]!++;
    else kept.push(1);
  // No face is gone before anyone has seen it.
  expect(Math.min(...kept)).toBeGreaterThanOrEqual(2);
  expect(kept.length).toBeGreaterThan(4);
  expect(marks.at(-1)![1]).toBeLessThan(marks[20]![1]);
});
