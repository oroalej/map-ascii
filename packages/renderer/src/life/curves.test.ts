import { describe, expect, it } from 'vitest';
import {
  bendReaches,
  cornerCurve,
  cornerPose,
  curveCorners,
  curvePose,
  fillet,
  type Pose,
} from './curves';
import { FILLET } from './config';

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

const DEG = Math.PI / 180;
/** A road that comes in along +x and turns `angle` degrees right at the origin. */
const corner = (
  angle: number,
  before: number,
  after: number,
  { round = false, shiftIn = 0, shiftOut = 0 } = {},
) => {
  const a = angle * DEG;
  return cornerCurve(
    0,
    0,
    1,
    0,
    Math.cos(a),
    Math.sin(a),
    before * pm,
    after * pm,
    round,
    shiftIn * pm,
    shiftOut * pm,
  );
};
/** Its poses at even steps along the route, `offset` metres right of it. */
const drive = (c: ReturnType<typeof corner>, offset = 0, steps = 200) =>
  Array.from({ length: steps + 1 }, (_, i) =>
    cornerPose(c, -c.before + ((c.before + c.after) * i) / steps, offset * pm, pose()),
  );
const heading = (p: Pose) => Math.atan2(p.hy, p.hx) / DEG;
const turned = (a: Pose, b: Pose) => Math.atan2(a.hx * b.hy - a.hy * b.hx, a.hx * b.hx + a.hy * b.hy) / DEG; // prettier-ignore

describe('a road through its corners', () => {
  it.each([1, 10, 45, 90, -120])('runs where the drawn road does at %s degrees', (angle) => {
    const a = angle * DEG;
    const drawn = Math.abs(angle) < FILLET.minAngle ? undefined : fillet(0, 0, 1, 0, Math.cos(a), Math.sin(a), 8 * pm, 8 * pm, 0, 0, pm); // prettier-ignore
    const poses = drive(corner(angle, 8, 8));
    for (let i = 0; drawn && i <= 20; i++) {
      const at = curvePose(drawn, -drawn.before + ((drawn.before + drawn.after) * i) / 20, pose());
      expect(Math.min(...poses.map((p) => Math.hypot(p.x - at.x, p.y - at.y)))).toBeLessThan(0.1);
    }
    expect(poses[0]!.x).toBeCloseTo(-8 * pm);
    expect(heading(poses[0]!)).toBeCloseTo(0);
    expect(poses.at(-1)!.x).toBeCloseTo(8 * pm * Math.cos(a));
    expect(heading(poses.at(-1)!)).toBeCloseTo(angle);
  });

  it.each([
    [90, 8, 8],
    [130, 6, 6],
    [100, 3, 12],
  ])('is driven at an even pace round %s degrees, %s m before to %s m after', (...at) => {
    const poses = drive(corner(...at), 0, 40);
    const steps = poses.slice(1).map((p, i) => Math.hypot(p.x - poses[i]!.x, p.y - poses[i]!.y));
    const mean = steps.reduce((sum, step) => sum + step) / steps.length;
    expect(Math.min(...steps) / mean).toBeGreaterThan(0.94);
    expect(Math.max(...steps) / mean).toBeLessThan(1.06);
  });

  it.each([
    [30, false],
    [90, false],
    [90, true],
    [140, true],
  ])('reports the tightest it turns, at %s degrees', (angle, round) => {
    const c = corner(angle, 8, 8, { round });
    const poses = drive(c, 0, 400);
    const least = Math.min(
      ...poses.slice(1).map((p, i) => {
        const back = poses[i]!;
        return Math.hypot(p.x - back.x, p.y - back.y) / Math.abs(turned(back, p) * DEG);
      }),
    );
    expect(c.radius / least).toBeGreaterThan(0.97);
    expect(c.radius / least).toBeLessThan(1.03);
  });

  it('turns no tighter than an arc at a junction', () => {
    const arc = 8 / Math.tan(45 * DEG);
    expect(corner(90, 8, 8, { round: true }).radius / pm).toBeGreaterThan(0.95 * arc);
    expect(corner(90, 8, 8).radius / pm).toBeLessThan(0.75 * arc);
  });

  // Offset lanes that cross within the corner, past one end of it, and nowhere near it.
  it.each([
    [90, 2, 2],
    [90, -3.5, 1.5],
    [90, 3, -3],
    [60, 6, -4],
    [2, 2, 1.8],
    [5, 1, 3],
    [-40, 3, 0],
  ])('takes a lane from %3$s to %4$s m right round %s degrees', (angle, shiftIn, shiftOut) => {
    const a = angle * DEG;
    const c = corner(angle, 6, 6, { shiftIn, shiftOut });
    const poses = drive(c);
    const start = poses[0]!,
      end = poses.at(-1)!;
    expect(start.x / pm).toBeCloseTo(-6);
    expect(start.y / pm).toBeCloseTo(shiftIn);
    expect(heading(start)).toBeCloseTo(0);
    expect(end.x / pm).toBeCloseTo(6 * Math.cos(a) - shiftOut * Math.sin(a));
    expect(end.y / pm).toBeCloseTo(6 * Math.sin(a) + shiftOut * Math.cos(a));
    expect(heading(end)).toBeCloseTo(angle);
    // Never round and round, nor a jump on the way.
    for (let i = 1; i < poses.length; i++)
      expect(Math.abs(turned(poses[i - 1]!, poses[i]!))).toBeLessThan(6);
    const whole = poses.slice(1).reduce((sum, p, i) => sum + Math.abs(turned(poses[i]!, p)), 0);
    expect(whole).toBeLessThan(Math.abs(angle) + 180);
  });
});

describe('how far each bend of a line runs', () => {
  /** A line that turns by `turns` degrees after each of its `legs`, metres. */
  const line = (legs: number[], turns: number[]) => {
    const points = [0, 0];
    let x = 0,
      y = 0,
      h = 0;
    legs.forEach((leg, i) => {
      x += Math.cos(h) * leg * pm;
      y += Math.sin(h) * leg * pm;
      points.push(x, y);
      h += (turns[i] ?? 0) * DEG;
    });
    return [...bendReaches(points, pm)].map((reach) => reach / pm);
  };

  it('never lets two bends overlap, nor run on past `FILLET.maxM`', () => {
    const legs = [30, 4, 7, 1.5, 12, 40],
      reaches = line(legs, [20, -80, 5, 60, -3]);
    legs.forEach((leg, i) => {
      // The ends hold what is left for a corner there.
      expect(reaches[i]! + reaches[i + 1]!).toBeLessThanOrEqual(leg + 1e-9);
      if (i) expect(reaches[i]).toBeGreaterThan(0);
      if (i) expect(reaches[i]).toBeLessThanOrEqual(FILLET.maxM);
    });
  });

  it('shares a segment by how far each bend turns', () => {
    const [, sharp, sharper] = line([40, 6, 40], [60, 100]);
    expect(sharp! + sharper!).toBeCloseTo(6);
    expect(sharper).toBeGreaterThan(sharp!);
    // A gentle bend needs little of it.
    const [, gentle, tight] = line([40, 6, 40], [3, 60]);
    expect(gentle).toBeLessThan(1);
    expect(tight).toBeGreaterThan(5);
    expect(gentle! / Math.tan(1.5 * DEG)).toBeGreaterThanOrEqual(FILLET.easyRadiusM - 1e-9);
  });

  it('hands on what a bend cannot use because of its other side', () => {
    // The 80-degree bend is held to its short side, so the 40-degree one gets the rest.
    const [, first, second, third] = line([40, 2, 12, 40], [80, 80, 40]);
    expect(first).toBeCloseTo(1);
    expect(second).toBeCloseTo(1);
    expect(third).toBeCloseTo(10);
  });

  it('leaves a corner at either end what its bends do not take', () => {
    const [first, bend, last] = line([20, 5], [30]);
    expect(first).toBeCloseTo(20 - bend!);
    expect(last).toBeCloseTo(5 - bend!);
    expect(line([9], [])).toEqual([4.5, 4.5]);
    expect(line([5, 5], [0])).toEqual([5, 0, 5]);
  });
});
