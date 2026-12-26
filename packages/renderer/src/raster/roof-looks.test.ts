import type { Quarter, RoofColors } from '@atlas/shared';
import { expect, it } from 'vitest';
import { GUESSED_PAINTS, PAINT_MASK, RoofMake } from '../classes';
import { FUEL, forecourt, roofLook, type RoofedBuilding } from './roof-looks';
import { Paint, tracedColor } from './roof-paints';
import { RoofShape } from './roofs';

const ORIGIN = [123.19, 13.62] as const;
/** A house of so many m, turned, with a unit to each 0.1 m. */
const box = (long: number, wide: number, turn = 0) =>
  [[-long, -wide], [long, -wide], [long, wide], [-long, wide]].map(([x, y]) => ({ x: 5 * (x! * Math.cos(turn) - y! * Math.sin(turn)), y: 5 * (x! * Math.sin(turn) + y! * Math.cos(turn)) })); // prettier-ignore
const house = (seed: number, over: Partial<RoofedBuilding> = {}): RoofedBuilding => ({
  ...{ seed: Math.imul(seed + 1, 0x9e3779b1) >>> 0, className: 'building', kind: 'building=yes' },
  ...{
    painted: true,
    ring: box(10, 7),
    whole: true,
    cut: false,
    unitMeters: 0.1,
    quarter: 'town',
    estate: 0,
  },
  origin: () => [...ORIGIN],
  ...over,
});
const many = (over: Partial<RoofedBuilding>, count = 400) =>
  Array.from({ length: count }, (_, i) => roofLook(house(i, over)));
const share = <T>(all: readonly T[], is: (one: T) => boolean) => all.filter(is).length / all.length;
const paints = (quarter: Quarter, estate = 0) =>
  many({ quarter, estate }).map(({ paint = 0 }) => paint & PAINT_MASK);
const madeOf = (paint = 0) => paint & RoofMake.canopy;

it('gives each kind of quarter roofs of its own, and a house the same one each time', () => {
  // Gray by the center, rust, orange and bare iron by the water, and most of an estate's alike.
  expect(share(paints('center'), (paint) => [5, 6, 11].includes(paint))).toBeGreaterThan(0.6);
  expect(share(paints('waterside'), (paint) => [1, 2, 6].includes(paint))).toBeGreaterThan(0.6);
  const [one, two] = [paints('estate', 0), paints('estate', 1)];
  expect(share(one, (paint) => paint === one[0])).toBeGreaterThan(0.5);
  const most = (all: number[]) => [...new Set(all)].sort((a, b) => share(all, (p) => p === b) - share(all, (p) => p === a))[0]; // prettier-ignore
  expect(most(one)).not.toBe(most(two));
  // White and cobalt are only for roofs that are known to be.
  expect(new Set(paints('town')).size).toBe(GUESSED_PAINTS);
  expect(many({ quarter: 'waterside' })).toEqual(many({ quarter: 'waterside' }));
  const patched = (quarter: Quarter) =>
    share(many({ quarter }), ({ paint }) => madeOf(paint) === RoofMake.patched);
  expect(patched('waterside')).toBeGreaterThan(0.5);
  expect(patched('estate')).toBeLessThan(0.08);
});

it('mixes gables, hips, lean-tos and rooms that were built on', () => {
  const town = many({ quarter: 'town' });
  expect(share(town, ({ shape }) => shape === RoofShape.hipped)).toBeGreaterThan(0.25);
  expect(share(town, ({ shape }) => shape === RoofShape.gabled)).toBeGreaterThan(0.4);
  expect(share(town, ({ parts }) => parts?.size === 2)).toBeGreaterThan(0.2);
  expect(share(town, ({ parts }) => parts?.size === 1)).toBeGreaterThan(0.02);
  // An estate's houses are of one shape.
  expect(new Set(many({ quarter: 'estate', estate: 1 }).map(({ shape }) => shape)).size).toBe(1);
});

it('covers all of a house with its parts, whichever way it is turned', () => {
  for (const turn of [0, 0.4, 1.2, 1.9, 2.8])
    for (const { plan, parts } of many({ ring: box(12, 7, turn) }, 120)) {
      if (!plan || parts!.size < 2) continue;
      expect(plan.nodes[0]!.type).toBe('split');
      const [rest, lean] = [...parts!.keys()];
      const area = ({ halfLengthM, halfWidthM }: typeof rest & object) => 4 * halfLengthM * halfWidthM; // prettier-ignore
      // A lean-to's frame is mirrored over its top edge, or it has a ridge of its own.
      expect(area(rest!)).toBeLessThan(84);
      expect(area(rest!) + area(lean!)).toBeGreaterThanOrEqual(84 * 0.999);
      const split = plan.nodes[0]!;
      if (split.type !== 'split') continue;
      // Each on its own side of the line between them.
      const side = ([x, y]: readonly [number, number]) =>
        Math.cos((split.angleDeg * Math.PI) / 180) * (y - split.at[1]) -
        Math.sin((split.angleDeg * Math.PI) / 180) * (x - split.at[0]);
      expect(side(rest!.center) >= 0).toBe(plan.nodes[split.positive] === rest);
    }
});

it('leaves a house that a tile cuts, or that is no box, in one piece', () => {
  expect(many({ whole: false }).some(({ plan }) => plan)).toBe(false);
  // Nor does it go by a size that only some of the tiles know.
  const cut = many({ cut: true, ring: box(40, 20) });
  expect(cut.some(({ plan, paint }) => plan || madeOf(paint) === RoofMake.hall)).toBe(false);
  expect(madeOf(roofLook(house(1, { cut: true, kind: 'building=warehouse' })).paint)).toBe(
    RoofMake.hall,
  );
  const angle = [[0, 0], [100, 0], [100, 40], [40, 40], [40, 100], [0, 100]].map(([x, y]) => ({ x: x!, y: y! })); // prettier-ignore
  expect(many({ ring: angle }).some(({ plan }) => plan)).toBe(false);
});

it('makes halls of what is large or a warehouse, and a canopy of a gas station', () => {
  const hall = (over: Partial<RoofedBuilding>) =>
    many(over, 40).every(({ paint, plan }) => madeOf(paint) === RoofMake.hall && !plan);
  expect(hall({ ring: box(40, 20) })).toBe(true);
  expect(hall({ ring: box(16, 10), kind: 'building=warehouse' })).toBe(true);
  expect(hall({ ring: box(16, 10) })).toBe(false);
  expect(madeOf(roofLook(house(1, { kind: FUEL, painted: false })).paint)).toBe(RoofMake.canopy);
  const ground = forecourt(box(20, 10), 0.1);
  expect(Math.max(...ground.map(({ x }) => x))).toBeCloseTo(150);
  expect(Math.max(...ground.map(({ y }) => y))).toBeCloseTo(100);
});

it('paints a house as its block is painted where that is known, and leaves its make and shape', () => {
  const colors: RoofColors = {
    own: (id) => (id === 1 ? 'white' : undefined),
    among: (dice) => (dice < 0.5 ? 'gray' : 'tan'),
  };
  const [before, after] = [undefined, { colors, id: 2 }].map((place) => many({ quarter: 'waterside', place })); // prettier-ignore
  expect(after!.map(({ shape, plan }) => [shape, plan])).toEqual(before!.map(({ shape, plan }) => [shape, plan])); // prettier-ignore
  expect(after!.map(({ paint }) => madeOf(paint))).toEqual(before!.map(({ paint }) => madeOf(paint))); // prettier-ignore
  const seen = after!.map(({ paint = 0 }) => paint & PAINT_MASK);
  // Weathered sheets are gray or tan in two ways each.
  expect(new Set(seen)).toEqual(new Set([Paint.concrete, Paint.iron, Paint.clay, Paint.tan]));
  expect(share(seen, (paint) => paint === Paint.iron)).toBeCloseTo(0.25, 0.8);
  // One that was measured has that color, whichever way the dice fall.
  const own = many({ place: { colors, id: 1 } });
  expect(new Set(own.map(({ paint = 0 }) => paint & PAINT_MASK))).toEqual(new Set([Paint.white]));
  // A school's wings are alike, but for one that was measured.
  const wing = (seed: number, id: number) =>
    roofLook(house(seed, { ring: box(40, 9), campus: { seed: 7, yard: { x: 0, y: 300 } }, place: { colors, id } })).paint! & PAINT_MASK; // prettier-ignore
  expect(new Set([2, 3, 4, 5].map((id) => wing(id, id))).size).toBe(1);
  expect(wing(2, 1)).toBe(Paint.white);
});

it('gives a roof that the pack tells of its color, neither patched nor built on yet', () => {
  const colors: RoofColors = { own: () => 'white', among: () => 'gray' };
  const place = { colors, id: 1, told: 'red' as const };
  const roofs = many({ quarter: 'waterside', place });
  expect(new Set(roofs.map(({ paint }) => paint))).toEqual(new Set([Paint.red]));
  expect(roofs.some(({ parts }) => parts?.size === 2)).toBe(false);
  // One that has been up for years has the color, and patches.
  const worn = many({ quarter: 'waterside', place: { ...place, worn: true } });
  expect(new Set(worn.map(({ paint = 0 }) => paint & PAINT_MASK))).toEqual(new Set([Paint.red]));
  expect(share(worn, ({ paint }) => madeOf(paint) === RoofMake.patched)).toBeGreaterThan(0.5);
});

it("roofs a school's wings alike, with a covered walk on the side of its yard", () => {
  const wing = (seed: number, y: number) =>
    roofLook(house(seed, { ring: box(40, 9), campus: { seed: 7, yard: { x: 0, y } } }));
  const looks = [1, 2, 3, 4].map((seed) => wing(seed, 300));
  expect(new Set(looks.map(({ paint }) => paint)).size).toBe(1);
  expect(looks[0]!.paint! & RoofMake.rooms).toBeTruthy();
  const walkOf = (y: number) => [...wing(1, y).parts!.keys()][1]!.center[1];
  expect(walkOf(300)).toBeGreaterThan(0);
  expect(walkOf(-300)).toBeLessThan(0);
  // A guardhouse on its grounds is no wing.
  const small = roofLook(
    house(1, { ring: box(5, 4), campus: { seed: 7, yard: { x: 0, y: 300 } } }),
  );
  expect((small.paint ?? 0) & RoofMake.rooms).toBe(0);
});

it('roofs a traced hall in its own color, whatever its size and with or without measured ones', () => {
  const looks = many({ traced: true, place: { id: 2, told: tracedColor('blue') } }, 40);
  for (const { paint = 0, plan } of looks) {
    expect([madeOf(paint), paint & PAINT_MASK, plan]).toEqual([
      RoofMake.hall,
      Paint.blue,
      undefined,
    ]);
  }
  expect(tracedColor('mauve')).toBeUndefined();
});
