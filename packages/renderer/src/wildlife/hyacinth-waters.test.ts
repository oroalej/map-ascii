import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { metersTo, placeAt, sceneOn, tileOn, type Land } from './frog-testing';
import { BED, Waters, within, type Spot } from './hyacinth-waters';

/** A river to the east, 12 m wide to its left, north, and 20 m to its right, and a pond beside it. */
const land: Land = (x, y) =>
  y > -12 && y < 20 ? 'water_river' : Math.hypot(x, y - 32) < 6 ? 'water_river' : 'grass';
const river = (points: readonly (readonly [number, number])[]) =>
  tileOn({ lines: [{ kind: LifeLine.river, points }] });
const EAST = river([[-300, 0], [300, 0]]); // prettier-ignore
const watersOn = (ground: Land, tile = EAST, more: Parameters<typeof sceneOn>[1] = {}) => {
  const scene = sceneOn(ground, { tiles: [tile], ...more });
  const waters = new Waters(scene.bounds);
  waters.update(scene);
  return waters;
};
const at = (x: number, y: number): Spot => ({ x, y });

it('keeps its places in meters however the map is moved', () => {
  const waters = watersOn(land);
  const [lng, lat] = placeAt(30, -12);
  const spot = waters.to([lng, lat]);
  expect(spot.x).toBeCloseTo(30, 3);
  expect(spot.y).toBeCloseTo(-12, 3);
  expect(metersTo(waters.from(spot))[0]).toBeCloseTo(30, 3);
  waters.update(sceneOn(land, { tiles: [EAST], middle: [50, 0] }));
  expect(waters.to([lng, lat])).toEqual(spot);
  // What is there it knows from the new view, and no more of what has left it.
  expect(waters.ground(at(100, 0))).toBe('water');
  expect(waters.ground(at(-30, 0))).toBeUndefined();
  expect(within(at(3, 0), [0, -1, 2, 1])).toBe(false);
  expect(within(at(3, 0), [0, -1, 2, 1], 1)).toBe(true);
});

it('knows which way the river flows and how far off its banks are, on the left and on the right', () => {
  const waters = watersOn(land);
  const course = waters.course(at(5, 8))!;
  expect(course.x).toBeCloseTo(1, 3);
  expect(course.aside).toBeCloseTo(8, 1);
  const [left, right] = waters.banks(at(5, 8), course);
  expect(Math.abs(left! - 20)).toBeLessThan(BED.step);
  expect(Math.abs(right! - 12)).toBeLessThan(BED.step);
  // The other way round for one that flows the other way.
  const back = watersOn(land, river([[300, 0], [-300, 0]])); // prettier-ignore
  const [a, b] = back.banks(at(5, 8), back.course(at(5, 8))!);
  expect(Math.abs(a! - 12)).toBeLessThan(BED.step);
  expect(Math.abs(b! - 20)).toBeLessThan(BED.step);
  // From the middle line it is as far wherever one asks, off the screen as well.
  for (const spot of [at(5, 8), at(80, -5)]) {
    const halves = waters.halves(spot, waters.course(spot)!);
    expect(Math.abs(halves[0] - 12)).toBeLessThan(BED.step);
    expect(Math.abs(halves[1] - 20)).toBeLessThan(BED.step);
  }
  expect(waters.course(at(0, 70))).toBeUndefined();
});

it('looks for the banks past a bridge, which is not one of them', () => {
  // A road that crosses the river at a slant, and one that runs along it on the left bank.
  const waters = watersOn((x, y) =>
    Math.abs(x - y) < 5 || (y < -12 && y > -20) ? 'road_mid' : land(x, y),
  );
  const [left, right] = waters.banks(at(-2, 12), { x: 1, y: 0 });
  expect(Math.abs(left! - 24)).toBeLessThan(BED.step);
  expect(Math.abs(right! - 8)).toBeLessThan(BED.step);
});

it('floats things on the river, not on the pond beside it, nor on the sea', () => {
  const waters = watersOn(land);
  const floats = (spot: Spot, on = waters) => on.floats(spot, on.course(spot)!);
  expect(floats(at(0, 0))).toBe(true);
  expect(floats(at(0, 18))).toBe(true);
  expect(floats(at(20, 25))).toBe(false);
  expect(waters.ground(at(0, 32))).toBe('water');
  expect(floats(at(0, 32))).toBe(false);
  // Off the screen, as wide as it is on it.
  expect(floats(at(75, 17))).toBe(true);
  expect(floats(at(75, 24))).toBe(false);
  expect(floats(at(75, -15))).toBe(false);
  const sea = watersOn((x, y) => (x > 20 ? 'water_sea' : land(x, y)));
  expect([sea.sea(at(30, 0)), sea.sea(at(10, 0)), sea.sea(at(500, 0))]).toEqual([
    ...[true, false, false],
  ]);
  expect(floats(at(10, 0), sea)).toBe(true);
  expect(floats(at(30, 0), sea)).toBe(false);
  expect(floats(at(66, 0), sea)).toBe(false);
});

it('takes a river nobody has seen to be a small one, until it is on screen', () => {
  const waters = watersOn(land, EAST, { middle: [0, -200] });
  const spot = at(0, 190);
  expect(waters.ground(spot)).toBeUndefined();
  // It is measured from where the view was at first, 200 m further north.
  const course = waters.course(at(0, 200))!;
  expect(waters.halves(at(0, 200), course)).toEqual([BED.half, BED.half]);
  waters.update(sceneOn(land, { tiles: [EAST], read: undefined }));
  expect(waters.halves(at(0, 200), course)).toEqual([BED.half, BED.half]);
  waters.update(sceneOn(land, { tiles: [EAST] }));
  expect(Math.abs(waters.halves(at(0, 200), course)[1] - 20)).toBeLessThan(BED.step);
});

it('measures the river again once a tile that has just come has been read as well', () => {
  const before = sceneOn(() => 'terrain', { tiles: [EAST] });
  const waters = new Waters(before.bounds);
  const halves = () => waters.halves(at(0, 0), waters.course(at(0, 0))!);
  expect(waters.update(before)).toBe(true);
  expect(halves()).toEqual([BED.half, BED.half]);
  const after = { ...sceneOn(land), tiles: before.tiles };
  expect(waters.update(after)).toBe(true);
  expect(Math.abs(halves()[1] - 20)).toBeLessThan(BED.step);
  // From then on it stays as wide as it is.
  expect(waters.update({ ...after, read: { ...after.read! } })).toBe(false);
});

it('takes the line of a boundary down the river for no bank, but houses and trees for one', () => {
  const lined = (wide: number) => {
    const waters = watersOn((x, y) => (Math.abs(y - 0.2) < wide / 2 ? 'admin_city' : land(x, y)));
    return waters.floats(at(5, 14), waters.course(at(5, 14))!);
  };
  expect(lined(1.2)).toBe(true);
  expect(lined(8)).toBe(false);
});

it('finds where a river comes into the view, all across it, and not where it leaves', () => {
  const box = [-90, -70, 90, 70] as const;
  const waters = watersOn(land);
  const mouths = waters.mouths(box);
  expect(mouths.length).toBeGreaterThan(8);
  for (const { at: spot, inflow, room } of mouths) {
    expect(spot.x).toBe(-90);
    expect(spot.y).toBeGreaterThan(-14);
    expect(spot.y).toBeLessThan(22);
    expect(inflow).toBeCloseTo(1, 1);
    // All of the river, from there to either bank.
    expect(Math.abs(room[0] + room[1] - 32)).toBeLessThan(2 * BED.step);
    expect(Math.min(...room)).toBeGreaterThan(-BED.step);
  }
  const back = watersOn(land, river([[300, 0], [-300, 0]])); // prettier-ignore
  expect(back.mouths(box).every(({ at: spot }) => spot.x === 90)).toBe(true);
  // Down across the view, it comes in at the top.
  const south = watersOn(
    (x) => (Math.abs(x) < 10 ? 'water_river' : 'grass'),
    river([[0, -300], [0, 300]]), // prettier-ignore
  );
  const tops = south.mouths(box);
  expect(tops.length).toBeGreaterThan(4);
  expect(tops.every(({ at: spot }) => spot.y === -70)).toBe(true);
  // None where there is no river, and none out of the sea.
  expect(watersOn(land, tileOn({})).mouths(box)).toEqual([]);
  expect(watersOn(() => 'water_sea').mouths(box)).toEqual([]);
});
