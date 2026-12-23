import { describe, expect, it } from 'vitest';
import { bendReaches, cornerCurve, cornerPose, curvePose } from '../life/curves';
import {
  bendRoads,
  buildingsNear,
  onSegment,
  restoreJoints,
  roomBeside,
  roundLine,
} from './road-lines';

type Point = { x: number; y: number };
const p = (x: number, y: number): Point => ({ x, y });
const on = (line: readonly Point[], { x, y }: Point) => line.some((q) => q.x === x && q.y === y);
/** How far a point is from a line. */
const off = (q: Point, line: readonly Point[]) =>
  Math.min(...line.slice(1).map((b, i) => onSegment(q, line[i]!, b).off));
/** How much a line turns at each of its points but the two ends, radians. */
const turns = (line: readonly Point[]) =>
  line.slice(2).map((c, i) => {
    const [a, b] = [line[i]!, line[i + 1]!];
    const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
  });

describe('lost joints', () => {
  const through = [p(100, 100), p(900, 110)];

  it('come back where a street ends on another that lost their shared point', () => {
    const side = [p(500, 106), p(500, 400)];
    const [joined, same] = restoreJoints([through, side]);
    expect(joined).toEqual([p(100, 100), p(500, 106), p(900, 110)]);
    // What needs nothing is not copied.
    expect(same).toBe(side);
  });

  it('come back once where several streets end together', () => {
    const at = p(500, 104);
    const [joined] = restoreJoints([through, [at, p(400, 400)], [p(600, 400), at]]);
    expect(joined).toEqual([p(100, 100), at, p(900, 110)]);
  });

  it('come back on a crossing where one of the two kept the point', () => {
    const crossing = [p(480, -20), p(500, 104), p(540, 300)];
    expect(restoreJoints([through, crossing])[0]).toEqual([p(100, 100), p(500, 104), p(900, 110)]);
    // A bend that only touches the street is not a crossing.
    const beside = [p(400, 300), p(500, 106), p(600, 300)];
    expect(restoreJoints([through, beside])[0]).toBe(through);
  });

  it('are one point with a bend of the street’s own right beside them', () => {
    const bent = [p(100, 100), p(501, 104), p(900, 300)],
      side = [p(500, 105), p(400, 400)];
    for (const [bend, end] of [
      restoreJoints([bent, side]),
      restoreJoints([side, bent]).reverse(),
    ] as const) {
      expect(bend).toHaveLength(3);
      expect(bend![1]).toEqual(end![0]);
    }
    // One that a third street meets already stays.
    const [kept] = restoreJoints([bent, side, [p(501, 104), p(600, 0)]]);
    expect(on(kept!, p(501, 104))).toBe(true);
  });

  it('are not made up where a flyover passes with no point of either street', () => {
    const flyover = [p(500, -20), p(500, 300)];
    const lines = [through, flyover];
    restoreJoints(lines).forEach((line, i) => expect(line).toBe(lines[i]));
  });

  it('are not made up for a street that stops short, or that the archive cut', () => {
    const wide = [p(-80, 100), p(4176, 100)],
      tall = [p(4000, -80), p(4000, 4176)];
    for (const side of [
      [p(500, 103), p(500, 400)],
      // Its end is only where its tile stops.
      [p(4176, 101), p(4100, 400)],
      [p(-80, 101), p(300, 400)],
    ])
      expect(restoreJoints([wide, side])[0]).toBe(wide);
    expect(restoreJoints([tall, [p(4001, -80), p(4100, 400)]])[0]).toBe(tall);
    // One that ends in the tile's buffer is there all the same.
    expect(restoreJoints([wide, [p(4150, 101), p(4100, 400)]])[0]).toHaveLength(3);
  });

  it('ignores the points that lines only have for crossing the tile’s edge', () => {
    // Two streets leaving the tile side by side: the one's point there is on the other.
    const a = [p(3900, 100), p(4096, 200), p(4176, 230)],
      b = [p(3900, 300), p(4120, 160)];
    expect(restoreJoints([a, b])[1]).toBe(b);
  });

  it('keeps repeated points, for those who count on them', () => {
    const line = [p(100, 100), p(100, 100), p(900, 100)];
    expect(restoreJoints([line, [p(500, 100), p(500, 400)]])[0]).toEqual([
      ...line.slice(0, 2),
      ...[p(500, 100), p(900, 100)],
    ]);
  });
});

describe('the curve at a bend', () => {
  /** m a unit. */
  const unit = 0.15;
  const smooth = { step: Math.PI / 18, off: 0.2 };
  const corner = [p(1000, 1000), p(1400, 1000), p(1400, 1500)];

  it('is the one a vehicle in the middle of the street takes', () => {
    for (const line of [
      corner,
      [p(1000, 1000), p(1080, 1010), p(1100, 1200)],
      [p(1000, 1000), p(1400, 1000), p(1700, 1150)],
      // Bends that share the way between them by how far each turns.
      [p(1000, 1000), p(1200, 1000), p(1230, 1060), p(1230, 1100), p(1400, 1200), p(1500, 1200)],
    ]) {
      const reaches = bendReaches(
        line.flatMap(({ x, y }) => [x, y]),
        1 / unit,
      );
      const [path] = bendRoads([line], unit);
      const { points } = roundLine(path!, unit, smooth);
      for (let i = 1; i < line.length - 1; i++) {
        const [a, b, c] = line.slice(i - 1) as [Point, Point, Point];
        const [into, out] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
        const reach = reaches[i]!;
        const driven = cornerCurve(
          ...([b.x, b.y, (b.x - a.x) / into, (b.y - a.y) / into] as const),
          ...([(c.x - b.x) / out, (c.y - b.y) / out, reach, reach] as const),
        );
        expect(path!.bends[i]!.curve.before).toBeCloseTo(reach);
        for (let share = -1; share <= 1; share += 0.05) {
          const pose = cornerPose(driven, share * reach, 0, { x: 0, y: 0, hx: 0, hy: 0 });
          expect(off(pose, points) * unit).toBeLessThan(0.15);
        }
      }
    }
  });

  it('shares a street out as traffic does, from one that meets it to the next', () => {
    // A gentle bend 8 m before a sharp one, and a side street halfway between them.
    const bent = [p(1000, 1000), p(1400, 1000), p(1470, 1030), p(1540, 1060), p(1540, 1400)];
    const reach = (lines: Point[][], at: number) =>
      bendRoads(lines, unit)[0]!.bends[at]!.curve.before * unit;
    const alone = reach([bent], 3);
    expect(alone).toBeGreaterThan(8);
    // There a street begins and ends for its traffic, which keeps room for the turn.
    const met = reach([bent, [p(1470, 1030), p(1600, 800)]], 3);
    expect(met).toBeLessThan(5);
    const [last] = bendReaches([1470, 1030, 1540, 1060, 1540, 1400], 1 / unit).slice(1);
    expect(met).toBeCloseTo(last! * unit);
  });

  it('is one curve for two streets, no longer than either has room for', () => {
    // Traffic keeps half of a street without bends for the corner at its other end.
    const long = [p(1000, 1000), p(1400, 1000)],
      short = [p(1400, 1000), p(1400, 1040)];
    for (const lines of [
      [long, short],
      [short, long],
      [[...long].reverse(), short],
    ]) {
      const met = bendRoads(lines, unit).flatMap(({ bends }) => bends.filter((b) => !!b));
      expect(met).toHaveLength(2);
      for (const { curve } of met) expect(curve.before).toBeCloseTo(20);
    }
  });

  it('turns a little at a time, and leaves the straights where they were', () => {
    const { points, at } = roundLine(bendRoads([corner], unit)[0]!, unit, smooth);
    expect(points[0]).toEqual(corner[0]);
    expect(points.at(-1)).toEqual(corner[2]);
    // It leaves along the street, not at an angle to it.
    expect(points[1]!.y).toBeCloseTo(1000);
    expect(points.at(-2)!.x).toBeCloseTo(1400);
    expect(Math.max(...turns(points))).toBeLessThanOrEqual(smooth.step + 1e-9);
    // Where each comes on the street's own line, so that its width and paint can follow.
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(900);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]!);
    // Halfway round the bend is at its corner.
    expect(at[(at.length - 1) / 2]).toBeCloseTo(400);
  });

  it('leaves a bend so gentle that no one would tell', () => {
    const [path] = bendRoads([[p(1000, 1000), p(1400, 1000), p(1800, 1020)]], unit);
    expect(path!.bends.every((bend) => !bend)).toBe(true);
    // In a coarse tile that is one that moves its line by less than a unit.
    expect(bendRoads([corner], 3)[0]!.bends[1]).toBeDefined();
    expect(bendRoads([corner], 4)[0]!.bends[1]).toBeUndefined();
  });

  it('keeps its corner for those who need no closer line', () => {
    // Its middle is 0.33 m from the corner.
    const [path] = bendRoads([[p(1000, 1000), p(1400, 1000), p(1800, 1053)]], unit);
    expect(roundLine(path!, unit, smooth).points.length).toBeGreaterThan(3);
    expect(roundLine(path!, unit, { ...smooth, off: 0.4 }).points).toEqual(path!.points);
  });

  it('is shared by two streets that only go on as each other', () => {
    const middle = curvePose(bendRoads([corner], unit)[0]!.bends[1]!.curve, 0, {
      ...{ x: 0, y: 0, hx: 0, hy: 0 },
    });
    const lines = [corner.slice(0, 2), corner.slice(1)];
    for (const [first, second] of [lines, lines.map((line) => [...line].reverse())]) {
      const paths = bendRoads([first!, second!], unit);
      const [a, b] = paths.map((path) => roundLine(path, unit, smooth).points);
      expect(a!.filter((q) => on(b!, q))).toEqual([p(middle.x, middle.y)]);
      expect(on(a!, corner[1]!) || on(b!, corner[1]!)).toBe(false);
      // Neither turns there, so that the one goes on straight as the other.
      const whole = [...a!, ...b!.filter((q) => !on(a!, q))].sort((q, r) => q.x + q.y - r.x - r.y);
      expect(Math.max(...turns(whole))).toBeLessThanOrEqual(smooth.step + 1e-9);
    }
  });

  it('is not for a corner where others meet, nor one on the tile’s edge', () => {
    const none = (lines: Point[][]) =>
      bendRoads(lines, unit).every(({ bends }) => bends.every((bend) => !bend));
    expect(none([corner, [corner[1]!, p(1600, 800)]])).toBe(true);
    expect(none([corner.slice(0, 2), corner.slice(1), [corner[1]!, p(1600, 800)]])).toBe(true);
    // The next tile sees another line beyond it.
    expect(none([[p(3900, 1000), p(4096, 1000), p(4100, 1500)]])).toBe(true);
    // Two streets that the archive cut at one point go on apart.
    const end = p(4176, 1000);
    expect(
      none([
        [p(4000, 900), end],
        [p(4100, 1100), end],
      ]),
    ).toBe(true);
    // What rounding left no length has no way to go on.
    expect(none([corner.slice(0, 2), [corner[1]!]])).toBe(true);
    expect(none([corner])).toBe(false);
  });

  it('is as wide where the archive cut its street as in the tile that has all of it', () => {
    const cut = [p(3600, 1000), p(4100, 1000), p(4176, 1076)];
    const whole = [p(3600, 1000), p(4100, 1000), p(5100, 2000)];
    const curve = (line: Point[]) => bendRoads([line], 0.05)[0]!.bends[1]!.curve;
    expect(curve(cut).before).toBeCloseTo(200);
    expect(curve(cut).before).toBeCloseTo(curve(whole).before);
  });

  it('is as wide as there is room for, and never none for want of it', () => {
    const reach = (clear: Parameters<typeof bendRoads>[2]) =>
      bendRoads([corner], unit, clear)[0]!.bends[1]!.curve.before * unit;
    expect(reach(() => true)).toBeCloseTo(10);
    expect(reach((curve) => curve.before * unit < 6)).toBeCloseTo(5);
    expect(reach(() => false)).toBeCloseTo(2.5);
    // Two streets that share a bend are asked about together, so that they keep to one curve.
    const asked: (readonly number[])[] = [];
    bendRoads([corner.slice(0, 2), corner.slice(1)], unit, (_, lines) => !!asked.push(lines));
    expect(asked.map((lines) => [...lines].sort())).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it('has room unless a building is where vehicles pass on the inside', () => {
    const { curve } = bendRoads([corner], unit)[0]!.bends[1]!;
    const house = (x: number, y: number, size = 30) => [
      [p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)],
    ];
    const room = (x: number, y: number, width = 6) =>
      roomBeside(buildingsNear([house(3000, 3000), house(x, y)], unit), unit)(curve, width);
    // The bend turns right, about a corner at 1400, 1000: its inside is below and to the left.
    expect(room(1345, 1025)).toBe(false);
    expect(room(1345, 1045)).toBe(true);
    expect(room(1345, 1045, 14)).toBe(false);
    expect(room(1390, 980)).toBe(true);
    // Nor does it matter where a unit is more than what is left beside them.
    expect(roomBeside(buildingsNear([house(1345, 1025)], 0.6), 0.6)(curve, 6)).toBe(true);
  });

  it('is not followed on the inside of a bend too tight for it', () => {
    const [path] = bendRoads([[p(1000, 1000), p(1040, 1000), p(1040, 1040)]], unit);
    const corners = (beside: number) =>
      roundLine(path!, unit, { ...smooth, step: Math.PI / 6 }, beside).points;
    // It turns to the right: left of it there is all the room.
    expect(corners(30).length).toBeGreaterThan(3);
    expect(corners(-30)).toEqual(path!.points);
  });
});
