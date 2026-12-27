import { describe, expect, it } from 'vitest';
import type { VisibleAgent } from '../../life/simulate';
import { footAt, GAIT, gaitOf } from './gait';
import { forget } from './known';
import type { Pen } from './pen';

/** Somebody who goes so many m a second up the map for a while, in frames of 1/30 s. */
function walk(id: number, pace: number, seconds: number, size = 0) {
  const degree = 111_000;
  const pen = { size, wide: 0.3, metersPerPx: 0.04, east: 0, south: -degree / 0.04, time: 0 };
  const agent = { kind: 'person', drawSeed: id, lng: 123, lat: 13 };
  return Array.from({ length: seconds * 30 }, (_, i) => {
    pen.time = 100 + i / 30;
    agent.lat = 13 + (pace * i) / 30 / degree;
    const gait = gaitOf(pen as unknown as Pen, agent as VisibleAgent, false);
    forget();
    return { ...gait! };
  });
}

describe('footAt', () => {
  it('goes evenly back on the ground, and ahead again without a jump', () => {
    expect(footAt(0)).toBe(1);
    expect(footAt(GAIT.stands / 2)).toBeCloseTo(0);
    expect(footAt(GAIT.stands)).toBeCloseTo(-1);
    for (let at = 0; at < 1; at += 0.01)
      expect(Math.abs(footAt((at + 0.01) % 1) - footAt(at))).toBeLessThan(0.09);
  });
});

describe('gaitOf', () => {
  it('gets into a stride and out of it bit by bit', () => {
    const far = walk(1, 1.2, 2).map((gait) => gait.far);
    expect(far[0]).toBe(0);
    expect(far.at(-1)).toBe(1);
    for (const [i, one] of far.entries()) expect(one - (far[i - 1] ?? 0)).toBeLessThan(0.2);
    // Who only sways never does.
    expect(Math.max(...walk(2, 0.05, 2).map((gait) => gait.far))).toBe(0);
  });

  it('takes no longer a stride than anybody could where characters are large', () => {
    const strides = (size: number) => {
      const at = walk(10 + size, 1.2, 10, size).map((gait) => gait.at);
      return at.filter((one, i) => i && one < at[i - 1]!).length;
    };
    for (const size of [0, 1, 2]) {
      expect(strides(size)).toBeGreaterThanOrEqual(Math.floor((10 * 1.2) / GAIT.longest) - 1);
      expect(strides(size)).toBeLessThan(15);
    }
  });

  it('is nothing without a clock, or for whoever is too small for hands and feet', () => {
    const agent = { kind: 'person', drawSeed: 3, lng: 123, lat: 13 } as VisibleAgent;
    expect(gaitOf({ size: 0, time: 0 } as Pen, agent, false)).toBeUndefined();
    expect(gaitOf({ size: 3, time: 5 } as Pen, agent, false)).toBeUndefined();
  });
});
