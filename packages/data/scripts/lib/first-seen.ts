/**
 * The first yearly satellite picture that shows each building (`pnpm data:first-seen`). Three
 * things make the pictures harder to read than "is there a building here": each year is shifted a
 * few meters against the map (as much as 10 m, and differently across a city), the model's
 * confidence wobbles from year to year, and next-door houses blur into each other. So the shift is
 * measured and taken out first, and only a clear, lasting rise counts.
 */
import type { BBox, LngLat } from '@atlas/shared';
import type { FirstSeen } from '@atlas/shared/schemas';
import type { Footprint } from './first-seen-footprints';
import { cellAt, toUtm, valueAt, type TemporalGrid } from './first-seen-rasters';

/** How far a year's picture is looked for around the map's position, in meters each way. */
export const MAX_SHIFT_M = 12;
/** The shift is measured per block of this size, in meters. */
const BLOCK_M = 1000;
/** A block with fewer buildings than this borrows its neighbors'. */
const MIN_BUILDINGS = 400;
/** Buildings measured per block, and cells per building: plenty for an average, and quick. */
const MAX_BUILDINGS = 250;
const MAX_CELLS = 40;

/** Average presence over a footprint before a building: nothing, or a neighbor's blur. */
export const ABSENT = 0.15;
/** …and after: small houses rarely get far above this. */
export const PRESENT = 0.3;
/** The rise between the two. */
export const RISE = 0.25;
/** The rise when a single year is all there is on one side of it. */
export const LONE_YEAR_RISE = 0.35;

/** A building as the 1 m UTM cells its footprint covers, by their south-west corners. */
export type BuildingCells = { id: string; cells: LngLat[] };

/** [east, north] meters to add to a footprint to find it in a year's picture. */
export type Shift = readonly [number, number];

const inRings = (rings: readonly LngLat[][], x: number, y: number) => {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]!;
      const [bx, by] = ring[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
};

/** The cells whose centers a footprint covers, or the one it is on when it covers none. */
export function buildingCells(
  { id, polygons }: Footprint,
  project: (position: LngLat) => LngLat,
): BuildingCells {
  // Tiles overlap a little, so two pieces of one footprint can cover the same cell.
  const cells = new Map<string, LngLat>();
  for (const polygon of polygons) {
    const rings = polygon.map((ring) => ring.map(project));
    const xs = rings[0]!.map(([x]) => x);
    const ys = rings[0]!.map(([, y]) => y);
    for (let y = Math.floor(Math.min(...ys)); y < Math.max(...ys); y++)
      for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x++)
        if (inRings(rings, x + 0.5, y + 0.5)) cells.set(`${x},${y}`, [x, y]);
  }
  if (cells.size) return { id, cells: [...cells.values()] };
  const ring = polygons[0]![0]!.slice(1).map(project);
  const middle = (axis: 0 | 1) =>
    Math.floor(ring.reduce((sum, position) => sum + position[axis], 0) / ring.length);
  return { id, cells: [[middle(0), middle(1)]] };
}

/** The area to read: every building with room for the largest shift. */
export function cellsBbox(buildings: readonly BuildingCells[]): BBox {
  const bbox: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { cells } of buildings)
    for (const [x, y] of cells) {
      bbox[0] = Math.min(bbox[0], x - MAX_SHIFT_M);
      bbox[1] = Math.min(bbox[1], y - MAX_SHIFT_M);
      bbox[2] = Math.max(bbox[2], x + 1 + MAX_SHIFT_M);
      bbox[3] = Math.max(bbox[3], y + 1 + MAX_SHIFT_M);
    }
  return bbox;
}

/** Average presence over a building's cells, shifted; NaN where the pictures have no data. */
export function meanPresence(
  grid: TemporalGrid,
  cells: readonly LngLat[],
  [dx, dy]: Shift,
): number {
  let sum = 0;
  let count = 0;
  for (const [x, y] of cells) {
    const presence = valueAt(grid, cellAt(grid, x + dx, y + dy));
    if (presence === undefined) continue;
    sum += presence;
    count++;
  }
  return count ? sum / count : NaN;
}

const blockOf = ([x, y]: LngLat): LngLat => [Math.floor(x / BLOCK_M), Math.floor(y / BLOCK_M)];
const thin = <T>(items: readonly T[], most: number) => {
  const step = Math.ceil(items.length / most);
  return items.filter((_, i) => i % step === 0);
};

/**
 * How far one year's picture is shifted, for every building: the shift that puts the most presence
 * inside the footprints of its block. New buildings don't upset it; where nothing stands yet, no
 * shift scores better than another. Where there are none it goes by the nearest block that has some.
 */
export function measureShifts(
  buildings: readonly BuildingCells[],
  grid: TemporalGrid,
): (building: BuildingCells) => Shift {
  const side = 2 * MAX_SHIFT_M + 1;
  const shifts = Array.from({ length: side * side }, (_, i): Shift => [
    (i % side) - MAX_SHIFT_M,
    Math.floor(i / side) - MAX_SHIFT_M,
  ]);
  const members = new Map<string, { block: LngLat; buildings: BuildingCells[] }>();
  for (const building of buildings) {
    const block = blockOf(building.cells[0]!);
    const entry = members.get(block.join()) ?? { block, buildings: [] };
    entry.buildings.push(building);
    members.set(block.join(), entry);
  }
  const blocks = [...members.values()].map((entry) => {
    const sample = thin(entry.buildings, MAX_BUILDINGS).map(({ cells }) => thin(cells, MAX_CELLS));
    const scores = shifts.map((shift) =>
      sample.reduce((sum, cells) => sum + (meanPresence(grid, cells, shift) || 0), 0),
    );
    // A thinned block still speaks for all of its buildings.
    const weight = entry.buildings.length / sample.length;
    return { ...entry, scores: scores.map((score) => score * weight) };
  });
  const found = new Map<string, Shift>();
  for (const { block } of blocks) {
    const distance = (other: LngLat) =>
      Math.max(Math.abs(other[0] - block[0]), Math.abs(other[1] - block[1]));
    // Always with the blocks around it, so the shift changes gradually; further when few.
    let near: typeof blocks = [];
    for (let reach = 1; reach === 1 || near.length < blocks.length; reach++) {
      near = blocks.filter((other) => distance(other.block) <= reach);
      if (near.reduce((sum, other) => sum + other.buildings.length, 0) >= MIN_BUILDINGS) break;
    }
    const total = shifts.map((_, i) => near.reduce((sum, other) => sum + other.scores[i]!, 0));
    const best = Math.max(...total);
    // Nothing standing anywhere near: leave the picture where it is.
    found.set(block.join(), best > 0 ? shifts[total.indexOf(best)]! : [0, 0]);
  }
  return ({ cells }) => {
    const block = blockOf(cells[0]!);
    const key = block.join();
    let shift = found.get(key);
    if (!shift) {
      const away = ({ block: [x, y] }: { block: LngLat }) => Math.hypot(x - block[0], y - block[1]);
      const nearest = blocks.reduce<(typeof blocks)[number] | undefined>(
        (best, other) => (best && away(best) <= away(other) ? best : other),
        undefined,
      );
      shift = (nearest && found.get(nearest.block.join())) ?? [0, 0];
      found.set(key, shift);
    }
    return shift;
  };
}

const average = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** A building's place in the yearly pictures. */
export type Sighting = { seen: 'first_year' | 'unseen' } | { seen: 'later'; year: number };

/**
 * When a building was first seen, from its average presence in each year. It counts as seen later
 * only if one year splits the series into low years and high years (the split that fits best),
 * with every year on its own side of the halfway level. Everything else is either there from the
 * first year or not clear enough to say.
 */
export function sighting(series: readonly number[], years: readonly number[]): Sighting {
  if (series.some(Number.isNaN)) return { seen: 'unseen' };
  let split = { at: 0, before: 0, after: 0, fit: 0 };
  for (let at = 1; at < series.length; at++) {
    const before = average(series.slice(0, at));
    const after = average(series.slice(at));
    // What a step here explains of the series' spread.
    const fit = ((at * (series.length - at)) / series.length) * (after - before) ** 2;
    if (after > before && fit > split.fit) split = { at, before, after, fit };
  }
  const { at, before, after } = split;
  const halfway = (before + after) / 2;
  const lone = at === 1 || at === series.length - 1;
  if (
    at > 0 &&
    before <= ABSENT &&
    after >= PRESENT &&
    after - before >= (lone ? LONE_YEAR_RISE : RISE) &&
    series.every((presence, i) => presence >= halfway === i >= at)
  )
    return { seen: 'later', year: years[at]! };
  return { seen: series[0]! >= PRESENT ? 'first_year' : 'unseen' };
}

const SOURCE: FirstSeen['source'] = {
  title: 'Google Open Buildings 2.5D Temporal (v1)',
  url: 'https://sites.research.google/gr/open-buildings/temporal',
  license: 'CC BY 4.0',
};
const METHOD =
  "Average building presence (the model's confidence, 0 to 1) inside each present-day footprint, " +
  "one picture a year, after measuring and removing each year's shift against the map per " +
  `${BLOCK_M / 1000} km block. A building is listed under the first year it is seen if one step ` +
  `splits its years into absent (average at most ${ABSENT}) and present (at least ${PRESENT}), ` +
  `with a rise of at least ${RISE} (${LONE_YEAR_RISE} when only one year is on either side) and ` +
  'every year on its own side of the halfway level. Buildings that are not clear are counted as ' +
  'unseen and not listed. First seen is not the year of construction.';

/** The pack's `history/first-seen.json` for these sightings. */
export function firstSeenFile(
  sightings: ReadonlyMap<string, Sighting>,
  years: readonly number[],
): FirstSeen {
  const buildings = { first_year: 0, later: 0, unseen: 0 };
  const lists: Record<string, string[]> = {};
  for (const [id, sighting] of sightings) {
    buildings[sighting.seen]++;
    if (sighting.seen === 'later') (lists[sighting.year] ??= []).push(id);
  }
  for (const list of Object.values(lists)) list.sort();
  return {
    source: SOURCE,
    method: METHOD,
    years: [years[0]!, years.at(-1)!],
    buildings,
    first_seen: lists,
  };
}

/** Compact but diffable: one line per field, and per year of ids. */
export function formatFirstSeen({ first_seen, ...rest }: FirstSeen): string {
  const lines = (value: object, indent: string) =>
    Object.entries(value).map(
      ([key, v]) => `${indent}${JSON.stringify(key)}: ${JSON.stringify(v)}`,
    );
  return [
    '{',
    `${lines(rest, '  ').join(',\n')},`,
    '  "first_seen": {',
    lines(first_seen, '    ').join(',\n'),
    '  }',
    '}\n',
  ].join('\n');
}

/** Buildings as cells in the UTM zone of `zone`. */
export const inZone = (footprints: readonly Footprint[], zone: number, south: boolean) =>
  footprints.map((footprint) => buildingCells(footprint, (p) => toUtm(p, zone, south)));
