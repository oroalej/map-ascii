import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import type { VisibleAgent } from '../life/simulate';
import { lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { cityTrees, type TreeTile } from '../species';
import type { Pen } from '../touch/touches';
import { FLIGHT } from './leaf-flight';
import { LEAF_WHIRLS, LeafWhirls } from './leaf-whirls';
import { metersTo, placeAt, sceneOn, tileOn } from './frog-testing';
import type { Wild, WildScene } from './scene';
import { WHIRL } from './whirl-flight';

/** Two streets that cross, 6 m wide, and a third that meets one of them where no tree stands. */
const streets = tileOn({
  lines: [
    { kind: LifeLine.roadMinor, points: [[-100, 0], [0, 0], [45, 0], [100, 0]] }, // prettier-ignore
    { kind: LifeLine.roadMinor, points: [[0, -60], [0, 0], [0, 60]] }, // prettier-ignore
    { kind: LifeLine.roadMinor, points: [[45, 0], [45, 60]] }, // prettier-ignore
  ],
});
streets.life.widths = Float32Array.from([6, 6, 6]);
type Tree = readonly [east: number, south: number, radius: number];
function treesOn(trees: readonly Tree[]): TreeTile {
  const { tile } = streets;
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
/** A breeze from the northeast, so the leaves lie along the south and west curbs. */
const LAY = [-Math.SQRT1_2, Math.SQRT1_2] as const;
const breeze = { from: 45, dir: LAY, strength: 0.7 };
const base = sceneOn(() => 'terrain', {
  tiles: [streets],
  trees: [treesOn([[-8, 8, 2.5]])], // prettier-ignore
  species,
  year: { dry: 1, river: 0, kinds },
  lay: LAY,
  wind: breeze,
  gust: () => 0.5,
});
const FRAME = 1 / 30;
type Told = { clock: number; wild: Wild; marks: Mark[]; whirls: LeafWhirls['whirls'] };
type Mark = { id: number; glyph: string; east: number; south: number; color: number };
function live(
  seconds: number,
  over: Partial<WildScene> | ((clock: number) => Partial<WildScene>) = {},
  whirls = new LeafWhirls(),
  from = 0,
): Told[] {
  const told: Told[] = [];
  for (let i = 0; i <= seconds / FRAME; i++) {
    const clock = from + i * FRAME;
    const scene = { ...base, clock, ...(typeof over === 'function' ? over(clock) : over) };
    const wild = whirls.update(scene);
    const marks: Mark[] = [];
    for (const { id, at, age, draw } of wild.touches ?? []) {
      const [x, y] = metersTo(at);
      const mark: Pen['mark'] = (glyph, across, down, color) =>
        marks.push({
          id,
          glyph,
          color,
          east: x + across * scene.wide,
          south: y + down * scene.tall,
        });
      draw!({ age, wide: scene.wide, tall: scene.tall, night: 0, mark } as Pen);
    }
    told.push({ clock, wild, marks, whirls: whirls['whirls'] });
  }
  return told;
}
const begun = (told: readonly Told[]) =>
  new Set(told.flatMap(({ marks }) => marks.map(({ id }) => id >> 5))).size;
const first = (told: readonly Told[]) => told.findIndex(({ marks }) => marks.length);

it('spins some up at a corner with leaves, and lets them lie again', () => {
  const told = live(60);
  const start = first(told);
  expect(told[start]!.clock).toBeGreaterThan(LEAF_WHIRLS.first[0] - LEAF_WHIRLS.sooner);
  expect(told[start]!.clock).toBeLessThan(LEAF_WHIRLS.first[1] + 0.5);
  // By the tree, not at the corners where nothing lies.
  const { east, south } = told[start]!.marks[0]!;
  expect(Math.hypot(east + 3, south - 3)).toBeLessThan(6);
  const high = Math.max(...told.map(({ marks }) => marks.length));
  expect(high).toBeGreaterThanOrEqual(WHIRL.leaves[0]);
  expect(high).toBeLessThanOrEqual(LEAF_WHIRLS.aloft);
  // Nobody is ever gone from one frame to the next while still up in the light.
  const last = new Map<number, Mark>();
  for (const { marks } of told) {
    for (const [id, mark] of last)
      if (!marks.some((one) => one.id === id)) {
        expect(lightOf(mark.color)).toBeLessThan(45);
        last.delete(id);
      }
    for (const mark of marks) {
      const was = last.get(mark.id);
      if (was) expect(Math.hypot(mark.east - was.east, mark.south - was.south)).toBeLessThan(0.5);
      last.set(mark.id, mark);
    }
  }
});
const lightOf = (color: number) => Math.max(color >> 16, (color >> 8) & 255, color & 255);

it('has one now and then: more of them the harder it blows, and only where a gust is', () => {
  const trees = [treesOn([[-8, 8, 2.5], [8, 8, 2.5], [-8, -8, 2.5]])]; // prettier-ignore
  const calm = begun(live(300, { trees })),
    hard = begun(live(300, { trees, wind: { ...breeze, strength: 1.3 }, gust: () => 0.9 }));
  expect(calm).toBeGreaterThanOrEqual(8);
  expect(calm).toBeLessThanOrEqual(18);
  expect(hard).toBeGreaterThan(calm);
  expect(begun(live(90, { gust: () => 0.05 }))).toBe(0);
  // It begins as one comes by.
  const told = live(60, (clock) => ({ gust: () => (clock > 20 ? 0.6 : 0) }));
  expect(told[first(told)]!.clock).toBeGreaterThan(20);
  expect(told[first(told)]!.clock).toBeLessThan(20.5);
});

it('begins at the edge of the view only if there is no other corner', () => {
  const [west, south] = placeAt(-40, 40),
    [east, north] = placeAt(49, -40);
  /** How far east those begin, m. */
  const corners = (trees: Tree[]) => {
    const told = live(200, { trees: [treesOn(trees)], bounds: [west, south, east, north] });
    return new Set(
      told.flatMap(({ whirls }) => whirls.map(({ corner }) => Math.round(metersTo(corner.at)[0]))),
    );
  };
  const [inner, edge] = [[-8, 8, 2.5], [37, 8, 2.5]] as const; // prettier-ignore
  expect(Math.max(...corners([inner, edge]))).toBeLessThan(5);
  expect(Math.min(...corners([edge]))).toBeGreaterThan(40);
});

it('never has more than two at a time', () => {
  const trees = [treesOn([[-8, 8, 2.5], [8, 8, 2.5], [-8, -8, 2.5], [8, -8, 2.5], [38, 8, 2.5], [52, 8, 2.5]])]; // prettier-ignore
  const storm = { trees, wind: { ...breeze, strength: 1.4 }, gust: () => 1.3 };
  let [most, leaves] = [0, 0];
  for (const { whirls, marks } of live(200, storm)) {
    most = Math.max(most, whirls.length);
    leaves = Math.max(leaves, marks.length);
  }
  expect(most).toBe(2);
  expect(leaves).toBeLessThanOrEqual(2 * LEAF_WHIRLS.aloft);
});

it.each<[string, Partial<WildScene>]>([
  ['in the wet months', { year: { dry: 0, river: 0, kinds } }],
  ['while every tree has its leaves', { year: { dry: 1, river: 0, kinds: [{ ...kinds[0]!, leaves: 1 }] } }], // prettier-ignore
  ['on wet streets', { wet: 0.5 }],
  ['in rain', { rain: 0.4 }],
  ['in a calm', { wind: { ...breeze, strength: 0.3 } }],
  ['without a wind', { wind: undefined }],
  ['where quality leaves the leaves out', { lay: undefined }],
  ['where a crowd stands', { crowded: () => true }],
  ['from too far', { wide: 2.3 }],
])('has none %s', (_, over) => {
  expect(live(45, over).every(({ wild }) => !wild.touches && !wild.cues)).toBe(true);
});

it('comes down as rain begins, and everybody lies before they are gone', () => {
  const whirls = new LeafWhirls();
  const usual = live(20);
  const { clock, marks } = live(usual[first(usual)]!.clock + 5, {}, whirls).at(-1)!;
  expect(marks.length).toBeGreaterThan(5);
  const after = live(9, { rain: 1 }, whirls, clock);
  expect(after[0]!.marks.length).toBeGreaterThan(5);
  expect(after.at(-1)!.marks).toEqual([]);
  const down = LEAF_WHIRLS.ends + WHIRL.lands[1] + FLIGHT.lies;
  expect(after.find(({ marks }) => !marks.length)!.clock).toBeLessThan(clock + down + 0.1);
});

const car = (east: number, south: number, over: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [lng, lat] = placeAt(east, south);
  return {
    ...{ kind: 'vehicle', vehicle: 'car', lng, lat, flap: 0, inspectionId: 7, ahead: placeAt(east + 1, south) }, // prettier-ignore
    ...over,
  };
};
it('is torn apart by a vehicle that drives through it, and by nobody who stands there', () => {
  const once = (clock: number) => ({ gust: () => (clock < 10 ? 0.6 : 0) });
  const usual = live(12, once);
  const start = usual[first(usual)]!.clock;
  /** What becomes of one that a car goes through 5 s after it began, from west to east. */
  const drive = (pace: number, over: Partial<VisibleAgent> = {}) => {
    const whirls = new LeafWhirls();
    live(start + 5, once, whirls);
    const [east, south] = whirls['whirls'][0]!.whirl.middle(5);
    const from = start + 5 + FRAME;
    const cars = (clock: number) => [car(east - 6 + pace * (clock - from), south, over)];
    return live(6, (clock) => ({ ...once(clock), agents: cars(clock) }), whirls, from);
  };
  const told = drive(8);
  expect(told[0]!.marks.length).toBeGreaterThan(5);
  // Up to its sides, and down within two seconds or so.
  const wide = (marks: readonly Mark[]) =>
    Math.max(...marks.map(({ south }) => south)) - Math.min(...marks.map(({ south }) => south));
  expect(wide(told[45]!.marks)).toBeGreaterThan(wide(told[0]!.marks));
  expect(told.at(-1)!.marks).toEqual([]);
  expect(told.some(({ wild }) => wild.cues?.some(({ kind }) => kind === 'scatter'))).toBe(true);
  expect(drive(0).at(-1)!.marks.length).toBeGreaterThan(4);
  expect(drive(8, { parked: true }).at(-1)!.marks.length).toBeGreaterThan(4);
});

it('begins none where somebody drives by', () => {
  expect(begun(live(30, { agents: [car(-4, 1)] }))).toBe(0);
  expect(begun(live(30, { agents: [car(-30, 1)] }))).toBeGreaterThan(0);
});

it('is noticed by one who walks by, who has nothing else on their mind', () => {
  const person = (east: number, id: number, over = {}) => car(east, 4, { kind: 'person', vehicle: undefined, inspectionId: id, ...over }); // prettier-ignore
  const agents = [person(40, 1), person(-5, 2), person(-7, 3), person(-4, 4, { speech: {} })];
  const told = live(120, { agents });
  const moved = told.flatMap(({ wild }) => [...(wild.changed ?? [])]);
  expect(moved.length).toBeGreaterThan(20);
  expect(new Set(moved.map(([i]) => i)).has(0)).toBe(false);
  expect(new Set(moved.map(([i]) => i)).has(3)).toBe(false);
  for (const { wild } of told) expect(wild.changed?.size ?? 0).toBeLessThanOrEqual(2);
  for (const [, { emoji }] of moved) expect(emoji).toMatchObject({ mood: 'windy' });
});

it('rustles a little, and answers the visitor’s own gust', () => {
  const cues = live(120).flatMap(({ wild }) => wild.cues ?? []);
  expect(cues.length).toBeGreaterThan(2);
  expect(cues.length).toBeLessThan(25);
  expect(cues.every(({ kind }) => kind === 'rustle')).toBe(true);
  const front = { lngLat: placeAt(-4, 4), dir: [1, 0], strength: 1, radiusM: 12, roll: 3 } as const;
  const told = live(20, (clock) => ({ gust: () => 0, ...(clock > 12 && clock < 14 && { front }) }));
  expect(begun(told)).toBe(1);
  expect(told[first(told)]!.clock).toBeCloseTo(12, 0);
});

it('looks at no street and no tree out of season', () => {
  const never = () => {
    throw new Error('looked');
  };
  const tiles = [{ ...streets, life: new Proxy(streets.life, { get: never }) }];
  expect(() => live(1, { tiles, year: { dry: 0, river: 0, kinds } })).not.toThrow();
  expect(() => live(1, { tiles, wind: { ...breeze, strength: 0.2 } })).not.toThrow();
});
