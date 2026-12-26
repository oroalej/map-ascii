/**
 * What grows on the ground that no map says anything of (`<city>.greens.pmtiles`): woods and groves,
 * grass, and fields. Sentinel-2 tells them apart by how green each spot stays through the year
 * (greens-fetch.ts): leaves stay, a field is bare once it is plowed, and grass is in between. The
 * canopy height map says where trees are tall. Next to houses it says nothing: 10 m is too coarse
 * for yards.
 */
import type { LngLat, StripsConfig } from '@atlas/shared';
import simplify from '@turf/simplify';
import { contours } from 'd3-contour';
import type { Feature, Polygon, Position } from 'geojson';
import { toCells, type CanopyGrid } from './canopy-fetch';
import { cellAt, Covered, GREENEST, GREENS_CELL, type GreensExtent, type GreensGrid } from './greens-fetch'; // prettier-ignore
import { toUtm } from './utm';

/** In the order of their numbers in a grid. */
const KINDS = ['none', 'trees', 'grass', 'farmland'] as const;
type Kind = (typeof KINDS)[number];
export type GreenKind = Exclude<Kind, 'none'>;
const numberOf = (kind: Kind) => KINDS.indexOf(kind);

/** How green (NDVI) a place is, and by how much that differs through the year. */
const GREEN = {
  /** Less than this on most days is no plants at all. */
  bare: 0.45,
  /** Trees never fall below the first, and don't change by more than the second. */
  trees: [0.62, 0.2],
  /** Canopy over this share of a cell is trees, where it is at least this green. */
  canopy: 0.35,
  under: 0.5,
  /** Fields change more than this: where WorldCover has crops, and elsewhere. */
  crops: 0.27,
  other: 0.34,
  /** Or they lie bare for a while: below the first, though they grow to the second. */
  plowed: [0.4, 0.55],
} as const;
/** Canopy lower than this is shrubs and crops, m. */
const TALL = 3;
/** The least of each that is drawn, cells; smaller patches take what is round them. */
const LEAST: Record<GreenKind, number> = { trees: 10, grass: 15, farmland: 25 };
/** Over how many cells the edges are evened out (a normal curve's width). */
const EVEN = 1.1;
/** How near to a house nothing is said, cells, and how far an outline may be off, degrees (some 2.5 m). */
const YARD = 1;
const COARSE = 2.3e-5;

/** What is known of the ground in a cell from the map: nothing may be drawn there, or no field. */
export const Taken = { none: 0, fields: 1, all: 2 } as const;

/**
 * Marks the areas of long strips (`climate.crops.strips`), which are all fields: there the strip that
 * rested on the clear days looks like grass, and would leave a hole among the others.
 */
export function strippedBy(extent: GreensExtent, areas: StripsConfig['areas'] = []): Uint8Array {
  const { width, height, zone, left, top } = extent;
  const stripped = new Uint8Array(width * height);
  for (const { middle, bearing, size } of areas) {
    const [east, north] = toUtm(middle, { zone, south: false });
    const [x, y] = [east / GREENS_CELL - left, top - north / GREENS_CELL];
    const [along, across] = size.map((v) => v / 2 / GREENS_CELL) as [number, number];
    const turn = (bearing * Math.PI) / 180;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    const reach = Math.hypot(along, across);
    for (let row = Math.max(0, Math.floor(y - reach)); row < Math.min(height, y + reach); row++)
      for (let col = Math.max(0, Math.floor(x - reach)); col < Math.min(width, x + reach); col++) {
        const [dx, dy] = [col + 0.5 - x, row + 0.5 - y];
        if (Math.abs(dx * sin - dy * cos) < along && Math.abs(dx * cos + dy * sin) < across)
          stripped[row * width + col] = 1;
      }
  }
  return stripped;
}

/** Marks what the map's own features take. */
export function takenBy(extent: GreensExtent, features: Iterable<Feature>): Uint8Array {
  const { width, height, zone, left, top } = extent;
  const taken = new Uint8Array(width * height);
  const mark = (rings: readonly Position[][], how: number, round: number) => {
    const at = rings.map((ring) =>
      ring.map((place) => {
        const [x, y] = toUtm(place, { zone, south: false });
        return [x / GREENS_CELL - left, top - y / GREENS_CELL] as const;
      }),
    );
    const outer = at[0];
    if (!outer?.length) return;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of outer)
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    if (round) {
      for (
        let row = Math.max(0, Math.floor(y0) - round);
        row <= Math.min(height - 1, Math.floor(y1) + round);
        row++
      )
        // prettier-ignore
        for (let col = Math.max(0, Math.floor(x0) - round); col <= Math.min(width - 1, Math.floor(x1) + round); col++) // prettier-ignore
          taken[row * width + col] = Math.max(how, taken[row * width + col]!);
      return;
    }
    // Along the middle of each row of cells, between the edges that it crosses.
    for (
      let row = Math.max(0, Math.floor(y0));
      row <= Math.min(height - 1, Math.floor(y1));
      row++
    ) {
      const y = row + 0.5;
      const crossings = at
        .flatMap((ring) =>
          ring.flatMap((b, i) => {
            const a = ring[(i || ring.length) - 1]!;
            return a[1] > y === b[1] > y ? [] : [a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])]; // prettier-ignore
          }),
        )
        .sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2)
        for (
          let col = Math.max(0, Math.ceil(crossings[i]! - 0.5));
          col <= Math.min(width - 1, crossings[i + 1]! - 0.5);
          col++
        )
          // prettier-ignore
          taken[row * width + col] = Math.max(how, taken[row * width + col]!);
    }
  };
  for (const { geometry, properties } of features) {
    const { class: name = '', height: high = 0 } = (properties ?? {}) as { class?: string; height?: number }; // prettier-ignore
    if (properties?.region === true) continue;
    const house = name.startsWith('building') && high > 0;
    const how =
      house || name.startsWith('water_') || LAID.has(name)
        ? Taken.all
        : AREAS.has(name)
          ? Taken.fields
          : 0;
    if (!how) continue;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : []; // prettier-ignore
    for (const rings of polygons) mark(rings, how, house ? YARD : 0);
  }
  return taken;
}
/** Ground that is laid: a tree over it stands beside it, and cars park and people play under it. */
const LAID: ReadonlySet<string> = new Set(['parking', 'paving', 'pitch']);
/** Other ground that somebody has mapped: whatever grows there, it is no other field. */
const AREAS: ReadonlySet<string> = new Set(['farmland', 'grass', 'park', 'planting', 'shrubs', 'trees']); // prettier-ignore

/** The share of each cell that has canopy over it. */
export function canopyShare(extent: GreensExtent, canopy: CanopyGrid | undefined): Float32Array {
  const { width, height } = extent;
  const out = new Float32Array(width * height);
  if (!canopy) return out;
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const [x, y] = toCells(cellAt(extent, col, row)),
        [right, bottom] = toCells(cellAt(extent, col + 1, row + 1));
      let [tall, all] = [0, 0];
      for (
        let r = Math.max(0, Math.round(y) - canopy.top);
        r < Math.min(canopy.height, Math.round(bottom) - canopy.top);
        r++
      )
        // prettier-ignore
        for (let c = Math.max(0, Math.round(x) - canopy.left); c < Math.min(canopy.width, Math.round(right) - canopy.left); c++) { // prettier-ignore
          all++;
          if (canopy.values[r * canopy.width + c]! >= TALL) tall++;
        }
      out[row * width + col] = all ? tall / all : 0;
    }
  return out;
}

/** Evens a grid out with a normal curve `EVEN` cells wide; past its edge it goes on as it is there. */
function evened(from: Float32Array, width: number): Float32Array {
  const reach = Math.ceil(3 * EVEN);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-((i - reach) ** 2) / (2 * EVEN ** 2)),
  );
  const all = weights.reduce((sum, w) => sum + w, 0);
  const height = from.length / width;
  const along = (
    values: Float32Array,
    step: number,
    count: number,
    line: number,
    lines: number,
  ) => {
    const out = new Float32Array(values.length);
    for (let l = 0; l < lines; l++)
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = -reach; k <= reach; k++)
          sum += weights[k + reach]! * values[l * line + Math.min(count - 1, Math.max(0, i + k)) * step]!; // prettier-ignore
        out[l * line + i * step] = sum / all;
      }
    return out;
  };
  return along(along(from, 1, width, width, height), width, height, 1, width);
}

/** The cells of patches of `is` with fewer than `least` of them. */
export function smallPatches(
  is: (i: number) => boolean,
  cells: number,
  width: number,
  least: number,
) {
  // prettier-ignore
  const seen = new Uint8Array(cells);
  const small: number[] = [];
  for (let start = 0; start < cells; start++) {
    if (seen[start] || !is(start)) continue;
    const patch = [start];
    seen[start] = 1;
    for (let k = 0; k < patch.length; k++) {
      const i = patch[k]!;
      const col = i % width;
      for (const [next, on] of [
        [i - 1, col > 0],
        [i + 1, col < width - 1],
        [i - width, i >= width],
        [i + width, i + width < cells],
      ] as const)
        // prettier-ignore
        if (on && !seen[next] && is(next)) {
          seen[next] = 1;
          patch.push(next);
        }
    }
    if (patch.length < least) small.push(...patch);
  }
  return small;
}

/** What each cell is by itself. */
export function kindOf(
  { least, usual, most, cover }: Record<'least' | 'usual' | 'most' | 'cover', number>,
  canopy: number,
): Kind {
  if (!usual || cover === Covered.water) return 'none';
  const [low, middle, high] = [least / GREENEST, usual / GREENEST, most / GREENEST];
  if (canopy >= GREEN.canopy && middle > GREEN.under) return 'trees';
  if (cover === Covered.built) return 'none';
  const change = high - low;
  if (cover === Covered.trees && low > GREEN.trees[0] && change < GREEN.trees[1]) return 'trees';
  const [bare, grown] = GREEN.plowed;
  if (
    change > (cover === Covered.crops ? GREEN.crops : GREEN.other) ||
    (low < bare && high > grown)
  )
    return high > GREEN.bare ? 'farmland' : 'none';
  return middle < GREEN.bare ? 'none' : 'grass';
}

/** The city's woods, grass and fields, as areas whose edges meet. */
export function greensOf(
  grid: GreensGrid,
  canopy: Float32Array,
  taken: Uint8Array,
  stripped?: Uint8Array,
): Feature<Polygon, { id: string; class: GreenKind }>[] {
  const { width, height } = grid;
  const cells = width * height;
  const votes = KINDS.map(() => new Float32Array(cells));
  for (let i = 0; i < cells; i++) {
    let kind: Kind =
      taken[i] === Taken.all
        ? 'none'
        : kindOf(
            { least: grid.least[i]!, usual: grid.usual[i]!, most: grid.most[i]!, cover: grid.cover[i]! }, // prettier-ignore
            canopy[i]!,
          );
    if (kind === 'grass' && stripped?.[i]) kind = 'farmland';
    if (kind === 'farmland' && taken[i] === Taken.fields) kind = 'none';
    votes[numberOf(kind)]![i] = 1;
  }
  const even = votes.map((vote) => evened(vote, width));
  const winner = (i: number) => {
    let best = 0;
    for (let k = 1; k < KINDS.length; k++) if (even[k]![i]! > even[best]![i]!) best = k;
    return best;
  };
  const kinds = Uint8Array.from({ length: cells }, (_, i) => winner(i));
  for (const kind of ['trees', 'farmland', 'grass'] as const) {
    const own = numberOf(kind);
    for (const i of smallPatches((i) => kinds[i] === own, cells, width, LEAST[kind])) {
      even[own]![i] = -1;
      kinds[i] = winner(i);
    }
  }

  const features: Feature<Polygon, { id: string; class: GreenKind }>[] = [];
  const outline = contours().size([width, height]).thresholds([0]);
  for (const kind of ['trees', 'grass', 'farmland'] as const) {
    const own = even[numberOf(kind)]!;
    const others = even.filter((votes) => votes !== own);
    // By how much it wins: 0 along the edge to whatever is beside it, from either side.
    const ahead = Array.from(
      own,
      (vote, i) => vote - Math.max(...others.map((votes) => votes[i]!)),
    );
    for (const polygon of outline(ahead)[0]!.coordinates) {
      const rings = polygon.map((ring) => ring.map(([x, y]) => cellAt(grid, x!, y!)));
      const shape = simplify({ type: 'Polygon' as const, coordinates: rings }, { tolerance: COARSE, highQuality: true }); // prettier-ignore
      // A ring of three points and its start is a sliver that simplifying left behind.
      const coordinates = shape.coordinates.filter((ring, i) => i === 0 || ring.length > 4);
      if (coordinates[0]!.length < 5) continue;
      const [col, row] = polygon[0]![0]!.map(Math.round) as LngLat;
      features.push({
        type: 'Feature',
        properties: { id: `green:${kind}/${grid.left + col}/${grid.top - row}`, class: kind },
        geometry: { type: 'Polygon', coordinates: coordinates.map((ring) => ring.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6))) }, // prettier-ignore
      });
    }
  }
  return features;
}
