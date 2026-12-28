import { expect, it } from 'vitest';
import { JunctionTable, type Movement } from './junctions';
import { LifeBuilder } from './geometry';
import { TileLife, type Mover } from './simulate';

function cycle(
  reverse: boolean,
  blocked = false,
  committed = false,
  craft: Mover['vehicle'] = 'jeepney',
  atLine = true,
  /** Whether the second one goes on into the first junction, or only through its own. */
  returns = true,
  /** Whether a third one stands behind it who only goes through the second junction. */
  tail = false,
) {
  const life = new TileLife({ z: 16, x: 55192, y: 30266 }, new LifeBuilder().finish(), 1);
  const table = new JunctionTable();
  const a = { kind: 'vehicle', vehicle: craft } as Mover;
  const b = { kind: 'vehicle', vehicle: 'tricycle' } as Mover;
  const c = { kind: 'vehicle', vehicle: 'tricycle' } as Mover;
  const movement = (
    key: string,
    x: number,
    ix: number,
    iy: number,
    ox: number,
    oy: number,
  ): Movement => ({
    key,
    junction: { key, x: x * life.perMeter, y: 0, radius: 4 * life.perMeter, arms: [] },
    inHx: ix,
    inHy: iy,
    outHx: ox,
    outHy: oy,
    stop: 0,
    line: 0,
    dir: 1,
    exit: { line: 1, along: 0, out: 1, hx: ox, hy: oy },
    ahead: 0,
  });
  const ax = movement('x', 0, 1, 0, 1, 0);
  const ay = movement('y', 6, 1, 0, 0, 1);
  const by = movement('y', 6, 0, -1, -1, 0);
  const bx = movement('x', 0, -1, 0, 0, 1);
  ay.ahead = bx.ahead = 6 * life.perMeter;
  const cy = { ...by, ahead: 5 * life.perMeter };
  const step = (clock: number, downstream: boolean, entered = false) => {
    table.begin(new Set([life]));
    const requests = [
      { m: a, index: 0, movement: ax, inside: entered, atLine: true, ready: true },
      { m: b, index: 1, movement: by, inside: committed, atLine, ready: true },
      ...(tail
        ? [{ m: c, index: 2, movement: cy, inside: false, atLine: false, ready: true }]
        : []),
      ...(downstream
        ? [
            { m: a, index: 0, movement: ay, precedingKey: 'x', inside: false, ready: !blocked },
            ...(returns
              ? [{ m: b, index: 1, movement: bx, precedingKey: 'y', inside: false, ready: true }]
              : []),
          ]
        : []),
    ];
    for (const request of reverse ? requests.reverse() : requests)
      table.request({ ...request, life, tileKey: 'tile', room: Infinity });
    table.resolve(clock);
  };
  step(0, false);
  expect(table.granted(a, 'x')).toBe(true);
  expect(table.granted(b, 'y')).toBe(true);
  step(1, true);
  expect(table.canEnter(a, 'x')).toBe(false);
  return { table, a, b, c, step, life, moves: { ax, ay, by } };
}

for (const reverse of [false, true]) {
  it(`clears reciprocal outside reservations without entering an unstorable link (reverse=${reverse})`, () => {
    const { table, a, b, step } = cycle(reverse);
    expect(table.canEnter(b, 'y')).toBe(false);
    step(11, true);
    expect(table.canEnter(a, 'x')).toBe(true);
    expect(table.canEnter(a, 'y')).toBe(true);
    expect(table.granted(b, 'y')).toBe(false);
    expect(table.granted(b, 'x')).toBe(false);
    expect(table.waited(b, 'y')).toBe(11);
    step(12, true, true);
    expect(table.canEnter(a, 'x')).toBe(true);
    expect(table.canEnter(a, 'y')).toBe(true);
    expect(table.canEnter(b, 'y')).toBe(false);
  });

  it(`retains downstream closure and committed-box protection (reverse=${reverse})`, () => {
    const closed = cycle(reverse, true);
    closed.step(11, true);
    expect(closed.table.canEnter(closed.a, 'x')).toBe(false);
    expect(closed.table.granted(closed.b, 'y')).toBe(true);

    const occupied = cycle(reverse, false, true);
    occupied.step(11, true);
    expect(occupied.table.canEnter(occupied.a, 'x')).toBe(false);
    expect(occupied.table.granted(occupied.b, 'y')).toBe(true);
  });

  it(`tells two apart after a moment, also where one stands behind others (reverse=${reverse})`, () => {
    for (const atLine of [true, false]) {
      const { table, a, b, step } = cycle(reverse, false, false, 'jeepney', atLine);
      step(1.5, true);
      expect(table.canEnter(a, 'x')).toBe(false);
      step(2.5, true);
      expect(table.canEnter(a, 'x')).toBe(true);
      expect(table.canEnter(a, 'y')).toBe(true);
      expect(table.granted(b, 'y')).toBe(false);
    }
  });

  it(`gives both to whoever is in its box already (reverse=${reverse})`, () => {
    const { table, b, step } = cycle(reverse, false, true);
    step(2.5, true);
    expect(table.canEnter(b, 'y')).toBe(true);
    expect(table.canEnter(b, 'x')).toBe(true);
  });

  it(`lets one of two go on past the other where each is in the box the other wants (reverse=${reverse})`, () => {
    const { table, a, b, step } = cycle(reverse, false, true);
    step(1.5, true, true);
    expect([table.granted(a, 'y'), table.granted(b, 'x')]).toEqual([false, false]);
    step(4, true, true);
    // The second one turns left across the first.
    expect([table.granted(a, 'y'), table.granted(b, 'x')]).toEqual([true, false]);
    step(5, true, true);
    expect([table.granted(a, 'y'), table.granted(b, 'x')]).toEqual([true, false]);
  });

  it(`doesn't stop for whoever stands behind the one that gives way (reverse=${reverse})`, () => {
    const { table, a, b, step } = cycle(reverse, false, false, 'jeepney', true, true, true);
    step(2.5, true);
    expect(table.canEnter(a, 'x')).toBe(true);
    expect(table.canEnter(a, 'y')).toBe(true);
    expect(table.granted(b, 'y')).toBe(false);
  });

  // One that has its turn already, but stands behind somebody who hasn't, only passes through.
  it(`lets a line truck through where nobody else would get on (reverse=${reverse})`, () => {
    const jeepney = cycle(reverse, false, false, 'jeepney', false, false);
    jeepney.step(11, true);
    expect(jeepney.table.canEnter(jeepney.a, 'x')).toBe(false);

    const { table, a, b, step } = cycle(reverse, false, false, 'linetruck', false, false);
    step(9, true);
    expect(table.canEnter(a, 'x')).toBe(false);
    step(11, true);
    expect(table.canEnter(a, 'x')).toBe(true);
    expect(table.canEnter(a, 'y')).toBe(true);
    expect(table.granted(b, 'y')).toBe(false);

    const occupied = cycle(reverse, false, true, 'linetruck', false, false);
    occupied.step(11, true);
    expect(occupied.table.canEnter(occupied.a, 'x')).toBe(false);
  });

  it(`lets a truck through that a visitor has called, and no other of the city's (reverse=${reverse})`, () => {
    const through = (goes: boolean) => {
      const { table, a, b, step } = cycle(reverse, false, false, 'truck', false, false);
      a.service = { id: 'truck', ...(goes && { goes }) };
      step(9, true);
      expect(table.canEnter(a, 'x')).toBe(false);
      step(11, true);
      return [table.canEnter(a, 'x'), table.granted(b, 'y')];
    };
    expect(through(true)).toEqual([true, false]);
    expect(through(false)).toEqual([false, true]);
  });
}

it("lets whoever can't stop between two junctions queue for both from the line of the first", () => {
  const { table, a, b, c, life, moves } = cycle(false, false, false, 'jeepney', true, false);
  /** One second in which the one from the side is at the line of the second junction or in it. */
  const second = (clock: number, side: Mover, inside: boolean) => {
    table.begin(new Set([life]));
    const common = { life, tileKey: 'tile', room: Infinity, ready: true };
    table.request({ ...common, m: a, index: 0, movement: moves.ax, inside: false, atLine: true });
    table.request({ ...common, m: a, index: 0, movement: moves.ay, inside: false, precedingKey: 'x' }); // prettier-ignore
    if (inside)
      table.request({ ...common, m: b, index: 1, movement: moves.by, inside: true, atLine: true });
    if (side !== b)
      table.request({ ...common, m: side, index: 2, movement: moves.by, inside: false, atLine: true }); // prettier-ignore
    table.resolve(clock);
  };
  second(2, b, true);
  // Someone else comes up from the side meanwhile, and is at the line of its only junction.
  second(3, c, true);
  expect(table.canEnter(a, 'x')).toBe(false);
  second(4, c, false);
  expect(table.canEnter(a, 'x')).toBe(true);
  expect(table.granted(a, 'y')).toBe(true);
  expect(table.granted(c, 'y')).toBe(false);
});
