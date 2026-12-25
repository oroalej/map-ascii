import { expect, it } from 'vitest';
import { Look, plotLook, shiftOf, toneOf, WORK, type Farm, type PlotLook } from './farms';
import { Front } from './fronts';
import { LAND } from './land';
import { OPEN } from './lay';
import { ACROSS, packBlock, packPlot, PATCH, placeOf, sheetOf } from './plots';
import { farmsOn, farmWith } from './testing';

const look: PlotLook = {
  before: Look.water,
  after: Look.trash,
  front: Front.settle,
  corner: [true, false],
  lane: 8,
  done: 0.25,
};
const packed = (over: Partial<PlotLook> = {}, tone = 0, own = 0) => {
  const to = new Uint8Array(12).fill(7);
  packPlot({ ...look, ...over }, tone, own, to, 2);
  // Only its own two texels.
  expect([...to.subarray(0, 2), ...to.subarray(10)]).toEqual([7, 7, 7, 7]);
  return [...to.subarray(2, 10)] as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
};
const doneOf = ([, , high, low]: number[]) => (high! * 256 + low!) / 65535;

it('packs what covers a plot, how it is worked and how far, as the shader takes it apart', () => {
  const [before, work, , , , , after, there] = packed();
  expect([before, after]).toEqual([Look.water, Look.trash]);
  expect([work & 3, work & 4, work & 8, work >> 4]).toEqual([Front.settle, 4, 0, 8]);
  expect(there).toBe(255);
  expect(packed({ corner: [false, true] })[1] & 12).toBe(8);
  // Not a hand's breadth lost of the longest way through a plot, some 400 m of it.
  for (const done of [0, 0.1, 0.5, 0.77777, 1])
    expect(Math.abs(doneOf(packed({ done })) - done) * 400).toBeLessThan(0.01);
  expect([-1, 2].map((done) => doneOf(packed({ done })))).toEqual([0, 1]);
  expect(packed({}, 0.5, 1).slice(4, 6)).toEqual([128, 255]);
  expect(packed({}, -3, 7).slice(4, 6)).toEqual([0, 255]);
});

it('has room for every look, front and lane there is', () => {
  for (const cover of Object.values(Look)) expect(cover).toBeLessThan(256);
  for (const front of Object.values(Front)) expect(front).toBeLessThan(4);
  for (const { lane } of Object.values(WORK)) {
    expect(Number.isInteger(lane)).toBe(true);
    expect(lane).toBeLessThan(16);
  }
  // Half meters, a byte each.
  expect(LAND.cuts[1][1] * 2).toBeLessThan(256);
  // Nor wider or taller than every phone can hold.
  for (const slots of [1, ACROSS, 60_000]) {
    const { cols, rows } = sheetOf(slots);
    expect((cols / PATCH.cols) * (rows / PATCH.rows)).toBeGreaterThanOrEqual(slots);
    expect(Math.max(cols, rows)).toBeLessThanOrEqual(2048);
  }
});

it('gives every texel of a block to its plots and cuts, two rows for each of its farms', () => {
  const farms = farmsOn(150);
  let turned = 0;
  for (let i = -6; i < 6; i++) {
    const both = [farms.at([OPEN, i, -i], 0), farms.at([OPEN, i, -i], 1)] as [Farm, Farm];
    const asked: string[] = [];
    const texels = packBlock(both, (farm, { row, col }) => {
      asked.push(`${farm.half}${row}${col}`);
      return { ...look, done: (farm.half * 6 + row * 3 + col + 1) / 20 };
    });
    expect(asked.sort()).toHaveLength(12);
    expect(new Set(asked).size).toBe(12);
    const at = (col: number, row: number) => {
      const from = (row * PATCH.cols + col) * 4;
      return [...texels.subarray(from, from + 4)];
    };
    for (const farm of both)
      for (const row of [0, 1] as const) {
        const line = farm.half * 2 + row;
        for (const col of [0, 1, 2]) {
          expect(doneOf(at(col * PATCH.plot, line))).toBeCloseTo((farm.half * 6 + row * 3 + col + 1) / 20, 4); // prettier-ignore
          const [tone, own, after, there] = at(col * PATCH.plot + 1, line);
          expect(tone! / 255).toBeCloseTo(toneOf(farm, farm.plots[row * 3 + col]!), 2);
          expect(after).toBe(look.after);
          expect(own! / 255).toBeCloseTo(farm.plots[row * 3 + col]!.own, 2);
          expect(there).toBe(255);
        }
        const [first, second, border, way] = at(3 * PATCH.plot, line);
        // To the half meter, with nothing lost.
        expect([first! / 2, second! / 2]).toEqual(farm.cuts[row]);
        expect(border! / 2).toBe(farm.border);
        expect(way! > 127).toBe(farm.turned);
      }
    turned += +both[0].turned;
  }
  expect(turned).toBeGreaterThan(2);
  expect(turned).toBeLessThan(10);
});

it('gives every slot a place of its own', () => {
  const { cols, rows } = sheetOf(1000);
  const seen = new Set<string>();
  for (let slot = 0; slot < 1000; slot++) {
    const [x, y] = placeOf(slot);
    expect([x % PATCH.cols, y % PATCH.rows]).toEqual([0, 0]);
    expect(x + PATCH.cols).toBeLessThanOrEqual(cols);
    expect(y + PATCH.rows).toBeLessThanOrEqual(rows);
    seen.add(`${x} ${y}`);
  }
  expect(seen.size).toBe(1000);
});

it('changes a plot or two of a block from one frame to the next, and none that nobody works', () => {
  const farms = farmsOn(150);
  const farm = farmWith('plow', 0, farms);
  const both = ([0, 1] as const).map((half) => farms.at(farm.block, half)) as [Farm, Farm];
  // Early enough on a plot that they are still at it a second later.
  let time = 0;
  while (shiftOf(farm, 'plow', time).rests !== undefined || shiftOf(farm, 'plow', time).since > 300)
    time += 100;
  while (shiftOf(farm, 'plow', time).done === 0) time += 10;
  const packedAt = (time: number) =>
    packBlock(both, (of, plot) =>
      plotLook(of, plot, of.order.indexOf(plot), of === farm ? time : 0),
    );
  const [now, soon] = [packedAt(time), packedAt(time + 1)];
  const texels = new Set<number>();
  now.forEach((byte, i) => byte !== soon[i] && texels.add(i >> 2));
  expect(texels.size).toBe(1);
  expect(packedAt(time)).toEqual(now);
});
