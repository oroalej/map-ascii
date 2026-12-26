/**
 * Where the pupils of a school can line up (16-gatherings.ts): the largest open rectangle of its
 * grounds, clear of buildings, trees, roads and water, on the side of its largest building. Sides run
 * north and east, as the characters of the map do.
 */
import type { LngLat, SchoolYard } from '@atlas/shared';
import type { Position } from 'geojson';
import { localFrame } from './geo';

export type SchoolGrounds = {
  id: string;
  rings: readonly Position[][];
  /** Where its yard is known to be, or nearly: nothing farther off than `REACH` counts then. */
  near?: LngLat | undefined;
};
const REACH = 30;
/** What nobody can stand on: outlines, lines and dots, each with how far round it is taken, m. */
export type Obstacles = {
  rings: readonly { ring: readonly Position[]; building: boolean; round: number }[];
  lines: readonly { line: readonly Position[]; round: number }[];
  dots: readonly { at: Position; round: number }[];
};

/** The most that a yard measures, m: along the rows of pupils, and from the first to the last. */
export const YARD = { most: [44, 30] } as const;
/**
 * The least that it measures, m, and how much of the room round a wall or a tree is kept clear for
 * that: a school full of trees has its yard between their trunks, and a small one takes what there is.
 */
const TRIES = [
  { least: 13, walls: 1, trees: 1 },
  { least: 11, walls: 0.6, trees: 0.4 },
  { least: 8, walls: 0.3, trees: 0.2 },
] as const;
/** How far from the edge of its grounds a yard keeps, m. */
const EDGE = 2;
/**
 * Where the pole may stand: so far from the edge that all look to, m, and so far aside, of the yard's
 * breadth. In the middle by the edge is best, unless a tree's crown or a roof is nearer than `clear` m;
 * they turn round for a place that is `better` by so many m.
 */
const POLE = { edge: [1, 2.5], aside: 0.4, clear: 4.5, better: 1.5 } as const;
/** So many doors at the most, and none farther from the yard than so many m. */
const DOORS = 4,
  FAR = 90;

/** Nothing farther from the middle of a school's grounds than this is on them, degrees. */
const AROUND = 0.008;

type Point = readonly [x: number, y: number];

const within = (ring: readonly Point[], x: number, y: number) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!,
      [bx, by] = ring[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};
/** The place of a line nearest to one, and how far off that is. */
function nearestOn(line: readonly Point[], x: number, y: number) {
  let best = { x: 0, y: 0, off: Infinity };
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!,
      [bx, by] = line[i]!;
    const long = (bx - ax) ** 2 + (by - ay) ** 2;
    const share = long ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long)) : 0; // prettier-ignore
    const [px, py] = [ax + (bx - ax) * share, ay + (by - ay) * share];
    const off = Math.hypot(x - px, y - py);
    if (off < best.off) best = { x: px, y: py, off };
  }
  return best;
}

/** The largest rectangle of free squares: longer than so many columns and rows only counts between equals. */
export function largestFree(
  free: readonly (readonly boolean[])[],
  [wide, tall]: readonly [number, number],
) {
  let best = { col: 0, row: 0, cols: 0, rows: 0, size: 0, all: 0 };
  const cols = free[0]?.length ?? 0;
  const high = new Array<number>(cols).fill(0);
  free.forEach((line, row) => {
    for (let col = 0; col < cols; col++) high[col] = line[col] ? high[col]! + 1 : 0;
    for (let col = 0; col < cols; col++) {
      let least = Infinity;
      for (let to = col; to < cols && high[to]; to++) {
        least = Math.min(least, high[to]!);
        const [w, h] = [to - col + 1, least];
        const size = Math.min(w, wide) * Math.min(h, tall);
        if (size > best.size || (size === best.size && w * h > best.all))
          best = { col, row: row - h + 1, cols: w, rows: h, size, all: w * h };
      }
    }
  });
  return best;
}

/** The yard of one school, or none where there is no room. */
export function yardOf(school: SchoolGrounds, obstacles: Obstacles): SchoolYard | undefined {
  for (const tries of TRIES) {
    const yard = roomAt(school, obstacles, tries);
    if (yard) return yard;
  }
  return undefined;
}

function roomAt(
  school: SchoolGrounds,
  obstacles: Obstacles,
  { least, walls, trees }: (typeof TRIES)[number],
): SchoolYard | undefined {
  const all = school.rings.flat();
  const middle: LngLat = [
    all.reduce((sum, at) => sum + at[0]!, 0) / all.length,
    all.reduce((sum, at) => sum + at[1]!, 0) / all.length,
  ];
  const { toMeters, toLngLat } = localFrame(middle);
  const rings = school.rings.map((ring) => ring.map(toMeters));
  const known = school.near && toMeters(school.near);
  const [xs, ys] = [0, 1].map((axis) => rings.flat().map((at) => at[axis]!)) as [
    number[],
    number[],
  ];
  const [west, east] = [Math.floor(Math.min(...xs)), Math.ceil(Math.max(...xs))];
  const [south, north] = [Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))];
  /** Whether a box round some points comes near the grounds. */
  const near = (points: readonly Point[], round: number) => {
    const [px, py] = [points.map(([x]) => x), points.map(([, y]) => y)];
    return (
      Math.max(...px) > west - round &&
      Math.min(...px) < east + round &&
      Math.max(...py) > south - round &&
      Math.min(...py) < north + round
    );
  };
  /** Most of a city's is far off: told apart by one place of it, before all of it is measured. */
  const close = ([lng, lat]: Position) =>
    Math.abs(lng! - middle[0]) < AROUND && Math.abs(lat! - middle[1]) < AROUND;
  const blocks = obstacles.rings
    .filter(({ ring }) => close(ring[0]!))
    .map(({ ring, ...rest }) => ({ ...rest, ring: ring.map(toMeters) }))
    .filter(({ ring, round }) => near(ring, round));
  const lines = obstacles.lines
    .filter(({ line }) => line.some(close))
    .map(({ line, round }) => ({ line: line.map(toMeters), round }))
    .filter(({ line, round }) => near(line, round));
  const dots = obstacles.dots
    .filter(({ at }) => close(at))
    .map(({ at, round }) => ({ at: toMeters(at), round }))
    .filter(({ at, round }) => near([at], round));

  // A square of the ground is a meter each way, row 0 the northernmost.
  const free = Array.from({ length: north - south }, (_, row) =>
    Array.from({ length: east - west }, (_, col) => {
      const [x, y] = [west + col + 0.5, north - row - 0.5];
      return (
        (!known || Math.max(Math.abs(known[0] - x), Math.abs(known[1] - y)) < REACH) &&
        rings.some((ring) => within(ring, x, y)) &&
        rings.every((ring) => nearestOn(ring, x, y).off > EDGE) &&
        !dots.some(({ at, round }) => Math.hypot(at[0] - x, at[1] - y) < round * trees) &&
        !lines.some(({ line, round }) => nearestOn(line, x, y).off < round) &&
        !blocks.some(
          ({ ring, round }) => within(ring, x, y) || nearestOn(ring, x, y).off < round * walls,
        )
      );
    }),
  );
  const [long, deep] = YARD.most;
  // Pupils look north or south, or east or west: whichever has the most room.
  const [level, upright] = [largestFree(free, [long, deep]), largestFree(free, [deep, long])];
  const lies = level.size >= upright.size;
  const found = lies ? level : upright;
  if (Math.min(found.cols, found.rows) < least) return undefined;

  const box = {
    west: west + found.col,
    east: west + found.col + found.cols,
    north: north - found.row,
    south: north - found.row - found.rows,
  };
  const [cx, cy] = [(box.west + box.east) / 2, (box.north + box.south) / 2];
  const doors = blocks
    .filter(
      ({ building, ring }) => building && ring.some(([x, y]) => rings.some((r) => within(r, x, y))),
    ) // prettier-ignore
    .map(({ ring }) => ({ ...nearestOn(ring, cx, cy), size: Math.abs(sizeOf(ring)) }))
    .filter(({ off }) => off < FAR)
    .sort((a, b) => a.off - b.off);
  // They stand before the largest building near by, with room behind them if the yard has more than enough.
  const main = [...doors].sort((a, b) => b.size / (b.off + 10) - a.size / (a.off + 10))[0];
  const toward = lies ? ((main?.y ?? cy + 1) > cy ? 0 : 2) : (main?.x ?? cx - 1) > cx ? 1 : 3;
  const [w, h] = [Math.min(found.cols, lies ? long : deep), Math.min(found.rows, lies ? deep : long)]; // prettier-ignore
  const [front, broad] = lies ? [h, w] : [w, h];
  /** Its middle and its flagpole if they all look that way, and how well the flag is seen there. */
  const facing = (faces: 0 | 1 | 2 | 3) => {
    const x = faces === 1 ? box.east - w / 2 : faces === 3 ? box.west + w / 2 : Math.min(box.east - w / 2, Math.max(box.west + w / 2, main?.x ?? cx)); // prettier-ignore
    const y = faces === 0 ? box.north - h / 2 : faces === 2 ? box.south + h / 2 : Math.min(box.north - h / 2, Math.max(box.south + h / 2, main?.y ?? cy)); // prettier-ignore
    let pole: Point = [0, 0];
    let worth = -Infinity;
    for (let back: number = POLE.edge[0]; back <= POLE.edge[1]; back += 0.5)
      for (let aside = -Math.floor(broad * POLE.aside); aside <= broad * POLE.aside; aside++) {
        const ahead = (front / 2 - back) * (faces < 2 ? 1 : -1);
        // North is up here, and down in what is written.
        const [east, up]: Point = lies ? [aside, ahead] : [ahead, aside];
        const [px, py] = [x + east, y + up];
        const room = Math.min(
          POLE.clear,
          ...dots.map(({ at, round }) => Math.hypot(at[0] - px, at[1] - py) - round),
          ...blocks.map(({ ring }) => nearestOn(ring, px, py).off),
        );
        const here = room - 0.04 * Math.abs(aside) - 0.3 * back;
        if (here > worth) [pole, worth] = [[east, -up], here];
      }
    return { x, y, faces, pole, worth };
  };
  // Unless the flag would hang among trees there, and is free on the other side.
  const [there, other] = [facing(toward), facing((toward ^ 2) as 0 | 1 | 2 | 3)];
  const { x, y, faces, pole } = other.worth > there.worth + POLE.better ? other : there;
  const at = toLngLat([x, y]).map((v) => Math.round(v * 1e6) / 1e6) as LngLat;
  return {
    school: school.id,
    at,
    size: [w, h],
    faces,
    pole: [pole[0], pole[1]],
    doors: doors
      .slice(0, DOORS)
      .map((door) => [Math.round(door.x - x), Math.round(y - door.y)] as [number, number]),
  };
}

const sizeOf = (ring: readonly Point[]) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  return sum / 2;
};
