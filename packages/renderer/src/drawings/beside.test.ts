import { expect, it } from 'vitest';
import { SIZES } from '../characters';
import { VEHICLES } from '../life/vehicles';
import { letter } from '../shaders/drawings';
import { asides, BESIDE, stepOut, type Beside } from './beside';
import { hide } from './glide';
import { ARTS, artStamp, craftStamp, facingsOf, lamped, Role, type Stamp } from './stamps';

const box = [7, 11] as const;
type Name = 'car' | 'jeepney' | 'motorcycle' | 'tricycle';
/** As drawings/agents.ts has them, for a way of 16. A quarter turn at a time where one is drawn by hand. */
function stampOf(name: Name, way: number, wide: number, left = false): Stamp {
  const tall = (wide * box[1]) / box[0];
  const angle = (way / 16) * 2 * Math.PI;
  const byHand = name === 'motorcycle' || name === 'tricycle';
  const size = SIZES.filter((from) => wide >= from).length;
  const drawings = byHand ? (ARTS[name][size] ?? ARTS[name].at(-1)!) : [];
  const facings = byHand ? facingsOf(name) : 1;
  const steps = drawings.length >= facings ? drawings.length / facings : 0;
  const turn = [0, 1, 2, 3].find((quarter) => way === [0, 12, 8, 4][quarter])!;
  const plain = byHand
    ? artStamp(drawings[(turn & 1) * steps]!, steps ? turn & 2 && (turn === 2 ? 1 : 2) : 0)
    : craftStamp(name, 0, angle, [wide, tall]);
  const stamp = left ? lamped(plain, angle, tall / wide, { left, right: false, brake: false, ends: 2 }) : plain; // prettier-ignore
  const cells = stamp.cells.slice();
  for (let i = 0; i < cells.length; i += 2)
    if (cells[i + 1]) cells[i] = letter(String.fromCharCode(cells[i]!));
  return { ...stamp, cells };
}
/** One `along` and `out` to the right of the middle of the canvas, m. */
const placed = (
  stamp: Stamp,
  name: Name,
  degrees: number,
  along: number,
  out: number,
  wide: number,
  stands = false,
): Beside => {
  const px = box[0] / wide,
    turn = (degrees * Math.PI) / 180;
  const way = [Math.cos(turn), Math.sin(turn)] as const;
  return {
    stamp,
    stands,
    way,
    x: 300 + (way[0] * along - way[1] * out) * px - (stamp.cols * box[0]) / 2,
    y: 300 + (way[1] * along + way[0] * out) * px - (stamp.rows * box[1]) / 2,
    reach: (VEHICLES[name].length * px) / 2,
  };
};
const lost = (all: readonly Beside[], by: ArrayLike<number>) => {
  const starts: number[] = [];
  const bytes = hide(all.map(({ stamp, x, y }, i) => ({ stamp, x: Math.round(x + by[i * 2]!), y: Math.round(y + by[i * 2 + 1]!), solid: true, bare: false, open: false, stands: false, whole: false })), box, [100, 60], starts); // prettier-ignore
  return all.reduce((sum, { stamp: { cells } }, i) => {
    for (let at = 0; at < cells.length / 2; at++)
      if (cells[at * 2 + 1]! > Role.clear && cells[at * 2 + 1] !== Role.signal && starts[i]! >= 0) sum += +(bytes[starts[i]! + at]! > 0); // prettier-ignore
    return sum;
  }, 0);
};

const headings: [way: number, off: number][] = [
  [0, 0], [0, 10], [2, -10], [2, 0], [2, 9], [1, -10], [1, 0], [1, 10], [4, -10], [4, 0], [4, 10],
]; // prettier-ignore
/** `a` goes past `b`, which stands still here, at a `gap` in m: what is lost of them, and each step of theirs. */
const pass = (a: Name, b: Name, wide: number, [way, off]: [number, number], gap: number) => {
  const degrees = way * 22.5 + off,
    apart = gap + (VEHICLES[a].width + VEHICLES[b].width) / 2;
  const [first, second] = [stampOf(a, way, wide, true), stampOf(b, way, wide)];
  let [before, after] = [0, 0];
  const places: Float64Array[] = [];
  for (let along = -9; along <= 9; along += 0.2) {
    const both = [
      placed(first, a, degrees, along, -apart, wide),
      placed(second, b, degrees, 0, 0, wide),
    ];
    const by = asides(both, box);
    before += lost(both, [0, 0, 0, 0]);
    after += lost(both, by);
    places.push(by);
  }
  return { before, after, places };
};

it('leaves both whole when one goes by the other, from near and from afar, whichever way they head', () => {
  let [before, after] = [0, 0];
  for (const wide of [0.45, 0.7, 0.98, 1.6, 2.4])
    for (const [a, b] of [
      ['motorcycle', 'jeepney'],
      ['car', 'tricycle'],
      ['car', 'car'],
      ['car', 'jeepney'],
    ] as const)
      // prettier-ignore
      for (const heading of headings) {
        if (heading[0] & 3 && (a !== 'car' || b === 'tricycle')) continue;
        const all = pass(a, b, wide, heading, 0.6);
        before += all.before;
        after += all.after;
        // A character of the two at a time at most, on average over the whole of it.
        expect(all.after / all.places.length, `${wide} ${a} ${b} ${heading.join()}`).toBeLessThan(0.4);
      }
  expect(before).toBeGreaterThan(500);
  expect(after).toBeLessThan(before * 0.08);
});

it('moves them only across their way, both as much, and no further than need be', () => {
  for (const heading of headings.filter(([way]) => !(way & 3))) {
    const { places } = pass('car', 'jeepney', 1.6, heading, 0.3);
    const turn = ((heading[0] * 22.5 + heading[1]) * Math.PI) / 180;
    for (const [ax, ay, bx, by] of places as unknown as number[][]) {
      expect(ax! + bx!).toBeCloseTo(0);
      expect(ay! + by!).toBeCloseTo(0);
      expect(ax! * Math.cos(turn) + ay! * Math.sin(turn)).toBeCloseTo(0);
      // Whoever passes on the left goes further to the left.
      expect(ax! * Math.sin(turn) - ay! * Math.cos(turn)).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.hypot(ax!, ay!)).toBeLessThanOrEqual((BESIDE.most * (box[0] + box[1])) / 2);
    }
    expect(places[0]!.every((by) => !by) && places.at(-1)!.every((by) => !by)).toBe(true);
  }
});

it('leaves a queue, whoever crosses and what is far away where they are', () => {
  const car = (degrees: number, along: number, out: number, stands = false) =>
    placed(stampOf('car', degrees / 22.5, 1.6), 'car', degrees, along, out, 1.6, stands);
  const still = (...all: Beside[]) => expect([...asides(all, box)].every((by) => !by)).toBe(true);
  still(car(0, 0, 0), car(0, 4.6, 0.4), car(0, 9.2, 0));
  // In the same place, as where the map takes one away and brings another.
  still(car(0, 0, 0), car(0, 0, 0));
  still(car(0, 0, 0), car(90, 0, 1));
  still(car(0, 0, 0), car(0, 0, 9));
  still(car(0, 0, 0, true), car(0, 0, 1.9, true));
});

it('has whoever goes by what is parked make all the room', () => {
  const car = (out: number, stands: boolean) => placed(stampOf('car', 0, 1.6), 'car', 0, 0.3, out, 1.6, stands); // prettier-ignore
  const [ax, ay, bx, by] = asides([car(0, true), car(1.9, false)], box);
  expect([ax, ay, bx]).toEqual([0, 0, 0]);
  expect(by).toBeGreaterThan(0);
  const both = asides([car(0, false), car(1.9, false)], box);
  expect(both[3]! - both[1]!).toBeCloseTo(by!);
});

it('draws someone on foot beside a vehicle, and not under it', () => {
  // m to a character, from close by and from where a car is only a few of them long.
  for (const wide of [0.6, 1, 1.4])
    for (const way of [0, 1, 2, 3, 4, 6]) {
      const degrees = (way / 16) * 360,
        car = placed(stampOf('jeepney', way, wide), 'jeepney', degrees, 0, 0, wide, true);
      const person = (along: number, out: number) =>
        placed(artStamp([['@', 'p']]), 'car', degrees, along, out, wide);
      const under = ({ stamp, x, y }: Pick<Beside, 'stamp' | 'x' | 'y'>) => {
        const { cols, rows, cells } = car.stamp;
        const col = Math.floor((x - car.x) / box[0] + stamp.cols / 2),
          row = Math.floor((y - car.y) / box[1] + stamp.rows / 2);
        const within = col >= 0 && row >= 0 && col < cols && row < rows;
        return within && cells[(row * cols + col) * 2 + 1]! > Role.clear;
      };
      for (const side of [1, -1])
        for (const along of [-2.5, -1, 0.4, 2]) {
          const one = person(along, side * (VEHICLES.jeepney.width / 2 + 0.4));
          const [x, y] = stepOut(one, [car], box);
          expect(under({ ...one, x: one.x + x, y: one.y + y }), `${wide} ${way} ${side} ${along}`).toBe(false); // prettier-ignore
          expect(Math.hypot(x / box[0], y / box[1])).toBeLessThan(2);
        }
      // Whoever is farther off stays where they are.
      expect(stepOut(person(0, 6), [car], box)).toEqual([0, 0]);
    }
});
