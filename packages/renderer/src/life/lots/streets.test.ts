import { describe, expect, it } from 'vitest';
import { VEHICLES } from '../vehicles';
import { Coming } from './coming';
import { Going } from './going';
import { poseIn } from './lot-state';
import { DT, driveAt, perMeter, quietTown } from './town.test-utils';

type Town = ReturnType<typeof quietTown>;
const dt = 2 * DT;
const { length, width } = VEHICLES.car;
/** Two streets with bays that meet at both their ends. */
const [LINE, OTHER] = [3, 4];
/** A bay on the first of them, so many metres along it. */
const bayAt = ({ lot }: Town, along: number, side: 1 | -1) =>
  lot.byLine
    .get(LINE)!
    .find(({ bay }) => bay.side === side && Math.abs(bay.along / perMeter - along) < 1)!;

/**
 * Has one turn into a bay across the lane of another that comes to it from the corner nearby: which
 * streets that is on meanwhile, and how close its nose gets to the bay, m. Then it drives on.
 */
function comesTo(along: number, side: 1 | -1, from: { line: number; along: number }, v: number) {
  const town = quietTown(0),
    { lots, lot } = town;
  const dir = side === 1 ? -1 : 1,
    way = { dir, tail: false } as const,
    spot = bayAt(town, along, side);
  const m = driveAt(town, { line: LINE, dir, along: lot.gate(spot, way) - 6 * dir }, 2);
  const turn = new Coming(lots, lot, m, spot, way);
  lots.begin(turn);
  town.pass(10, () => !!m.offRoad, dt);
  expect(m.offRoad).toBeDefined();

  const back = dir === 1 ? -1 : 1;
  const other = driveAt(town, { ...from, dir: from.line === LINE ? back : dir }, v);
  lots.routes.lead(other, lot, { line: LINE, dir: back, along: 57 });
  const room = () =>
    other.line === LINE ? (lots.streets.along(other) - along) * dir - length / 2 : Infinity;
  const lines = new Set<number>();
  let closest = Infinity;
  const meanwhile = () => {
    lines.add(other.line);
    closest = Math.min(closest, room());
    return turn.over;
  };
  expect(town.pass(20, meanwhile, dt)).toBeLessThan(20);
  expect(town.pass(10, () => room() < -length, dt)).toBeLessThan(10);
  return { lines: [...lines], closest };
}

describe('a street of a lot, while a car turns there,', () => {
  it.each([
    ['start', 7.8, 1, 15],
    ['end', 106.3, -1, 99],
  ] as const)(
    'has others stop before the corner at its %s, not on the bend',
    (_, bay, side, on) => {
      expect(comesTo(bay, side, { line: OTHER, along: on }, 3.6).lines).toEqual([OTHER]);
    },
  );

  it('has one that is round the corner already stop short of that car', () => {
    expect(comesTo(106.3, -1, { line: LINE, along: 111.9 }, 1).closest).toBeGreaterThan(width);
  });

  it('has nobody back out where one that leaves will drive on', () => {
    const town = quietTown(0.6),
      { lots, lot } = town;
    const leaves = (along: number) => {
      const spot = bayAt(town, along, -1);
      lot.clear(spot);
      lot.place(spot, { ...poseIn(spot.bay, false), vehicle: 'car', paint: 0, lot: true });
      const going = new Going(lots, lot, spot, spot.car!, true);
      lots.begin(going);
      return { going, turns: () => going.owner !== going.car && !going.over };
    };
    const first = leaves(18.2);
    town.pass(5, first.turns, dt);
    expect(first.turns()).toBe(true);
    const second = leaves(10.4);
    let both = false;
    const meanwhile = () => {
      both ||= first.turns() && second.turns();
      return second.going.over;
    };
    expect(town.pass(30, meanwhile, dt)).toBeLessThan(30);
    expect(first.going.over).toBe(true);
    expect(both).toBe(false);
  });
});
