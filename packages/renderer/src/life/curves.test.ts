import { describe, expect, it } from 'vitest';
import { curveCorners, curvePose, fillet, type Pose } from './curves';

const pm = 2;
const pose = (): Pose => ({ x: 0, y: 0, hx: 0, hy: 0 });

/** Headings along a curve, from its start to its end, in radians. */
function headings(c: NonNullable<ReturnType<typeof fillet>>, steps = 40) {
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = curvePose(c, -c.before + ((c.before + c.after) * i) / steps, pose());
    out.push(Math.atan2(p.hy, p.hx));
  }
  return out;
}

describe('corner curves', () => {
  it('refuses a curve whose offset tangents meet beyond its ends', () => {
    // A shallow bend where the lane moves 0.7 m sideways: the offset lines cross far past the
    // curve's span, which used to loop the heading round.
    const angle = (8 * Math.PI) / 180;
    expect(
      fillet(0, 0, 1, 0, Math.cos(angle), Math.sin(angle), 3 * pm, 3 * pm, 2.5 * pm, 1.8 * pm, pm),
    ).toBeUndefined();
  });

  it('turns smoothly, never further than the corner', () => {
    const c = fillet(0, 0, 1, 0, 0, 1, 8 * pm, 8 * pm, 2 * pm, 2 * pm, pm)!;
    const h = headings(c);
    for (let i = 1; i < h.length; i++) {
      const step = h[i]! - h[i - 1]!;
      expect(step).toBeGreaterThanOrEqual(-1e-9);
      expect(step).toBeLessThan(0.2);
    }
    expect(h[0]).toBeCloseTo(0);
    expect(h.at(-1)).toBeCloseTo(Math.PI / 2);
  });

  it('can run on past its vertex before turning, meeting both straights', () => {
    // A left turn from the left of the incoming road into the right lane of the outgoing one.
    const c = fillet(0, 0, 1, 0, 0, -1, 1 * pm, 9 * pm, -3.5 * pm, 2 * pm, pm)!;
    expect(c).toBeDefined();
    const start = curvePose(c, -c.before, pose()),
      end = curvePose(c, c.after, pose());
    expect(start.x / pm).toBeCloseTo(-1);
    expect(start.y / pm).toBeCloseTo(-3.5);
    expect(start.hx).toBeCloseTo(1);
    expect(end.y / pm).toBeCloseTo(-9);
    expect(end.hy).toBeCloseTo(-1);
  });

  it('are touched all along by the line through their corners', () => {
    const angle = (70 * Math.PI) / 180;
    // One that turns evenly, and one that does most of its turning at its start.
    for (const [before, after] of [
      [8, 8],
      [3, 9],
    ] as const) {
      const c = fillet(
        ...([0, 0, 1, 0, Math.cos(angle), Math.sin(angle)] as const),
        ...([before * pm, after * pm, 0, 0, pm] as const),
      )!;
      const corners = curveCorners(c, 5);
      const line = [curvePose(c, -c.before, pose()), ...corners, curvePose(c, c.after, pose())];
      const turned = line.slice(1).map((b, i) => Math.atan2(b.y - line[i]!.y, b.x - line[i]!.x));
      // It sets off along the curve's start, ends along its end, and turns as much at each corner.
      turned.forEach((heading, i) => expect(heading).toBeCloseTo((angle * i) / 5));
      const along = Array.from({ length: 101 }, (_, i) =>
        curvePose(c, -c.before + ((c.before + c.after) * i) / 100, pose()),
      );
      for (const { x, y } of corners)
        expect(Math.min(...along.map((q) => Math.hypot(q.x - x, q.y - y))) / pm).toBeLessThan(0.25);
      const ats = [-c.before, ...corners.map(({ at }) => at), c.after];
      for (let i = 1; i < ats.length; i++) expect(ats[i]).toBeGreaterThan(ats[i - 1]!);
    }
  });
});
