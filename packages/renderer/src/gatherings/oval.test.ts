import type { RuntimeVenue } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { frameAt, laneOut, lapOf, onTrack, outOf, ovalOf, runs, standSide } from './oval';

const track = { center: [0, 0], bearing: 0, length_m: 173, width_m: 86.4, lanes: 8, lane_m: 1.22 } as const; // prettier-ignore
const oval = ovalOf({ ...track, center: [0, 0] });

describe('the oval', () => {
  it('has them stay in their lane all the way round, counterclockwise, at an even pace', () => {
    for (const lane of [0, 7]) {
      const out = laneOut(oval, lane);
      const lap = lapOf(oval, out);
      let turned = 0;
      let last = onTrack(oval, out, 0);
      for (let i = 1; i <= 200; i++) {
        const at = onTrack(oval, out, (lap * i) / 200);
        expect(outOf(oval, at.x, at.y)).toBeCloseTo(out, 6);
        const step = Math.hypot(at.x - last.x, at.y - last.y);
        expect(step).toBeLessThanOrEqual(lap / 200 + 1e-6);
        expect(step).toBeGreaterThan(0.98 * (lap / 200));
        // The way they face is the way they go.
        const way = Math.atan2(at.y - last.y, at.x - last.x);
        expect(Math.cos(way - at.angle)).toBeGreaterThan(0.99);
        // With y down the screen, counterclockwise is the way in which this falls.
        turned += last.x * at.y - last.y * at.x;
        last = at;
      }
      expect(turned).toBeLessThan(0);
      expect(last.x).toBeCloseTo(-out);
      expect(last.y).toBeCloseTo(oval.half);
    }
    // The outer lane is longer: that is what the starts are staggered for.
    expect(lapOf(oval, laneOut(oval, 7)) - lapOf(oval, laneOut(oval, 0))).toBeCloseTo(2 * Math.PI * 7 * 1.22); // prettier-ignore
  });

  it('finishes before the stand, on whichever side that is', () => {
    const venue = (lng: number) => ({ track, stand: { center: [lng, 0] } }) as unknown as RuntimeVenue; // prettier-ignore
    expect([standSide(venue(-0.001)), standSide(venue(0.001))]).toEqual([-1, 1]);
    for (const side of [-1, 1] as const) {
      const at = runs(oval, side, 40, lapOf(oval, 40));
      expect(Math.sign(at.x)).toBe(side);
      expect(outOf(oval, at.x, at.y)).toBeCloseTo(40);
    }
  });

  it('finds the place of a place, however it is turned', () => {
    const frame = frameAt([30, 40], 25);
    const [x, y] = frame.back(...frame.out(5, -8));
    expect([x, y]).toEqual([expect.closeTo(5), expect.closeTo(-8)]);
  });
});
