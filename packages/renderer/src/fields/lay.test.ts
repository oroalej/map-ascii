import { decodeLay, encodeLay, layUnits, type Lay } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { Ground } from './land';
import { BLOCK, FieldLay, LONG, NEAR, OPEN, ROUND } from './lay';
import { sheetOf } from './plots';
import { ANCHOR, AREA, BENDS, bent, striped } from './testing';

const { lay } = bent;
const BOX = [9000, 9000, 9000 + 40 * 64, 9000 + 32 * 64] as const;
/** So many places all over the bent fields, m. */
const places = (many: number) =>
  Array.from({ length: many }, (_, i): [number, number] => [
    BOX[0] + sample(1, i, 1) * (BOX[2] - BOX[0]),
    BOX[1] + sample(1, i, 2) * (BOX[3] - BOX[1]),
  ]);

describe('land that lies by roads and creeks', () => {
  it('goes by whichever line is the nearest, at its nearest point', () => {
    const strips = new Set<number>();
    /** Points along both lines, a few to a meter. */
    const points = lay.lines.flatMap(({ length }, line) =>
      Array.from({ length: Math.floor(length * 2) + 1 }, (_, i) => ({
        line,
        ...lay.place(line * 2, i / 2, 0),
      })),
    );
    for (const [x, y] of places(400)) {
      const found = lay.find(x, y);
      if (!found) {
        expect(x - BOX[0] < 192 && y - BOX[1] < 256).toBe(true);
        continue;
      }
      const [first, second] = [0, 1].map(
        (line) =>
        points.reduce((off, point) => point.line === line ? Math.min(off, Math.hypot(point.x - x, point.y - y)) : off, Infinity), // prettier-ignore
      ) as [number, number];
      const off = Math.min(first, second);
      strips.add(found.strip);
      if (found.strip === OPEN) {
        expect(off).toBeGreaterThan(NEAR.reach - 1);
        expect(found).toEqual({ strip: OPEN, u: x, v: y });
        continue;
      }
      // Where two are about as near a square may not know the one that is so for less than its corner.
      if (Math.abs(first - second) > 8)
        expect(found.strip >> 1, `${x} ${y}`).toBe(first < second ? 0 : 1);
      // Past the end of a line it goes on as far to its side as it is, however far off the end is.
      const { length } = lay.lines[found.strip >> 1]!;
      if (found.u < 0 || found.u > length) continue;
      expect(found.v - off).toBeLessThan(8);
      expect(found.v - off).toBeGreaterThan(-0.3);
    }
    // Both sides of both, and what is too far from either.
    expect([...strips].sort()).toEqual([-1, 0, 1, 2, 3]);
  });

  it('finds the ground at a place in a strip again', () => {
    for (const [x, y] of places(3000)) {
      const found = lay.find(x, y);
      if (!found) continue;
      const at = lay.place(found.strip, found.u, found.v);
      expect(Math.hypot(at.x - x, at.y - y)).toBeLessThan(0.01);
      // Along a strip its heading is the way it goes, and `v` grows to the side it says.
      const [on, off] = [
        lay.place(found.strip, found.u + 0.01, found.v),
        lay.place(found.strip, found.u, found.v + 0.01),
      ];
      const [cos, sin] = [Math.cos(at.heading), Math.sin(at.heading)];
      expect(((on.x - at.x) * cos + (on.y - at.y) * sin) / 0.01).toBeCloseTo(at.stretch, 1);
      expect(((off.y - at.y) * cos - (off.x - at.x) * sin) / 0.01).toBeCloseTo(at.side, 1);
    }
  });

  it('names every block with ground in a view, and gives each a slot of its own', () => {
    const blocks = lay.blocks(BOX);
    const names = new Set(blocks.map(String));
    expect(names.size).toBe(blocks.length);
    let missed = 0;
    const all = places(4000);
    for (const [x, y] of all) {
      const found = lay.find(x, y);
      if (found && !names.has(String(lay.blockOf(found)))) missed++;
    }
    // But for a sliver between two of the places that are looked at.
    expect(missed / all.length).toBeLessThan(0.002);
    const slots = blocks.map((block) => lay.slotOf(block));
    for (const slot of slots) {
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(lay.slots);
    }
    const lined = blocks.filter(([strip]) => strip !== OPEN).map((block) => lay.slotOf(block));
    expect(new Set(lined).size).toBe(lined.length);
    expect(Math.min(...lined)).toBeGreaterThanOrEqual(ROUND * ROUND);
  });

  it('is the same once it has been in the file', () => {
    // Its bends are whole ones of the file's, as the pipeline makes them, arc by arc.
    const lines = BENDS.lines.map((line) => ({ ...line, bends: line.bends.map(layUnits.bend) }));
    const made: Lay = { ...BENDS, lines };
    const first = new Ground(ANCHOR, made);
    const again = new Ground(ANCHOR, decodeLay(JSON.parse(JSON.stringify(encodeLay(made)))));
    let other = 0;
    for (const [x, y] of places(500)) {
      const [one, two] = [first.lay.find(x, y), again.lay.find(x, y)];
      expect(!one).toBe(!two);
      if (one && two) other += +(one.strip !== two.strip || Math.hypot(one.u - two.u, one.v - two.v) > 3); // prettier-ignore
    }
    expect(other / 500).toBeLessThan(0.02);
  });

  it('fits a texture of 2048 a side, with as many lines as a file may have', () => {
    const line = { from: BENDS.corner, heading: 0, bends: [0, 0, 0] };
    const holds = (count: number) =>
      decodeLay(encodeLay({ ...BENDS, lines: Array.from({ length: count }, () => line) }));
    let count = 1;
    while (count < 5000) {
      try {
        holds(count + 1);
        count++;
      } catch {
        break;
      }
    }
    expect(count).toBeGreaterThan(300);
    expect(sheetOf(new Ground(ANCHOR, holds(count)).lay.slots).rows).toBeLessThanOrEqual(2048);
  });
});

describe('an area of long strips', () => {
  const lay = striped.lay;

  it('is whole long blocks that all run the way the pack says', () => {
    expect(lay.areas).toHaveLength(1);
    const { long, wide, cols, slot } = lay.areaOf(AREA)!;
    expect([long, wide, cols]).toEqual([4 * LONG, 8 * BLOCK, 4]);
    expect(lay.slots).toBe(slot + 4 * 8);
    expect(slot).toBe(bent.lay.slots);
    // 161 degrees round from north: mostly south, a little east.
    const [from, to] = [lay.place(AREA, 100, 300), lay.place(AREA, 200, 300)];
    expect((Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI).toBeCloseTo(161, 6);
    expect(from.stretch).toBe(1);
    const middle = lay.place(AREA, long / 2, wide / 2);
    expect(Math.hypot(middle.x - 10_500, middle.y - 10_000)).toBeLessThan(0.1);
  });

  it('takes all there is in it, whatever line is near, and leaves the rest as it was', () => {
    let within = 0;
    for (const [x, y] of places(3000)) {
      const [found, before] = [lay.find(x, y), bent.lay.find(x, y)];
      if (found?.strip !== AREA) {
        expect(found).toEqual(before);
        continue;
      }
      within++;
      const at = lay.place(AREA, found.u, found.v);
      expect(Math.hypot(at.x - x, at.y - y)).toBeLessThan(1e-6);
      expect(lay.startOf(AREA, lay.blockOf(found)[1])).toBeLessThanOrEqual(found.u);
    }
    // Of 2560 by 2048 m it has 820 by 820.
    expect(within / 3000).toBeCloseTo((820 * 820) / (2560 * 2048), 1);
  });

  it('has a slot of its own for each of its blocks', () => {
    const blocks = lay.blocks(BOX);
    const own = blocks.filter(([strip]) => strip === AREA);
    expect(own).toHaveLength(4 * 8);
    const lined = blocks.filter(([strip]) => strip !== OPEN).map((block) => lay.slotOf(block));
    expect(new Set(lined).size).toBe(lined.length);
    expect(Math.max(...lined)).toBeLessThan(lay.slots);
  });

  it('is nothing where the city has no lay to tell where its fields are', () => {
    expect(new FieldLay(undefined, undefined, { areas: [{ middle: [0, 0], bearing: 0, size: [500, 500] }] }).areas).toEqual([]); // prettier-ignore
  });
});

describe('land with no lay', () => {
  it('is straight, along the map', () => {
    const plain = new FieldLay();
    expect(plain.find(-3, 250)).toEqual({ strip: OPEN, u: -3, v: 250 });
    expect(plain.blockOf(plain.find(-3, 250)!)).toEqual([OPEN, -1, 2]);
    expect(plain.blocks([-10, 0, 10, 10])).toEqual([
      [OPEN, -1, 0],
      [OPEN, 0, 0],
    ]);
    expect(plain.place(OPEN, 5, 6)).toMatchObject({ x: 5, y: 6, heading: 0, side: 1 });
  });

  it('has the same slot for a block once round', () => {
    const plain = new FieldLay();
    expect(plain.slots).toBe(ROUND * ROUND);
    for (const [i, j] of [
      [0, 0],
      [-1, 7],
      [79, -80],
    ] as const) {
      const slot = plain.slotOf([OPEN, i, j]);
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(plain.slots);
      expect(plain.slotOf([OPEN, i + ROUND, j - 2 * ROUND])).toBe(slot);
    }
    expect(BLOCK).toBeCloseTo(102.4, 9);
  });
});
