/**
 * The drives from the houses to their streets, built in the tile worker: straight out of a house's
 * wall to the kerb, where nothing stands in between. No map has them. How many houses have one, and
 * whether it is concrete, goes by the kind of quarter (packages/shared/src/quarters.ts), and which of
 * them by the house's own id, so they are the same in every tile and visit. An impression.
 */
import type { Quarter } from '@atlas/shared';
import { clamp } from '../math';
import { meeting } from './bridges';
import { ROAD_STRIDE } from './road-records';
import type { NearBuildings } from './road-lines';
import { insidePolygon, ringCentroid, signedArea, type TilePoint } from './tile-space';

/** What a drive is of: poured, or two tracks that wheels have worn. */
export const DriveKind = { concrete: 0, tracks: 1 } as const;

export const DRIVES = {
  /** How many of a quarter's houses have one, and how many of those are concrete. */
  shares: {
    estate: [0.8, 0.9],
    town: [0.34, 0.45],
    country: [0.3, 0.08],
    waterside: [0.06, 0.2],
    center: [0, 0],
  } as Readonly<Record<Quarter, readonly [number, number]>>,
  /** Half of how wide it is, m, and the room it needs on either side of its middle. */
  half: 1.35,
  /** Between how far a house is from its street, m. */
  long: [1.6, 14],
  /** Houses of this size, m²: a hut has no car. */
  area: [45, 520],
  /** How far to a side of the house's middle it leaves, of the half of its front. */
  aside: 0.5,
  /** How far apart it is looked whether anything is in the way, m. */
  step: 1.5,
} as const;

export type House = { ring: readonly TilePoint[]; quarter: Quarter; seed: number };
/** A street's line and half its width, m. */
export type DriveStreet = { line: readonly TilePoint[]; half: number };

/** The nearest place in the middle of a street, on its stretch from `a` to `b`. */
type Front = { x: number; y: number; far: number; half: number; a: TilePoint; b: TilePoint };

/** Where the way out of a ring along `dir` leaves it for the last time, units; -1 if it never does. */
function wayOut(ring: readonly TilePoint[], from: TilePoint, dir: TilePoint): number {
  let last = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    const [ex, ey] = [b.x - a.x, b.y - a.y];
    const over = dir.x * ey - dir.y * ex;
    if (!over) continue;
    const u = ((a.x - from.x) * dir.y - (a.y - from.y) * dir.x) / over;
    if (u < 0 || u > 1) continue;
    last = Math.max(last, ((a.x - from.x) * ey - (a.y - from.y) * ex) / over);
  }
  return last;
}

/** Records (road-records.ts): from and to, half as wide, the kind, `code`, and three of nothing. */
export function driveways(
  houses: readonly House[],
  streets: readonly DriveStreet[],
  buildings: NearBuildings,
  /** Tracks and creeks: no drive goes over one. */
  barred: readonly (readonly TilePoint[])[],
  unitMeters: number,
  code: number,
): Float32Array | undefined {
  // Only those that are to have one are looked at any further.
  const due = new Map<readonly TilePoint[], House & { at: TilePoint; front?: Front }>();
  for (const house of houses) {
    const area = (Math.abs(signedArea(house.ring)) / 2) * unitMeters ** 2;
    if (area < DRIVES.area[0] || area > DRIVES.area[1]) continue;
    if ((house.seed & 1023) / 1024 >= DRIVES.shares[house.quarter][0]) continue;
    due.set(house.ring, { ...house, at: ringCentroid(house.ring) });
  }
  if (!due.size) return undefined;
  const reach = DRIVES.long[1] / unitMeters;
  // The nearest street of each: all houses near a stretch are asked for at once.
  for (const { line, half } of streets)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!,
        b = line[i]!;
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const long = dx * dx + dy * dy;
      if (!long) continue;
      for (const [ring] of buildings([a, b], reach + half / unitMeters)) {
        const house = due.get(ring!);
        if (!house) continue;
        const { at } = house;
        const t = clamp(((at.x - a.x) * dx + (at.y - a.y) * dy) / long);
        const [x, y] = [a.x + dx * t, a.y + dy * t];
        const far = Math.hypot(x - at.x, y - at.y);
        if (!house.front || far < house.front.far) house.front = { x, y, far, half, a, b };
      }
    }
  const bars = barred.flatMap((line) => line.slice(1).map((b, i) => [line[i]!, b] as const));
  const out: number[] = [];
  for (const [ring, { at, front, quarter, seed }] of due) {
    if (!front?.far) continue;
    const dir = { x: (front.x - at.x) / front.far, y: (front.y - at.y) / front.far };
    // To one side of the front, where that is wide enough and still looks out on this stretch.
    let wide = 0;
    for (const { x, y } of ring) wide = Math.max(wide, Math.abs((y - at.y) * dir.x - (x - at.x) * dir.y)); // prettier-ignore
    const aside = wide * DRIVES.aside * (seed & 1024 ? 1 : -1);
    let from = { x: at.x - dir.y * aside, y: at.y + dir.x * aside };
    const past = { x: from.x + dir.x * 2 * front.far, y: from.y + dir.y * 2 * front.far };
    const met = meeting(from, past, front.a, front.b);
    if (!met) from = at;
    const starts = wayOut(ring, from, dir);
    if (starts < 0) continue;
    const ends =
      (met ? met.t * 2 * front.far : front.far) - front.half / unitMeters / (met?.sin ?? 1);
    const long = (ends - starts) * unitMeters;
    if (long < DRIVES.long[0] || long > DRIVES.long[1]) continue;
    const on = (far: number, side: number): TilePoint => ({
      x: from.x + dir.x * far - (dir.y * side) / unitMeters,
      y: from.y + dir.y * far + (dir.x * side) / unitMeters,
    });
    const [start, end] = [on(starts, 0), on(ends, 0)];
    if (bars.some(([a, b]) => meeting(start, end, a, b))) continue;
    const others = [...buildings([start, end], DRIVES.half / unitMeters)].filter(([own]) => own !== ring); // prettier-ignore
    const steps = others.length ? Math.ceil(long / DRIVES.step) : 0;
    let clear = true;
    for (let i = 0; clear && i <= steps; i++)
      for (const side of [-DRIVES.half, 0, DRIVES.half]) {
        const p = on(starts + ((ends - starts) * i) / steps, side);
        if (others.some((rings) => insidePolygon(rings, p))) clear = false;
      }
    if (!clear) continue;
    const kind = ((seed >>> 11) & 1023) / 1024 < DRIVES.shares[quarter][1] ? DriveKind.concrete : DriveKind.tracks; // prettier-ignore
    out.push(start.x, start.y, end.x, end.y, DRIVES.half, kind, code, 0, 0, 0);
  }
  if (out.length % ROAD_STRIDE) throw new Error('A drive is not as long as a road record');
  return out.length ? Float32Array.from(out) : undefined;
}
