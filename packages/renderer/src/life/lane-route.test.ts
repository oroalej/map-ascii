import { describe, expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, type Mover } from './simulate';
import { metersPerUnit } from '../raster/geometry';
import { worldTiles } from './testing/scenarios';
import type { CraftType } from './vehicles';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const DEG = Math.PI / 180;
type Point = { x: number; y: number };

/** A line of `legs`, metres, that turns right by `turns` degrees after each of them. */
function path(start: Point, heading: number, legs: number[], turns: number[] = []) {
  const points = [start];
  let h = heading;
  legs.forEach((leg, i) => {
    const last = points.at(-1)!;
    points.push({
      x: last.x + Math.cos(h * DEG) * leg * pm,
      y: last.y + Math.sin(h * DEG) * leg * pm,
    });
    h += turns[i] ?? 0;
  });
  return { points, end: points.at(-1)!, heading: h };
}

/** Lines driven one after the other, all from their first point, and what else there is. */
function route(
  lines: { points: Point[]; width: number; kind?: LifeLine }[],
  others?: (b: LifeBuilder) => void,
) {
  const b = new LifeBuilder();
  lines.forEach(({ points, width, kind }, i) =>
    b.line(points, kind ?? LifeLine.roadMid, width, i + 1),
  );
  others?.(b);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'road', tile, life: b.finish() }]);
  const life = worldTiles(world).get('road')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.pending.length = 0;
  (life as unknown as { parkingLines: Set<number> }).parkingLines.clear();
  life.scenes.sites.length = 0;
  /** Where a vehicle is drawn every `STEP` along the whole route. */
  const drive = (vehicle: CraftType, lane = 0.3) => {
    const poses: { x: number; y: number; h: number; line: number }[] = [];
    let left = 0;
    lines.forEach(({ points }, line) => {
      const first = lines.slice(0, line).reduce((sum, l) => sum + l.points.length, 0);
      points.slice(1).forEach((to, i) => {
        const from = points[i]!,
          length = Math.hypot(to.x - from.x, to.y - from.y),
          hx = (to.x - from.x) / length,
          hy = (to.y - from.y) / length;
        for (; left < length; left += STEP * pm) {
          const m: Mover = {
            kind: 'vehicle',
            vehicle,
            line,
            from: first + i,
            dir: 1,
            d: left,
            x: from.x + hx * left,
            y: from.y + hy * left,
            hx,
            hy,
            speed: 4 * pm,
            paint: 0,
            lane,
            pause: 0,
            rank: 0,
            came: line ? (line - 1) * 2 + 1 : undefined,
            next: line + 1 < lines.length ? (line + 1) * 2 : undefined,
          };
          const pose = life.pose(m);
          poses.push({ x: pose.x / pm, y: pose.y / pm, h: Math.atan2(pose.hy, pose.hx), line });
        }
        left -= length;
      });
    });
    return poses;
  };
  return drive;
}
const STEP = 0.1;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)) / DEG;

/** Neither place nor heading jumps, and the nose points where the vehicle goes. */
function expectSmooth(poses: { x: number; y: number; h: number }[]) {
  for (let i = 1; i < poses.length; i++) {
    const a = poses[i - 1]!,
      b = poses[i]!;
    const moved = Math.hypot(b.x - a.x, b.y - a.y),
      turned = wrap(b.h - a.h);
    expect(moved).toBeLessThan(STEP * 2);
    // As tight as a 1.5 m circle.
    expect(Math.abs(turned)).toBeLessThan(4);
    if (moved > STEP / 3) {
      const went = Math.atan2(b.y - a.y, b.x - a.x);
      expect(Math.abs(wrap(went - a.h) - turned / 2)).toBeLessThan(4);
    }
  }
}

const start = { x: 600, y: 1200 };
const wall = (at: Point, heading: number, along: [number, number], across: [number, number]) => {
  const c = Math.cos(heading * DEG),
    s = Math.sin(heading * DEG);
  const p = (x: number, y: number) => ({
    x: at.x + (c * x - s * y) * pm,
    y: at.y + (s * x + c * y) * pm,
  });
  return [
    p(along[0], across[0]),
    p(along[1], across[0]),
    p(along[1], across[1]),
    p(along[0], across[1]),
    p(along[0], across[0]),
  ];
};

describe.each(['motorcycle', 'car', 'jeepney'] as const)('the way a %s goes', (vehicle) => {
  it('is smooth through slight, gentle and sharp bends, close together or not', () => {
    const { points } = path(start, 0, [30, 12, 25, 6, 8, 30, 14, 40], [2, -14, 1, 30, 45, -75, 20]);
    expectSmooth(route([{ points, width: 8 }])(vehicle));
  });

  it.each([0, 5, -30])('is smooth into a wider road that runs on at %s degrees', (turn) => {
    const narrow = path(start, 0, [40]),
      wide = path(narrow.end, turn, [40, 30], [10]);
    const drive = route([
      { points: narrow.points, width: 6 },
      { points: wide.points, width: 14, kind: LifeLine.roadMajor },
    ]);
    expectSmooth(drive(vehicle));
    expectSmooth(drive(vehicle, 0.9));
  });

  it.each([90, -90, 60, -120])('is smooth round a junction at %s degrees', (turn) => {
    const into = path(start, 0, [40]),
      out = path(into.end, turn, [30]),
      on = path(into.end, 0, [40]);
    const drive = route(
      [
        { points: into.points, width: 8 },
        { points: out.points, width: 6, kind: LifeLine.roadMinor },
      ],
      (b) => b.line(on.points, LifeLine.roadMid, 8, 9),
    );
    expectSmooth(drive(vehicle));
  });

  it.each([90, -90])(
    'is in its lane for a turn at %s degrees soon after the road widens',
    (turn) => {
      const narrow = path(start, 0, [40]),
        wide = path(narrow.end, 5, [8]),
        out = path(wide.end, turn, [40]);
      const poses = route([
        { points: narrow.points, width: 6 },
        { points: wide.points, width: 14, kind: LifeLine.roadMajor },
        { points: out.points, width: 6 },
      ])(vehicle, 0.9);
      const at = poses.findIndex(({ line }) => line === 2),
        [a, b] = [poses[at - 1]!, poses[at]!];
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(STEP * 2);
      expect(Math.abs(wrap(b.h - a.h))).toBeLessThan(4);
    },
  );

  // A curb before, at and after a slight bend where one line ends, and another before a turn.
  it.each([
    [-12, -6, -20, -12],
    [-8, 1, -14, -9],
    [4, 8, -11, -6],
  ])('is smooth past curbs %s to %s m from a node and %s to %s m from a turn', (...ends) => {
    const along: [number, number] = [ends[0], ends[1]],
      before: [number, number] = [ends[2], ends[3]];
    const first = path(start, 0, [60]),
      second = path(first.end, 5, [60]),
      third = path(second.end, -80, [40]);
    const lines = [first, second, third].map(({ points }) => ({ points, width: 8 }));
    const poses = route(lines, (b) => {
      b.area('blocked', [wall(first.end, along[0] < 0 ? 0 : 5, along, [1, 5])]);
      b.area('blocked', [wall(second.end, 5, before, [1, 5])]);
    })(vehicle);
    expectSmooth(poses);
    // It did have to move over for both.
    const beside = (at: Point, heading: number, along: number) =>
      poses
        .map((p) => {
          const dx = p.x - at.x / pm,
            dy = p.y - at.y / pm,
            c = Math.cos(heading * DEG),
            s = Math.sin(heading * DEG);
          return { along: dx * c + dy * s, right: dy * c - dx * s };
        })
        .reduce((a, p) => (Math.abs(p.along - along) < Math.abs(a.along - along) ? p : a)).right;
    expect(beside(first.end, 0, (along[0] + along[1]) / 2)).toBeLessThan(0.8);
    expect(beside(second.end, 5, (before[0] + before[1]) / 2)).toBeLessThan(0.6);
  });
});
