import type { TilledField } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { Spot } from '../../fields/land';
import { onGround } from '../lanes';
import { insideOf } from '../sheet';
import { layField, TILL, tillageAt, tillClock } from './lands';

/** A field of 200 m by 160 m with its corners cut, whose strips run north-east. */
const field: TilledField = {
  ring: [[0, 30], [40, 0], [200, 0], [200, 130], [170, 160], [0, 160]], // prettier-ignore
  way: -0.6,
  worked: true,
  lies: 'plowed',
};
const laid = layField(field, ([x, y]) => [x + 1000, y + 500]);
const inside = ([x, y]: Spot) =>
  field.ring.reduce((is, [ax, ay], i, ring) => {
    const [bx, by] = ring[(i || ring.length) - 1]!;
    const [px, py] = [x - 1000, y - 500];
    return ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax ? !is : is;
  }, false);

describe('tillageAt', () => {
  it('keeps the tractors in the field, and never lets one jump', () => {
    let before: Spot[] | undefined;
    for (let t = 0; t < 2.2 * laid.seconds; t += 0.5) {
      const now = tillageAt(laid, t).tractors.map(({ at }) => onGround(laid, at));
      for (const at of now) expect(inside(at)).toBe(true);
      now.forEach((at, i) => {
        const [x, y] = before?.[i] ?? at;
        expect(Math.hypot(at[0] - x, at[1] - y)).toBeLessThan(0.5 * TILL.moves + 0.05);
      });
      before = now;
    }
  });

  it('has them turn inside the field, also where its edge runs aslant', () => {
    const ring: [number, number][] = [[0, 90], [70, 0], [230, 25], [260, 120], [150, 210], [20, 170]]; // prettier-ignore
    for (const way of [0.2, 1, 2.3]) {
      const one = layField({ ring, way, worked: true, lies: 'plowed' }, (at) => at);
      let least = Infinity;
      for (let t = 0; t < one.seconds; t += 1)
        for (const { at } of tillageAt(one, t).tractors)
          least = Math.min(least, insideOf(ring, ...onGround(one, at)));
      expect(least).toBeGreaterThan(0);
    }
  });

  it('ends each furrow at the tool of its tractor', () => {
    let ends = 0;
    for (let t = 0; t < laid.seconds; t += 7.3) {
      const { tilths, tractors } = tillageAt(laid, t);
      for (const { does, at, way, works } of tractors) {
        if (!works) continue;
        const tilth = tilths.find(({ after }) => after === does)!;
        const land = laid.lands[tilths.indexOf(tilth)]!;
        expect(land.strips[tilth.done]!.v).toBeCloseTo(at[1], 3);
        expect(tilth.front).toBeCloseTo(at[0] - tilth.dir * TILL.tool, 1);
        expect(way[0] * tilth.dir).toBeGreaterThan(0.99);
        ends++;
      }
    }
    expect(ends).toBeGreaterThan(100);
  });

  it('goes on from what the last round left', () => {
    const end = tillageAt(laid, laid.seconds - 1).tilths,
      next = tillageAt(laid, laid.seconds + 1).tilths;
    end.forEach(({ after, done }, i) => {
      expect(done).toBe(laid.lands[i]!.strips.length);
      expect(next[i]).toMatchObject({ before: after, done: 0 });
    });
    expect(new Set(next.map(({ after }) => after)).size).toBe(3);
  });
});

describe('tillClock', () => {
  it('stands still at night and goes on in the morning', () => {
    const midnight = 1_700_000_000 - (1_700_000_000 % 86400) - 8 * 3600;
    const at = (day: number, hour: number) => tillClock(midnight + (day * 24 + hour) * 3600, 0, midnight + day * 86400); // prettier-ignore
    expect(at(0, 20)).toBe(at(0, 23));
    expect(at(1, 5.5)).toBe(at(0, 20));
    expect(at(1, 6.5) - at(1, 5.5)).toBe(3600);
  });
});
