import { describe, expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import { AREA, areaAround } from './area';
import { CELL, type StreetTile } from './block';
import { orderAt, type Block } from './outage';
import { gridOf, place, streets, type Meters } from './testing/streets';

/** The lamp's street runs 4 m to the south of it. */
const around = (...tiles: StreetTile[]) =>
  areaAround({ at: place([0, 0]), center: place([0, 4]) }, tiles);
const orderOf = (block: Block, at: Meters) => orderAt(block, place(at));
/** Every place in it, in cells of 2 m, and how large and wide it is, m² and m. */
function shapeOf(block: Block) {
  const { size, order } = block;
  const cells = Array.from(order.keys()).filter((cell) => order[cell]);
  const across = cells.map((cell) => (cell % size) * CELL),
    down = cells.map((cell) => Math.floor(cell / size) * CELL);
  const span = (all: number[]) => Math.max(...all) - Math.min(...all) + CELL;
  return { m2: cells.length * CELL ** 2, wide: span(across), deep: span(down) };
}
const { roadMinor, roadMajor, river, rail } = LifeLine;
const BLOCKS = gridOf(roadMinor, 80, 60);

describe('the neighborhood a storm leaves in the dark', () => {
  it.each([
    ['small blocks', BLOCKS],
    ['long ones', gridOf(roadMinor, 160, 50)],
    ['ones at a slant', gridOf(roadMajor, 90, 70, 0.6)],
  ])('is several streets wide: %s', (_, tile) => {
    const { m2, wide, deep } = shapeOf(around(tile));
    expect(m2).toBeGreaterThan(120_000);
    expect(m2).toBeLessThanOrEqual(AREA.most * 1.02);
    for (const meters of [wide, deep]) {
      expect(meters).toBeGreaterThan(330);
      expect(meters).toBeLessThan(560);
    }
  });

  it('takes each block whole, out to the middles of the streets about it', () => {
    const block = around(BLOCKS);
    let [taken, left] = [0, 0];
    for (let x = -240; x <= 240; x += 80)
      for (let y = -26 - 240; y <= 260; y += 60) {
        const order = orderOf(block, [x, y]);
        if (order) taken++;
        else left++;
        for (const [east, south] of [
          [36, 26],
          [-36, 26],
          [36, -26],
          [-36, -26],
        ] as const)
          expect(orderOf(block, [x + east, y + south]), `${x}/${y}`).toBe(order);
      }
    expect([taken > 24, left > 15]).toEqual([true, true]);
  });

  /** Two blocks of 20 by 24 m side by side, and a square of streets as close as the lanes of one road. */
  const SLIVERS = streets(
    ...([-60, -40, -20] as const).map((x): [number, ...Meters[]] => [roadMinor, [x, -56], [x, -32]]), // prettier-ignore
    ...([-56, -32] as const).map((y): [number, ...Meters[]] => [roadMinor, [-60, y], [-20, y]]),
    ...([20, 25, 30] as const).map((x): [number, ...Meters[]] => [roadMinor, [x, -56], [x, 4]]),
    ...Array.from({ length: 12 }, (_, i): [number, ...Meters[]] => [roadMinor, [20, 5 * i - 56], [30, 5 * i - 56]]), // prettier-ignore
  );
  it.each([
    ['of blocks alone', [gridOf(roadMinor, 90, 70, 0.6)]],
    ['with small ones and a road of several lines among them', [BLOCKS, SLIVERS]],
  ])('has nothing in it that stays lit, and is all of one piece: %s', (_, tiles) => {
    const { size, order } = around(...tiles);
    // From a corner of the grid over all that is not in it: whatever is left is a hole.
    const reached = new Set([0]);
    for (const cell of reached)
      for (const next of [cell - 1, cell + 1, cell - size, cell + size])
        if (next >= 0 && next < order.length && !order[next]) reached.add(next);
    expect(order.filter((o) => !o).length).toBe(reached.size);
    const lamp = (size / 2) * size + size / 2;
    const one = new Set([lamp]);
    for (const cell of one)
      for (const next of [cell - 1, cell + 1, cell - size, cell + size])
        if (order[next]) one.add(next);
    expect(order.filter(Boolean).length).toBe(one.size);
  });

  it('goes over main roads and rails, but not over a river', () => {
    const over = (kind: number) => around(BLOCKS, streets([kind, [-500, -90], [500, -90]]));
    for (const kind of [roadMajor, rail]) expect(orderOf(over(kind), [0, -120])).toBeGreaterThan(0);
    for (let x = -240; x <= 240; x += 40) expect(orderOf(over(river), [x, -120])).toBe(0);
    // It has as much ground all the same, on the lamp's side.
    expect(shapeOf(over(river)).m2).toBeGreaterThan(110_000);
  });

  it('ends in straight lots where there are no streets', () => {
    const { m2 } = shapeOf(around(streets([roadMinor, [-500, 4], [500, 4]])));
    expect(m2).toBeGreaterThan(120_000);
    expect(m2).toBeLessThan(AREA.most * 1.02);
    expect(shapeOf(around()).m2).toBeGreaterThan(120_000);
  });

  it('is no smaller at a lamp on the very line of its street', () => {
    const on = areaAround({ at: place([0, 4]), center: place([0, 4]) }, [BLOCKS]);
    expect(shapeOf(on).m2).toBeGreaterThan(120_000);
  });

  it('goes block after block from the lamp outwards, in even steps', () => {
    const block = around(BLOCKS);
    expect(block.steps).toBe(AREA.steps);
    const middles: { order: number; away: number }[] = [];
    for (let x = -240; x <= 240; x += 80)
      for (let y = -26 - 240; y <= 260; y += 60) {
        const order = orderOf(block, [x, y]);
        if (order) middles.push({ order, away: Math.hypot(x, y) });
      }
    expect(orderOf(block, [0, 0])).toBe(1);
    const orders = [...new Set(block.order)].filter(Boolean).sort((a, b) => a - b);
    expect(orders).toHaveLength(AREA.steps);
    expect(orders.at(-1)).toBe(255);
    // Each of them has about as much of the ground, and is farther out than the one before.
    const mean = (order: number) => {
      const those = middles.filter((middle) => middle.order === order);
      expect(those.length).toBeGreaterThan(1);
      return those.reduce((sum, { away }) => sum + away, 0) / those.length;
    };
    const means = orders.map(mean);
    expect(means).toEqual([...means].sort((a, b) => a - b));
  });
});
