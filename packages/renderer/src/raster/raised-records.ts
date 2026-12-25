/**
 * What of a tile stands on posts or is only as thick as a wall, for a map that leans (raised/): the
 * layout the tile worker writes and the main thread reads. From right above a roof on columns is a roof
 * like any other and a wall is a line, so nothing of this shows on a flat map.
 */
import { LotFront } from './empty-lots';
import { ROAD_STRIDE } from './road-records';
import type { TilePoint } from './tile-space';

/**
 * A shelter's or a walk's roof on columns, a gas station's canopy, a covered court; and a wall, a fence,
 * a hedge or a gate. `lot` is a wall in front of an empty lot, `wire` a fence there.
 */
export const Raised = {
  shelter: 0,
  walk: 1,
  fuel: 2,
  court: 3,
  wall: 4,
  fence: 5,
  hedge: 6,
  gate: 7,
  lot: 8,
  wire: 9,
} as const;
export type RaisedKind = (typeof Raised)[keyof typeof Raised];

/** What a record starts with: its kind, a number of its own (24 bits), a size, m, and how many points follow. */
const HEAD = 4;
export type RaisedRecord = {
  kind: RaisedKind;
  own: number;
  /** How high a roof is, m, or how wide the way in before an empty lot is off its middle. */
  size: number;
  /** Its outline, or along a line, tile units. */
  points: TilePoint[];
};

/** A covered walk or an entrance's canopy is so high at most, m; what is higher is part of a building. */
const WALK_HIGH = 5;
/** What a covered court is called where the map has it as a hall. */
const COURT = /\bcovered (court|gym|courts)\b/i;

/** Which kind of roof on columns a building is by what the map says of it, or none: most have walls. */
export function openRoof(
  className: string,
  { kind, name, detail_overhead }: Readonly<Record<string, unknown>>,
  height: number,
): RaisedKind | undefined {
  if (height <= 0) return undefined;
  if (className === 'building_part')
    return detail_overhead === true && height >= 2 && height <= WALK_HIGH ? Raised.walk : undefined;
  if (!className.startsWith('building')) return undefined;
  if (kind === 'amenity=fuel') return Raised.fuel;
  if (kind === 'building=roof' || kind === 'amenity=shelter') return Raised.shelter;
  if (kind === 'leisure=pitch' || (typeof name === 'string' && COURT.test(name)))
    return Raised.court;
  return undefined;
}

/** What a line of the map's class `barrier` is. */
export function barrierKind(variant: unknown, kind: unknown): RaisedKind {
  const said = [variant, kind].find((one) => typeof one === 'string') ?? '';
  if (/gate|entrance/.test(said)) return Raised.gate;
  if (/hedge/.test(said)) return Raised.hedge;
  return /wall/.test(said) ? Raised.wall : Raised.fence;
}

export const packRaised = (records: readonly RaisedRecord[]): Float32Array | undefined =>
  records.length
    ? Float32Array.from(
        records.flatMap(({ kind, own, size, points }) => [
          ...[kind, own, size, points.length],
          ...points.flatMap(({ x, y }) => [x, y]),
        ]),
      )
    : undefined;

export function* raisedIn(packed: Float32Array): Generator<RaisedRecord> {
  for (let at = 0; at < packed.length;) {
    const [kind, own, size, many] = packed.subarray(at, at + HEAD) as unknown as [RaisedKind, number, number, number]; // prettier-ignore
    at += HEAD;
    const points = Array.from({ length: many }, (_, i) => ({
      x: packed[at + 2 * i]!,
      y: packed[at + 2 * i + 1]!,
    }));
    at += 2 * many;
    yield { kind, own, size, points };
  }
}

/** Half as wide as a gate is where the map doesn't say, m, and how far beside a line it may be marked. */
const GATE = { half: 1.8, near: 1.5 } as const;

/**
 * The two ends of a gate that the map only has as a point: across the street that goes through it, or
 * along the wall it is in.
 */
export function gateAcross(
  at: TilePoint,
  walls: readonly (readonly TilePoint[])[],
  streets: readonly { points: readonly TilePoint[]; width: number }[],
  unitMeters: number,
): TilePoint[] {
  const nearest = (points: readonly TilePoint[]) => {
    let best: { far: number; x: number; y: number } | undefined;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const [dx, dy] = [b.x - a.x, b.y - a.y],
        long = Math.hypot(dx, dy);
      if (!long) continue;
      const t = Math.min(1, Math.max(0, ((at.x - a.x) * dx + (at.y - a.y) * dy) / long ** 2));
      const far = Math.hypot(a.x + dx * t - at.x, a.y + dy * t - at.y) * unitMeters;
      if (far < (best?.far ?? GATE.near)) best = { far, x: dx / long, y: dy / long };
    }
    return best;
  };
  let [way, half]: [{ x: number; y: number }, number] = [{ x: 1, y: 0 }, GATE.half];
  let least = Infinity;
  for (const points of walls) {
    const found = nearest(points);
    if (found && found.far < least) [way, least] = [found, found.far];
  }
  if (least === Infinity)
    for (const { points, width } of streets) {
      const found = nearest(points);
      if (!found || found.far >= least) continue;
      [way, least] = [{ x: -found.y, y: found.x }, found.far];
      half = Math.min(4, Math.max(1, width / 2));
    }
  const reach = half / unitMeters;
  return [-reach, reach].map((by) => ({ x: at.x + way.x * by, y: at.y + way.y * by }));
}

/** How far off its middle the way into a lot is, as a share of half its width, by its dice (shaders/drawings/lots.ts). */
export const gateOf = (dice: number) => (dice & 63) / 64 - 0.5;

/** How far its sides are closed off as well, a share of its depth. */
const SIDES = 0.6;

/**
 * What closes the empty lots off to the street, by their records
 * (empty-lots.ts): round from one side over the front, which is the middle one of three, to the other.
 */
export function lotFronts(lots: Float32Array): RaisedRecord[] {
  const out: RaisedRecord[] = [];
  for (let at = 0; at < lots.length; at += ROAD_STRIDE) {
    const [x, y, toX, toY, half, , front, dice, deep] = lots.subarray(at, at + ROAD_STRIDE) as unknown as number[]; // prettier-ignore
    if (front === LotFront.open) continue;
    const wide = half! / deep!;
    const [nx, ny] = [-(toY! - y!) * wide, (toX! - x!) * wide];
    /** So far in from the street, a share of its depth, and to a side of its middle. */
    const spot = (inward: number, side: number) => ({
      x: x! + (toX! - x!) * inward + nx * side,
      y: y! + (toY! - y!) * inward + ny * side,
    });
    out.push({
      kind: front === LotFront.wall ? Raised.lot : Raised.wire,
      own: dice!,
      size: gateOf(dice!) * half!,
      points: [spot(SIDES, -1), spot(0, -1), spot(0, 1), spot(SIDES, 1)],
    });
  }
  return out;
}
