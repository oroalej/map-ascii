import { expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { signalIdentity, type SignalOffsets } from '../life/signals';
import type { VisibleAgent } from '../life/simulate';
import { footOf, glints, reachOf, shade, shadowOf, treesNear, type Stander } from './flashlight';
import { artStamp, craftStamp } from './stamps';

const grid = { box: [8, 13], offset: [3, 5], base: [100, 200], slots: [120, 60] } as const;
/** The middle of a character, canvas px. */
const middle = (col: number, row: number) => [(col + 0.5) * 8 - 3, (row + 0.5) * 13 - 5] as const;
const light = (col: number, row: number, reach = 230) => ({
  at: middle(col, row),
  reach,
  strength: 1,
  day: [1, 1, 1] as const,
});
const pole: Omit<Stander, 'at'> = { reach: () => 0, long: 0.5 };
/** The characters in the shadow of something at one of them, "col,row" each. */
const shadow = (from: ReturnType<typeof light>, at: readonly [number, number], what = pole) => {
  const cells: [number, number][] = [];
  shade(from, { ...what, at: middle(...at) }, grid, (col, row, count) => {
    for (let i = 0; i < count; i++) cells.push([col + i, row]);
  });
  return cells;
};

it('throws a shadow away from the middle of the light, the longer the farther from it', () => {
  const near = shadow(light(50, 30), [56, 30]);
  const far = shadow(light(50, 30), [64, 30]);
  for (const [[col], cells] of [
    [[56], near],
    [[64], far],
  ] as const)
    // prettier-ignore
    for (const [c, r] of cells) {
      expect(c).toBeGreaterThanOrEqual(col);
      expect(Math.abs(r - 30)).toBeLessThanOrEqual(1);
    }
  expect(far.length).toBeGreaterThan(near.length + 3);
  // Right under it there is none.
  expect(shadow(light(50, 30), [50, 30])).toEqual([]);
});

it('swings round as the light goes round, and has no gaps whichever way it falls', () => {
  for (let turn = 0; turn < 2 * Math.PI; turn += 0.13) {
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    const from = { ...light(60, 30), at: [480 - 110 * dx, 390 - 110 * dy] as const };
    const cells = shadow(from, [60, 30]);
    const [x, y] = middle(60, 30);
    expect(cells.length).toBeGreaterThan(3);
    for (const [c, r] of cells) {
      const [cx, cy] = middle(c, r);
      expect((cx - x) * dx + (cy - y) * dy).toBeGreaterThanOrEqual(-10);
    }
    // Each but the first touches another nearer to whoever throws it.
    const key = new Set(cells.map(String));
    const alone = cells.filter(([c, r]) =>
      [-1, 0, 1].every((i) => [-1, 0, 1].every((k) => (!i && !k) || !key.has(`${c + i},${r + k}`))),
    );
    expect(alone).toEqual([]);
  }
});

it('is as wide as whoever throws it, wider on its way, and ends where the light does', () => {
  const stamp = artStamp([
    ['###', 'ppp'],
    ['###', 'ppp'],
    ['###', 'ppp'],
  ]);
  const cells = shadow(light(50, 30), [66, 30], { reach: reachOf(stamp, [8, 13]), long: 0.9 });
  const rows = (col: number) => cells.filter(([c]) => c === col).length;
  expect(rows(70)).toBeGreaterThanOrEqual(3);
  expect(rows(76)).toBeGreaterThan(rows(70));
  for (const [c, r] of cells) {
    const [x, y] = middle(c, r);
    expect(Math.hypot(x - middle(50, 30)[0], y - middle(50, 30)[1])).toBeLessThan(230);
  }
  // Nobody outside of it has one, and none goes off the screen.
  expect(shadow(light(50, 30), [90, 30])).toEqual([]);
  for (const [c] of shadow(light(100, 30), [115, 30], { reach: () => 20, long: 0.9 }))
    expect(c).toBeLessThan(120);
});

it('throws none of what the light is over, and one hardly wider than a thing it is close by', () => {
  const bus = {
    reach: reachOf(artStamp(Array.from({ length: 3 }, () => ['#'.repeat(23), 'p'.repeat(23)])), [8, 13]), // prettier-ignore
    long: 0.9,
  };
  const crown = { reach: () => 90, long: 0.1 };
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [6, 1],
    [-10, 0],
  ] as const)
    expect(shadow(light(60 + dx, 30 + dy), [60, 30], bus)).toEqual([]);
  for (const [dx, dy] of [
    [1, 0],
    [7, 3],
    [-3, -5],
  ] as const)
    expect(shadow(light(60 + dx, 30 + dy), [60, 30], crown)).toEqual([]);
  // It opens the more the farther off the light is, and is there off a corner too.
  const widest = (from: number) => {
    const cells = shadow(light(60, 30 - from, 400), [60, 30], bus);
    expect(cells.length).toBeGreaterThan(0);
    const cols = cells.map(([col]) => col);
    return Math.max(...cols) - Math.min(...cols) + 1;
  };
  expect(widest(3)).toBeLessThan(23 + 8);
  expect(widest(12)).toBeGreaterThan(23 + 8);
  expect(shadow(light(50, 27), [60, 30], bus).length).toBeGreaterThan(0);
});

it('grows out of a vehicle on a slanted street as the light leaves it', () => {
  const box = [8, 13] as const;
  const turn = Math.PI / 8;
  const stamp = craftStamp('bus', 0, 0, [Math.cos(turn), Math.sin(turn)], false);
  const bus = { reach: reachOf(stamp, box), long: 0.75 };
  // Straight sideways from its middle, and how far any of it lies that way.
  const counts = Array.from({ length: 30 }, (_, i) => {
    const [x, y] = middle(60, 30);
    const at = [x - 6 * i * Math.sin(turn), y + 6 * i * Math.cos(turn)] as const;
    return shadow({ ...light(60, 30, 400), at }, [60, 30], bus).length;
  });
  const first = counts.findIndex((count) => count > 0);
  const side = bus.reach(-Math.sin(turn), Math.cos(turn));
  expect(counts[0]).toBe(0);
  expect(6 * first).toBeGreaterThan(0.7 * side);
  expect(6 * first).toBeLessThan(side + 13);
  expect(counts.slice(first)).toEqual(counts.slice(first).sort((a, b) => a - b));
  expect(counts[first]!).toBeLessThan(counts.at(-1)! / 2);
});

it('stands lamps and signals in the street, but not a dead lamp, of which nothing is drawn', () => {
  const base = [123.19, 13.62] as const;
  const foot = (over: object, offsets?: SignalOffsets) =>
    footOf({ kind: 'streetlight', base, ...over } as StreetFixture, { at: 100, offsets });
  const crossing = { kind: 'pedestrian-signal', seed: 7, group: 'a', midBlock: false };
  expect(foot({ state: LampState.dead })).toBeUndefined();
  expect(foot(crossing)).toBe(base);
  // Broken: nothing of it is drawn either.
  const broken = { [signalIdentity(7, false)]: { ahead: 0, broken: 110 } };
  expect(foot(crossing, broken)).toBeUndefined();
  for (const over of [
    { state: LampState.working },
    { state: LampState.working, out: true },
    { state: LampState.dead, style: 'lantern' },
    { kind: 'signal' },
  ])
    expect(foot(over)).toBe(base);
});

it('throws the shadow of a boat, and not of its wake', () => {
  const box = [8, 13] as const;
  const [still, moves] = [false, true].map((wake) =>
    reachOf(craftStamp('motorboat', 0, 0, [0.5, 0.86], wake), box),
  );
  for (const [x, y] of [
    [-1, 0],
    [1, 0],
    [0, 1],
    [0, -1],
  ] as const)
    expect(Math.abs(moves!(x, y) - still!(x, y))).toBeLessThanOrEqual(x ? box[0] : box[1]);
});

it('gives a truck a longer one than people, and people than a cat', () => {
  const [truck, person, cat] = (
    [{ kind: 'vehicle', vehicle: 'truck' }, { kind: 'person' }, { kind: 'cat' }] as VisibleAgent[]
  ).map(shadowOf);
  expect(truck).toBeGreaterThan(person!);
  expect(person).toBeGreaterThan(2 * cat!);
});

it('finds only the trees the light reaches, where they stand', () => {
  const tile = { z: 16, x: 55194, y: 30237 };
  const unit = metersPerUnit(tile);
  const tree = (x: number, y: number) => [x, y, 4 / unit, 8, 1, 0];
  const records = Float32Array.from([tree(1000, 1000), tree(1000 + 10 / unit, 1000), tree(3000, 3000)].flat()); // prettier-ignore
  const found: number[] = [];
  const at = tileToLngLat(tile, { x: 1000, y: 1000 });
  treesNear(
    [
      { tile, mesh: { trees: { records } } },
      { tile, mesh: {} },
    ],
    at,
    20,
    (place, radius) => {
      expect(radius).toBeCloseTo(4);
      found.push(Math.round(lngLatToTile(tile, ...place).x));
    },
  );
  expect(found).toEqual([1000, Math.round(1000 + 10 / unit)]);
});

it('glitters a few characters at a time in the light, others a moment later, and none without a clock', () => {
  const at = (time: number, base: readonly number[] = grid.base) => {
    const cells: string[] = [];
    glints(light(60, 30, 180), { ...grid, base }, time, (glyph, col, row) => {
      const [x, y] = middle(col, row);
      expect(Math.hypot(x - middle(60, 30)[0], y - middle(60, 30)[1])).toBeLessThanOrEqual(180);
      cells.push(`${glyph}${col + base[0]!},${row + base[1]!}`);
    });
    return cells;
  };
  const [now, soon, later] = [at(10), at(10.02), at(11)];
  // Of some 980 characters.
  expect(now.length).toBeGreaterThan(15);
  expect(now.length).toBeLessThan(90);
  const share = (other: string[]) => now.filter((cell) => other.includes(cell)).length / now.length;
  expect(share(soon)).toBeGreaterThan(0.7);
  expect(share(later)).toBeLessThan(0.3);
  // They are the water's own: a pan takes them along.
  const seen = new Set(at(10, [101, 200]));
  expect(now.filter((cell) => seen.has(cell)).length).toBeGreaterThan(0.7 * now.length);
  expect(at(0)).toEqual(at(0));
});
