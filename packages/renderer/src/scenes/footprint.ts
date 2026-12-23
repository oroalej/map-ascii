/**
 * A building's outline on the stage: for each character near it, how far inside or outside it is and
 * which wall is the nearest. Its roof slopes up from there, so it has its ridges by itself.
 */
import type { HistoryPosition } from '@atlas/shared';
import { leanOf, type Stage } from './stage';

export type Wall = {
  /** Its start, m, and the way along it. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** The way out. */
  nx: number;
  ny: number;
  long: number;
  /** How far round the building it begins, m. */
  from: number;
  /** What a line along it is drawn with. */
  lean: string;
};
export type Footprint = {
  walls: readonly Wall[];
  /** All the way round, m. */
  round: number;
  /** Its middle and how far it reaches, m. */
  x: number;
  y: number;
  reach: number;
  /** The most that a character is from the walls: half its width at the widest. */
  deep: number;
  /** What it covers with room round it, in characters. */
  left: number;
  top: number;
  cols: number;
  rows: number;
  /** For each of them: m inside, or below 0 outside; the wall it is at, and how far round, m. */
  inside: Float32Array;
  wall: Int16Array;
  along: Float32Array;
  /** Whether a ridge or a hip runs through it, and which way, as a character code; 0 if none. */
  ridge: Uint8Array;
};

/** The last one of each outline: it only changes as the map moves. */
const kept = new WeakMap<readonly HistoryPosition[], { key: string; plan: Footprint }>();

export function footprint(
  stage: Stage,
  ring: readonly HistoryPosition[],
  margin: number,
): Footprint {
  const key = [...stage.spot(ring[0]!), stage.wide, stage.tall, margin].join();
  let one = kept.get(ring);
  if (one?.key !== key) kept.set(ring, (one = { key, plan: survey(stage, ring, margin) }));
  return one.plan;
}

function survey(stage: Stage, ring: readonly HistoryPosition[], margin: number): Footprint {
  const { wide, tall } = stage;
  const points = ring.map((at) => stage.spot(at));
  const [first, last] = [points[0]!, points.at(-1)!];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.05) points.pop();
  const area = points.reduce((sum, [x, y], i) => {
    const [px, py] = points.at(i - 1)!;
    return sum + px * y - x * py;
  }, 0);
  let round = 0;
  const walls = points.map(([x, y], i): Wall => {
    const [tx, ty] = points[(i + 1) % points.length]!;
    const long = Math.hypot(tx - x, ty - y) || 1;
    const [dx, dy] = [(tx - x) / long, (ty - y) / long];
    const out = area > 0 ? 1 : -1;
    const wall = { x, y, dx, dy, nx: dy * out, ny: -dx * out, long, from: round, lean: leanOf(dx, dy) }; // prettier-ignore
    round += long;
    return wall;
  });
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; // prettier-ignore
  const left = Math.floor((west - margin) / wide),
    top = Math.floor((north - margin) / tall);
  const cols = Math.ceil((east + margin) / wide) - left,
    rows = Math.ceil((south + margin) / tall) - top;
  const inside = new Float32Array(cols * rows),
    along = new Float32Array(cols * rows),
    wall = new Int16Array(cols * rows),
    ridge = new Uint8Array(cols * rows);
  let deep = 0;
  for (let i = 0; i < cols * rows; i++) {
    const x = (left + (i % cols) + 0.5) * wide,
      y = (top + Math.floor(i / cols) + 0.5) * tall;
    let [near, next, at, other] = [Infinity, Infinity, 0, 0];
    let [nearX, nearY] = [0, 0];
    let within = false;
    for (let w = 0; w < walls.length; w++) {
      const { x: ax, y: ay, dx, dy, long } = walls[w]!;
      const gone = Math.min(long, Math.max(0, (x - ax) * dx + (y - ay) * dy));
      const px = ax + dx * gone,
        py = ay + dy * gone;
      const off = Math.hypot(px - x, py - y);
      // Two walls that meet in the corner nearest to it are no ridge.
      const same = Math.abs(px - nearX) + Math.abs(py - nearY) < 0.05;
      if (off < near) {
        if (!same) [next, other] = [near, at];
        [near, at, nearX, nearY] = [off, w, px, py];
        along[i] = walls[w]!.from + gone;
      } else if (off < next && !same) [next, other] = [off, w];
      const by = ay + dy * long;
      if (ay > y !== by > y && x < ax + (dx / dy) * (y - ay)) within = !within;
    }
    inside[i] = within ? near : -near;
    wall[i] = at;
    if (!within) continue;
    deep = Math.max(deep, near);
    const [a, b] = [walls[at]!, walls[other]!];
    // One character to a row where the line is steep, and one to a column where it is flat.
    const [mx, my] = [Math.abs(a.nx - b.nx) * wide, Math.abs(a.ny - b.ny) * tall];
    if (mx + my > 0.5 * wide && next - near < 0.5 * Math.max(mx, my))
      ridge[i] = leanOf(-(a.ny - b.ny), a.nx - b.nx).charCodeAt(0);
  }
  return {
    walls,
    round,
    x: (west + east) / 2,
    y: (north + south) / 2,
    reach: Math.hypot(east - west, south - north) / 2,
    deep,
    left,
    top,
    cols,
    rows,
    inside,
    wall,
    along,
    ridge,
  };
}

/** A place so far round a building, `out` m from its walls, and the way out there. */
export function roundAt({ walls, round }: Footprint, gone: number, out = 0) {
  const at = ((gone % round) + round) % round;
  let wall = walls[0]!;
  for (const next of walls) if (next.from <= at) wall = next;
  const on = at - wall.from;
  return {
    x: wall.x + wall.dx * on + wall.nx * out,
    y: wall.y + wall.dy * on + wall.ny * out,
    nx: wall.nx,
    ny: wall.ny,
  };
}

/** How far in a line one character thick along a wall reaches, m. */
export const thickness = (stage: Stage, { nx, ny }: Wall) =>
  Math.max(Math.abs(nx) * stage.wide, Math.abs(ny) * stage.tall);
