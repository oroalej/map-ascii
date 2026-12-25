/**
 * A service lane for a large parking lot that is mapped without one: in from the street, along one
 * side of the lot, across its far end and back out along the other. Where exactly it runs is made up,
 * but that a lot of this size has one is not, and without it nobody could drive in.
 */
import { segmentCrossing } from '../life/occupancy';
import type { TileFeatureLike } from './geometry';
import { BAY } from './lot-bays';
import { stretchesInside } from './lot-outline';
import { onSegment } from './road-lines';
import { EXTENT, signedArea, type TilePoint } from './tile-space';

const LANE = {
  /** m. */
  width: 6,
  /** Two rows of bays between its two sides, and one on the outside of each, m. */
  apart: 2 * BAY.depth + 6,
  inset: BAY.depth + 3 + 0.2,
  /** Smaller lots are driven into straight from the street, m². */
  area: 1200,
  /** How far off the street may be, and how far into the lot its middle, m. */
  street: 15,
  into: 5,
  /** Its sides are at least this long, m. */
  least: 25,
  /** From its middle to what is built or walked there, and to trees, m. */
  clear: 3.4,
  /** And to a bed or a court: its edge may touch one, but no car drives over that. */
  soft: 2.4,
  /** It may stop short of the far end by up to so much, by steps, m. */
  short: 40,
  step: 4,
  /** From where other streets end or meet, m. */
  mouth: 8,
  /** A turn this small is no corner of a lot, radians. */
  corner: 0.3,
} as const;

/** A feature and its geometry, in tile units. */
type Feature = { feature: TileFeatureLike; rings: readonly TilePoint[][] };
type Street = { points: readonly TilePoint[]; rank: number };
type Around = {
  streets: Street[];
  /** Lines and outlines that a lane keeps so far from, units, and the trees and statues. */
  lines: { line: readonly TilePoint[]; off: number }[];
  points: TilePoint[];
  /** What it doesn't run through either, however far from the outline. */
  grounds: (readonly TilePoint[][])[];
};

const RANKS: Readonly<Record<string, number>> = { road_minor: 0, road_mid: 1, road_major: 2 };
const SOLID = new Set([
  ...['path', 'barrier', 'rail', 'water_area', 'water_river', 'water_stream', 'tree', 'trees'],
]);
const SOFT = new Set(['planting', 'shrubs', 'pitch']);

const apart = (a: TilePoint, b: TilePoint) => Math.hypot(b.x - a.x, b.y - a.y);
/** The point `by` along the way from `a` to `b`. */
const onWay = (a: TilePoint, b: TilePoint, by: number): TilePoint => {
  const t = by / (apart(a, b) || 1);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

/** The four corners of a lot with four sides, the lot on the right as they go; or nothing. */
function fourCorners(ring: readonly TilePoint[]): TilePoint[] | undefined {
  const points = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return p.x !== q.x || p.y !== q.y;
  });
  if (signedArea(points) < 0) points.reverse();
  const turns = points.map((p, i) => {
    const a = points.at(i - 1)!,
      b = points[(i + 1) % points.length]!;
    const ux = p.x - a.x,
      uy = p.y - a.y,
      wx = b.x - p.x,
      wy = b.y - p.y;
    return Math.atan2(ux * wy - uy * wx, ux * wx + uy * wy);
  });
  const corners = points.filter((_, i) => Math.abs(turns[i]!) > LANE.corner);
  return corners.length === 4 && turns.every((turn) => turn > -LANE.corner) ? corners : undefined;
}

/** A side of a lot, moved in by some units. */
function inwards([a, b]: readonly [TilePoint, TilePoint], by: number): [TilePoint, TilePoint] {
  const length = apart(a, b);
  const x = (-(b.y - a.y) / length) * by,
    y = ((b.x - a.x) / length) * by;
  return [
    { x: a.x + x, y: a.y + y },
    { x: b.x + x, y: b.y + y },
  ];
}

/** Where the lines through two pairs of points meet. */
function meeting(
  [a, b]: readonly [TilePoint, TilePoint],
  [c, d]: readonly [TilePoint, TilePoint],
): TilePoint | undefined {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    wx = d.x - c.x,
    wy = d.y - c.y;
  const cross = ux * wy - uy * wx;
  if (Math.abs(cross) < 1e-6) return;
  const t = ((c.x - a.x) * wy - (c.y - a.y) * wx) / cross;
  return { x: a.x + ux * t, y: a.y + uy * t };
}

/** The first street on the way from `a` to `b`, and where that is. */
function streetAhead(a: TilePoint, b: TilePoint, streets: readonly Street[]) {
  let found: { at: TilePoint; street: Street; way: number } | undefined;
  for (const street of streets)
    for (let i = 1; i < street.points.length; i++) {
      const at = segmentCrossing(a, b, street.points[i - 1]!, street.points[i]!);
      const way = at ? apart(a, at) : Infinity;
      if (at && way < (found?.way ?? Infinity)) found = { at, street, way };
    }
  return found;
}

const segmentsApart = (a: TilePoint, b: TilePoint, c: TilePoint, d: TilePoint) =>
  segmentCrossing(a, b, c, d)
    ? 0
    : Math.min(
        ...[onSegment(a, c, d), onSegment(b, c, d), onSegment(c, a, b), onSegment(d, a, b)].map(
          ({ off }) => off,
        ),
      );

/** The lane of a lot from its four corners, the best of those by each of its sides. */
function laneIn(
  corners: readonly TilePoint[],
  { streets, lines, points, grounds }: Around,
  perMeter: number,
): TilePoint[] | undefined {
  const m = perMeter;
  const side = (i: number) => [corners[i % 4]!, corners[(i + 1) % 4]!] as const;
  const clear = (lane: readonly TilePoint[]) =>
    grounds.every((ground) => !stretchesInside(lane, ground).length) &&
    lane.every((b, i) => {
      if (i === 0) return true;
      const a = lane[i - 1]!;
      return (
        points.every((p) => onSegment(p, a, b).off >= LANE.clear * m) &&
        lines.every(({ line, off }) =>
          line.every((q, j) => !j || segmentsApart(a, b, line[j - 1]!, q) >= off),
        )
      );
    });
  let best: { lane: TilePoint[]; rank: number; length: number } | undefined;
  for (let mouth = 0; mouth < 4; mouth++) {
    const front = side(mouth);
    const one = inwards(side(mouth + 1), LANE.inset * m),
      other = inwards(side(mouth + 3), LANE.inset * m);
    for (let short = 0; short <= LANE.short; short += LANE.step) {
      const end = inwards(side(mouth + 2), (LANE.inset + short) * m);
      const far = [meeting(one, end), meeting(other, end)] as const;
      const edge = [meeting(one, front), meeting(other, front)] as const;
      if (!far[0] || !far[1] || !edge[0] || !edge[1]) continue;
      const sides = [apart(far[0], edge[0]), apart(far[1], edge[1])];
      if (Math.min(...sides) < LANE.least * m) break;
      const mouths = [0, 1].map((i) =>
        streetAhead(
          onWay(edge[i]!, far[i]!, LANE.into * m),
          onWay(far[i]!, edge[i]!, sides[i]! + LANE.street * m),
          streets,
        ),
      );
      const [from, to] = mouths;
      if (!from || !to || from.street !== to.street) continue;
      const room = Math.min(
        onSegment(from.at, to.at, far[1]).off,
        onSegment(to.at, from.at, far[0]).off,
        onSegment(far[0], to.at, far[1]).off,
        onSegment(far[1], from.at, far[0]).off,
      );
      if (room < LANE.apart * m) continue;
      const lane = [from.at, far[0], far[1], to.at].map(({ x, y }) => ({
        x: Math.round(x),
        y: Math.round(y),
      }));
      const free = [from, to].every(({ at }) =>
        streets.every(
          (street) =>
            street === from.street ||
            [street.points[0]!, street.points.at(-1)!].every((p) => apart(p, at) > LANE.mouth * m),
        ),
      );
      if (!free || !clear(lane)) continue;
      const { rank } = from.street,
        length = sides[0]! + sides[1]!;
      if (!best || rank < best.rank || (rank === best.rank && length > best.length))
        best = { lane, rank, length };
      break;
    }
  }
  return best?.lane;
}

/** What is about a lot that matters for its lane. */
function around(ring: readonly TilePoint[], features: readonly Feature[], perMeter: number) {
  const pad = (LANE.street + LANE.mouth) * perMeter;
  const xs = ring.map(({ x }) => x),
    ys = ring.map(({ y }) => y);
  const [west, east, north, south] = [
    ...[Math.min(...xs) - pad, Math.max(...xs) + pad],
    ...[Math.min(...ys) - pad, Math.max(...ys) + pad],
  ] as [number, number, number, number];
  const near = (points: readonly TilePoint[]) =>
    points.some(({ x }) => x >= west) &&
    points.some(({ x }) => x <= east) &&
    points.some(({ y }) => y >= north) &&
    points.some(({ y }) => y <= south);
  const out: Around = { streets: [], lines: [], points: [], grounds: [] };
  for (const { feature, rings } of features) {
    const { type, properties: p } = feature;
    if (p.region === true) continue;
    const cls = String(p.class);
    const rank = p.detail_route ? undefined : RANKS[cls];
    const shut =
      SOLID.has(cls) ||
      !!p.detail_route ||
      (p.detail_blocked === true && p.detail_overhead !== true);
    const built = cls.startsWith('building') && Number(p.height) > 0 && p.detail_overhead !== true;
    const off = (shut || built ? LANE.clear : SOFT.has(cls) ? LANE.soft : 0) * perMeter;
    for (const points of rings) {
      if (!near(points)) continue;
      if (type === 2 && rank !== undefined) out.streets.push({ points, rank });
      else if (type === 1 && (cls === 'tree' || cls === 'monument')) out.points.push(...points);
      else if (type !== 1 && off) out.lines.push({ line: points, off });
    }
    // The lot may well be inside a fence.
    if (type === 3 && off && cls !== 'barrier' && rings.some(near)) out.grounds.push(rings);
  }
  return out;
}

/**
 * The lanes of the bare lots among `lots`, as streets of the tile like those the archive has. A lot
 * needs four sides, all of it in the tile, and a street along one of them; `features` are all there
 * is in the tile.
 */
export function lotAisles(
  lots: readonly Feature[],
  features: readonly Feature[],
  unitMeters: number,
): Feature[] {
  const perMeter = 1 / unitMeters;
  return lots.flatMap(({ feature: { type, properties }, rings }): Feature[] => {
    const [ring] = rings;
    if (type !== 3 || properties.class !== 'parking' || properties.region === true) return [];
    if (!ring || rings.length > 1 || Math.abs(signedArea(ring)) / 2 < LANE.area * perMeter ** 2)
      return [];
    if (ring.some(({ x, y }) => Math.min(x, y) < 0 || Math.max(x, y) >= EXTENT)) return [];
    const corners = fourCorners(ring);
    if (!corners) return [];
    const about = around(ring, features, perMeter);
    // One that has a lane already, but for a street along its edge.
    const core = [0, 1, 2, 3].map((i) => {
      const at = (k: number) => corners[(i + k) % 4]!;
      return meeting(
        inwards([at(3), at(0)], LANE.into * perMeter),
        inwards([at(0), at(1)], LANE.into * perMeter),
      )!;
    });
    if (about.streets.some(({ points }) => stretchesInside(points, [core]).length)) return [];
    const way = laneIn(corners, about, perMeter);
    if (!way) return [];
    // It is a part of the lot, and is pointed at as that.
    const { id = '', subdivision } = properties;
    const lane: TileFeatureLike = {
      type: 2,
      properties: {
        ...{ id, class: 'road_minor', kind: 'highway=service', width: LANE.width },
        ...(subdivision !== undefined && { subdivision }),
      },
      loadGeometry: () => [way],
    };
    return [{ feature: lane, rings: [way] }];
  });
}
