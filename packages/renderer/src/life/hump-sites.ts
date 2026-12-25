/**
 * Where speed humps lie (SPEC.md §4): across the streets by a school, and along some of the quiet
 * streets between homes. Almost none are mapped, so these are placed by rule, and the legend says so.
 * Pure, and worked out once per tile in the tile worker, after its roads are split at their
 * junctions. Each keeps off the edge of its tile, so it is all in one.
 */
import { metersPerUnit, TILE_EXTENT, type TileAddress } from '@atlas/shared';
import type { TilePoint } from '../raster/geometry';
import { LifeLine } from './geometry';
import { sample } from './random';

/** x, y (tile units), the way its street runs (unit vector), its width (m), and its place on a line. */
export const HUMP_STRIDE = 7;

export const HUMPS = {
  /** Streets as wide as this have them, m. */
  width: [3.4, 11],
  /** Kept free before a junction, and before the edge of the tile, m. */
  junction: 16,
  edge: 24,
  /** From a crosswalk, a stop line or an arrow, and from a railway or traffic lights, m. */
  marks: 12,
  signals: 32,
  /** A street that bends more than this from one side of it to the other has none there, radians. */
  bend: 0.12,
  /** A school's street is the one so near its grounds, m, and has two where it runs by for longer. */
  school: { reach: 30, two: 90, spacing: 40 },
  /** The share of the streets between homes that have them, and how far apart, m. */
  homes: { share: 0.5, spacing: 85, every: 110, reach: 22, least: 3 },
  /** Looked for in steps of so many m. */
  step: 4,
} as const;

/** What kind of street a line is for this: between homes, or one that others drive through. */
export type HumpStreet = 'homes' | 'through';

export type HumpLines = {
  coords: ArrayLike<number>;
  starts: ArrayLike<number>;
  kinds: ArrayLike<number>;
  widths: ArrayLike<number>;
  lineIds: ArrayLike<number>;
};

export type HumpPlaces = {
  /** Which streets may have them, by their lines' ids. */
  streets: ReadonlyMap<number, HumpStreet>;
  /** The outlines of schools and of their grounds. */
  schools: readonly (readonly TilePoint[])[];
  /** How many buildings stand so near a place, m. */
  homes: (at: TilePoint, reach: number) => number;
  /** Crosswalks and other paint, and traffic lights. */
  marks: readonly TilePoint[];
  signals: readonly TilePoint[];
};

const HUMP_TAG = 751;

type Site = { at: TilePoint; hx: number; hy: number; width: number; line: number; along: number };

const near = (a: TilePoint, b: TilePoint, reach: number) =>
  Math.abs(a.x - b.x) < reach &&
  Math.abs(a.y - b.y) < reach &&
  Math.hypot(a.x - b.x, a.y - b.y) < reach;

/** Whether a place is so near a line. */
const beside = (p: TilePoint, line: readonly TilePoint[], reach: number) => {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!,
      b = line[i]!;
    if (Math.min(a.x, b.x) - reach > p.x || Math.max(a.x, b.x) + reach < p.x) continue;
    if (Math.min(a.y, b.y) - reach > p.y || Math.max(a.y, b.y) + reach < p.y) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const on = Math.min(1, Math.max(0, t));
    if (Math.hypot(a.x + dx * on - p.x, a.y + dy * on - p.y) < reach) return true;
  }
  return false;
};

/** A place along a line, and which way it runs there. */
function placeAt(points: readonly TilePoint[], along: number) {
  let left = along;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (step > 0 && (left <= step || i === points.length - 1)) {
      const t = Math.min(1, left / step);
      return {
        at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        hx: (b.x - a.x) / step,
        hy: (b.y - a.y) / step,
      };
    }
    left -= step;
  }
  return undefined;
}

export function humpSites(tile: TileAddress, lines: HumpLines, places: HumpPlaces): Float32Array {
  const perMeter = 1 / metersPerUnit(tile);
  const { school, homes } = HUMPS;
  const rails: TilePoint[][] = [];
  const pointsOf = (line: number) => {
    const points: TilePoint[] = [];
    for (let v = lines.starts[line]!; v < lines.starts[line + 1]!; v++)
      points.push({ x: lines.coords[v * 2]!, y: lines.coords[v * 2 + 1]! });
    return points;
  };
  for (let line = 0; line < lines.kinds.length; line++)
    if (lines.kinds[line] === LifeLine.rail) rails.push(pointsOf(line));

  /** Whether one may lie so far along a line, and where that is. */
  const siteAt = (line: number, points: TilePoint[], along: number): Site | undefined => {
    const place = placeAt(points, along);
    if (!place) return undefined;
    const { at } = place;
    const edge = HUMPS.edge * perMeter;
    if (Math.min(at.x, at.y, TILE_EXTENT - at.x, TILE_EXTENT - at.y) < edge) return undefined;
    const before = placeAt(points, along - 6 * perMeter),
      after = placeAt(points, along + 6 * perMeter);
    for (const other of [before, after])
      if (!other || Math.abs(other.hx * place.hy - other.hy * place.hx) > HUMPS.bend)
        return undefined;
    if (places.marks.some((mark) => near(mark, at, HUMPS.marks * perMeter))) return undefined;
    if (places.signals.some((signal) => near(signal, at, HUMPS.signals * perMeter)))
      return undefined;
    if (rails.some((rail) => beside(at, rail, HUMPS.signals * perMeter))) return undefined;
    return { ...place, width: lines.widths[line]!, line, along };
  };

  /** Those by schools go first, and then the others keep away from them. */
  const bySchool: { site: Site; hash: number }[] = [],
    byHomes: typeof bySchool = [];
  for (let line = 0; line < lines.kinds.length; line++) {
    const id = lines.lineIds[line]!,
      street = places.streets.get(id),
      width = lines.widths[line]!;
    if (!street || width < HUMPS.width[0] || width > HUMPS.width[1]) continue;
    const points = pointsOf(line);
    let length = 0;
    for (let i = 1; i < points.length; i++)
      length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
    const from = HUMPS.junction * perMeter,
      to = length - from;
    if (to < from) continue;
    const step = HUMPS.step * perMeter;
    const grounds = places.schools.filter((ring) =>
      points.some(
        (_, i) => i > 0 && nearBox(ring, points[i - 1]!, points[i]!, school.reach * perMeter),
      ),
    );
    let first = NaN,
      last = NaN;
    if (grounds.length)
      for (let along = from; along <= to; along += step) {
        const { at } = placeAt(points, along)!;
        if (!grounds.some((ring) => beside(at, ring, school.reach * perMeter))) continue;
        if (Number.isNaN(first)) first = along;
        last = along;
      }
    const add = (into: typeof bySchool, along: number) => {
      const site = siteAt(line, points, along);
      // The same place on the same street, whichever way the line was drawn.
      if (site)
        into.push({
          site,
          hash: sample(id, Math.round(site.at.x) * 8192 + Math.round(site.at.y), HUMP_TAG),
        });
    };
    if (!Number.isNaN(first)) {
      const two = last - first > school.two * perMeter;
      for (const along of two ? [first + 2 * step, last - 2 * step] : [(first + last) / 2])
        add(bySchool, along);
    }
    if (street !== 'homes' || sample(id, 0, HUMP_TAG) >= homes.share) continue;
    const count = Math.max(1, Math.floor(length / (homes.every * perMeter)));
    for (let i = 1; i <= count; i++) {
      const along = Math.min(to, Math.max(from, (length * (2 * i - 1)) / (2 * count)));
      const at = placeAt(points, along)?.at;
      if (at && places.homes(at, homes.reach) >= homes.least) add(byHomes, along);
    }
  }

  const kept: Site[] = [];
  for (const [sites, spacing] of [
    [bySchool, school.spacing],
    [byHomes, homes.spacing],
  ] as const)
    for (const { site } of sites.sort((a, b) => a.hash - b.hash))
      if (!kept.some((other) => near(other.at, site.at, spacing * perMeter))) kept.push(site);
  return Float32Array.from(
    kept.flatMap(({ at, hx, hy, width, line, along }) => [at.x, at.y, hx, hy, width, line, along]),
  );
}

/** Whether a ring may be so near a stretch of a line: by the boxes around them. */
function nearBox(ring: readonly TilePoint[], a: TilePoint, b: TilePoint, reach: number) {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of ring) {
    west = Math.min(west, x);
    north = Math.min(north, y);
    east = Math.max(east, x);
    south = Math.max(south, y);
  }
  return (
    Math.min(a.x, b.x) - reach < east &&
    Math.max(a.x, b.x) + reach > west &&
    Math.min(a.y, b.y) - reach < south &&
    Math.max(a.y, b.y) + reach > north
  );
}
