import { describe, expect, it } from 'vitest';
import type { Spot } from '../../fields/land';
import { onGround } from '../lanes';
import { insideOf } from '../sheet';
import { CUTS, cutUniforms, HARVEST, harvestClock, harvestersAt, layHarvest } from './harvest';

/** 330 m by 300 m with a corner off, whose rows run a little aslant. */
const RING: Spot[] = [[0, 0], [330, 20], [330, 300], [60, 320], [10, 200]]; // prettier-ignore
const DAY = (HARVEST.hours[1] - HARVEST.hours[0]) * 60;

describe('the harvest', () => {
  const laid = layHarvest(RING, 1.45);

  it('takes as many as are through by the evening, and few for a small field', () => {
    expect(laid.lands).toHaveLength(2);
    expect(laid.speed).toBeGreaterThanOrEqual(HARVEST.slow);
    expect(laid.speed).toBeLessThanOrEqual(HARVEST.speed);
    expect(harvestersAt(laid, 0).every(({ goes }) => !goes)).toBe(true);
    expect(harvestersAt(laid, DAY / 2).every(({ goes }) => goes)).toBe(true);
    expect(harvestersAt(laid, DAY).every(({ goes }) => !goes)).toBe(true);
    expect(layHarvest([[0, 0], [120, 0], [120, 70], [0, 70]], 0).lands).toHaveLength(1); // prettier-ignore
    // One that is far too large for them has them hurry, and one without room for a turn has nobody.
    expect(layHarvest([[0, 0], [900, 0], [900, 900], [0, 900]], 0).speed).toBeGreaterThan(2); // prettier-ignore
    expect(
      layHarvest(
        [
          [0, 0],
          [9, 0],
          [9, 9],
          [0, 9],
        ],
        0,
      ).lands,
    ).toEqual([]);
  });

  it('keeps them in the field, and never lets one jump', () => {
    let before: Spot[] | undefined;
    for (let t = 0; t < DAY; t += 3) {
      const now = harvestersAt(laid, t).map(({ at }) => onGround(laid, at));
      now.forEach((at, i) => {
        expect(insideOf(RING, ...at)).toBeGreaterThan(0);
        const [x, y] = before?.[i] ?? at;
        expect(Math.hypot(at[0] - x, at[1] - y)).toBeLessThan(3 * laid.speed + 0.05);
      });
      before = now;
    }
  });

  it('leaves no strip out between two, as the ground is drawn from their places', () => {
    // A wedge from its right side almost to the left one: no strip is long enough at its tip.
    const bay: Spot[] = [[0, 0], [200, 0], [200, 45], [12, 60], [200, 75], [200, 200], [0, 200]]; // prettier-ignore
    const field = layHarvest(bay, 0);
    const places = field.lands.flatMap(({ strips }) => strips.map(({ v }) => (v - field.first) / CUTS.strip - 0.5)); // prettier-ignore
    places.forEach((place, i) => expect(place).toBeCloseTo(places[0]! + i));
    for (let t = 60; t < DAY; t += 211)
      for (const { at } of harvestersAt(field, t))
        expect(insideOf(bay, ...onGround(field, at))).toBeGreaterThan(0);
  });

  it('ends what is cut at the reel ahead of each', () => {
    let ends = 0;
    for (let t = 50; t < DAY; t += 97) {
      const { u_lands: lands, u_dirs: dirs } = cutUniforms(laid, t);
      harvestersAt(laid, t).forEach(({ at, way }, i) => {
        // Not while it turns.
        if (Math.abs(way[0]) < 0.999) return;
        const [done, front] = [lands[4 * i + 2]!, lands[4 * i + 3]!];
        const strip = laid.lands[i]!.strips[done];
        if (!strip || Math.abs(strip.v - at[1]) > 0.01) return;
        expect(front).toBeCloseTo(at[0] - dirs[i]! * CUTS.tool, 1);
        ends++;
      });
    }
    expect(ends).toBeGreaterThan(300);
  });

  it('goes by the hour that the visitor picked, and stands still before and after work', () => {
    const at = (hour: number, time = 0) => harvestClock({ time, minutes: hour * 60 });
    expect([at(5), at(8), at(12), at(20)]).toEqual([0, 0, 4 * 3600, DAY]);
    expect(at(12, 60) - at(12)).toBe(60);
    expect(harvestClock({ time: 1000 + 9 * 3600, minutes: 0, midnight: 1000 })).toBe(3600);
    expect(harvestClock({ time: 1000 + 3600, minutes: 0, midnight: 1000 })).toBe(0);
  });
});
