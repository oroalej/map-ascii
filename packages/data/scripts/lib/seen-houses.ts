/**
 * Houses that no list of footprints has, from the yearly pictures of Google's Open Buildings 2.5D
 * Temporal (`seen_houses` in the city config). A picture says how surely each square meter is under
 * a roof, and dips where one roof ends and the next begins. So it is split along those dips, and each
 * piece that nothing mapped stands on becomes a house: a plain rectangle of the piece's size and
 * place, turned the way the houses around it stand.
 */
import type { LngLat } from '@atlas/shared';
import type { AtlasFeature } from '../03-normalize';
import { measureShifts, type BuildingCells, type Shift } from './first-seen';
import { cellAt, type TemporalGrid } from './first-seen-rasters';
import { LAID_ID_PREFIX } from './laid-estates';
import type { OpenBuilding } from './open-buildings-fetch';
import { OPEN_ID_PREFIX, TOMB_KIND } from './open-buildings';
import { fromUtm } from './utm';

/** The data set, as `OpenBuilding.source`. */
export const SEEN_SOURCE = 'Google Open Buildings 2.5D Temporal';

/** Their feature ids start with this. */
export const SEEN_ID_PREFIX = 'seen:';

/** Whether a building was read from a picture, or traced on one. */
export const isFromPicture = (id: string): boolean =>
  id.startsWith(SEEN_ID_PREFIX) || id.startsWith(LAID_ID_PREFIX);

/** The buildings that a map has. Only they say how far a picture is off: the others were read from one. */
export const onTheMap = (buildings: readonly BuildingCells[]): BuildingCells[] =>
  buildings.filter(({ id }) => !isFromPicture(id));

/**
 * What `<city>.houses.pmtiles` holds (18-houses.ts) and `<city>.pmtiles` leaves out: the houses seen
 * here, all that is newer (laid-estates.ts), the tombs, which only a city with `seen_houses` has, and
 * the roofs traced for the city pack.
 */
export const inHousesArchive = ({
  properties: { id, class: cls, kind, roof_color: traced },
}: AtlasFeature): boolean =>
  isFromPicture(id) ||
  traced !== undefined ||
  // OSM has mausoleums too, which stay with the rest of its buildings.
  (id.startsWith(OPEN_ID_PREFIX) && cls === 'building_part' && kind === TOMB_KIND);

/** Presence from which a cell counts as roof: mapped houses come out at their own size with it. */
const ROOF = 0.45;
/** Presence that a piece reaches somewhere, or it is a blur: a shed, a truck, a shadow. */
const SURE = 0.6;
/** How far presence has to sink between two peaks to part them. */
const DIP = 0.05;
/** The least a house takes up, in square meters. */
const LEAST_M2 = 16;
/** A piece with more of it on mapped buildings than this is one of them, drawn a little apart. */
const MAPPED = 0.3;
/** How much of its rectangle a piece fills at least, or it is cut in two where that helps most. */
const FULL = 0.82;
/** Pieces under this size are never cut, in square meters. */
const WHOLE_M2 = 70;
/** Directions tried within a quarter turn. */
const TURNS = 18;
/** Houses this near stand the same way, in meters: one alone is too blurred to tell. */
const NEIGHBORS_M = 30;

type Piece = { xs: number[]; ys: number[] };
type Fit = { x: number; y: number; w: number; h: number; full: number };

/**
 * The picture's roofs, each as the indices of its cells. From the surest cell down, a cell joins the
 * roof it touches; where two meet that both rose clearly above that place, they stay two.
 */
export function roofPieces(grid: TemporalGrid, scale = 200): number[][] {
  const { values, width } = grid;
  const least = Math.round(ROOF * scale);
  const counts = new Uint32Array(256);
  for (const v of values) counts[v]!++;
  const starts = new Uint32Array(257);
  // Highest first; 255 is no data.
  for (let v = 254; v >= least; v--) starts[v] = v === 254 ? 0 : starts[v + 1]! + counts[v + 1]!;
  const total = starts[least]! + counts[least]!;
  const order = new Uint32Array(total);
  const next = starts.slice();
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (v >= least && v !== 255) order[next[v]!++] = i;
  }
  // 1-based labels; `into` links a roof to the one it has joined.
  const label = new Uint32Array(values.length);
  const into: number[] = [0];
  const peak: number[] = [0];
  const root = (l: number) => {
    while (into[l] !== l) l = into[l] = into[into[l]!]!;
    return l;
  };
  const dip = DIP * scale;
  for (const i of order) {
    const v = values[i]!;
    let mine = 0;
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (!label[j]) continue;
      const other = root(label[j]);
      if (!mine) mine = other;
      else if (other !== mine) {
        const [high, low] = peak[other]! > peak[mine]! ? [other, mine] : [mine, other];
        if (peak[low]! - v < dip) into[low] = high;
        mine = high;
      }
    }
    if (!mine) {
      mine = into.length;
      into.push(mine);
      peak.push(v);
    }
    label[i] = mine;
  }
  const pieces = new Map<number, number[]>();
  for (const i of order) {
    const l = root(label[i]!);
    if (peak[l]! < SURE * scale) continue;
    const cells = pieces.get(l);
    if (cells) cells.push(i);
    else pieces.set(l, [i]);
  }
  return [...pieces.values()];
}

/** The rectangle that spreads as the cells do, turned by `turn` radians. */
function fit({ xs, ys }: Piece, turn: number): Fit {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const n = xs.length;
  let [u, v, uu, vv] = [0, 0, 0, 0];
  const [x0, y0] = [xs[0]!, ys[0]!];
  for (let i = 0; i < n; i++) {
    const [dx, dy] = [xs[i]! - x0, ys[i]! - y0];
    const [a, b] = [dx * c + dy * s, dy * c - dx * s];
    u += a;
    v += b;
    uu += a * a;
    vv += b * b;
  }
  [u, v] = [u / n, v / n];
  // An even spread over a length w has the variance w²/12.
  const w = Math.sqrt(12 * Math.max(0, uu / n - u * u) + 1);
  const h = Math.sqrt(12 * Math.max(0, vv / n - v * v) + 1);
  return { x: x0 + u * c - v * s, y: y0 + u * s + v * c, w, h, full: n / (w * h) };
}

/** A piece as the rectangles that it is made of: an L or a row with a gap is more than one. */
function rectangles(piece: Piece, turn: number, depth = 3): Fit[] {
  const whole = fit(piece, turn);
  const n = piece.xs.length;
  if (whole.full >= FULL || n < WHOLE_M2 || depth === 0) return [whole];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  let best: { gain: number; parts: [Piece, Piece] } | undefined;
  for (const [ax, ay, size] of [
    [c, s, whole.w],
    [-s, c, whole.h],
  ] as const)
    for (let at = -size / 2 + 3; at <= size / 2 - 3; at += 1) {
      const parts: [Piece, Piece] = [
        { xs: [], ys: [] },
        { xs: [], ys: [] },
      ];
      for (let i = 0; i < n; i++) {
        const [x, y] = [piece.xs[i]!, piece.ys[i]!];
        const part = parts[(x - whole.x) * ax + (y - whole.y) * ay < at ? 0 : 1];
        part.xs.push(x);
        part.ys.push(y);
      }
      if (parts.some(({ xs }) => xs.length < LEAST_M2)) continue;
      const gain = parts.reduce((sum, p) => sum + (p.xs.length / n) * fit(p, turn).full, 0);
      if (!best || gain > best.gain) best = { gain, parts };
    }
  if (!best || best.gain < whole.full + 0.05) return [whole];
  return best.parts.flatMap((part) => rectangles(part, turn, depth - 1));
}

/** Which way each piece stands, within a quarter turn: as it and its neighbors fill their rectangles best. */
function turnsOf(pieces: readonly { piece: Piece; at: LngLat }[]): number[] {
  const turns = Array.from({ length: TURNS }, (_, i) => (i * Math.PI) / 2 / TURNS);
  const scores = pieces.map(({ piece }) => {
    // How far the piece reaches tells its direction better than how it spreads, which for a square is the same all round.
    return turns.map((turn) => {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < piece.xs.length; i++) {
        const [x, y] = [piece.xs[i]!, piece.ys[i]!];
        const [u, v] = [x * c + y * s, y * c - x * s];
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      return (u1 - u0 + 1) * (v1 - v0 + 1);
    });
  });
  const cells = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / NEIGHBORS_M)},${Math.floor(y / NEIGHBORS_M)}`; // prettier-ignore
  pieces.forEach(({ at }, i) => {
    const near = cells.get(key(...at));
    if (near) near.push(i);
    else cells.set(key(...at), [i]);
  });
  return pieces.map(({ at: [x, y] }, i) => {
    const total = scores[i]!.map((score) => 2 * score);
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1])
        for (const j of cells.get(key(x + dx * NEIGHBORS_M, y + dy * NEIGHBORS_M)) ?? []) {
          const [ox, oy] = pieces[j]!.at;
          if (j === i || Math.hypot(ox - x, oy - y) > NEIGHBORS_M) continue;
          scores[j]!.forEach((score, t) => (total[t]! += score));
        }
    return turns[total.indexOf(Math.min(...total))]!;
  });
}

/**
 * The houses that `grid` shows at the places `wanted` and none of `mapped` stands on, as footprints for `openBuildingFeatures`, which trims them to the roads and drops what is in the way.
 */
export function seenHouses(
  grid: TemporalGrid,
  mapped: readonly BuildingCells[],
  wanted: (at: LngLat) => boolean = () => true,
): OpenBuilding[] {
  const { width, bbox } = grid;
  const taken = new Uint8Array(grid.values.length);
  for (const { cells } of mapped)
    for (const [x, y] of cells) {
      const cell = cellAt(grid, x, y);
      if (cell >= 0) taken[cell] = 1;
    }
  const shiftOf = measureShifts(mapped, grid);
  const zone = { zone: grid.epsg % 100, south: grid.epsg > 32_700 };
  const free: { piece: Piece; at: LngLat }[] = [];
  for (const cells of roofPieces(grid)) {
    if (cells.length < LEAST_M2) continue;
    const places = cells.map((i): LngLat => [bbox[0] + (i % width), bbox[3] - Math.floor(i / width) - 1]); // prettier-ignore
    const [dx, dy]: Shift = shiftOf({ id: '', cells: [places[0]!] });
    const piece: Piece = { xs: [], ys: [] };
    let [x, y] = [0, 0];
    for (const [px, py] of places) {
      const cell = cellAt(grid, px - dx, py - dy);
      if (cell < 0 || taken[cell]) continue;
      piece.xs.push(px - dx + 0.5);
      piece.ys.push(py - dy + 0.5);
      x += px - dx + 0.5;
      y += py - dy + 0.5;
    }
    const n = piece.xs.length;
    if (n < LEAST_M2 || n < cells.length * (1 - MAPPED)) continue;
    const at: LngLat = [x / n, y / n];
    if (wanted(fromUtm(at, zone))) free.push({ piece, at });
  }
  const turns = turnsOf(free);
  const ids = new Set<string>();
  return free.flatMap(({ piece }, i) =>
    rectangles(piece, turns[i]!).flatMap((r): OpenBuilding[] => {
      const by = Math.sqrt(Math.min(1, r.full)) / 2;
      const [w, h] = [r.w * by, r.h * by];
      if (4 * w * h < LEAST_M2) return [];
      const [c, s] = [Math.cos(turns[i]!), Math.sin(turns[i]!)];
      // Named after where it stands, so that a rebuild gives the same house the same id.
      const id = [r.x, r.y].map((v) => Math.round(v).toString(16).padStart(6, '0')).join('');
      if (ids.has(id)) return [];
      ids.add(id);
      const ring = [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
        [-w, -h],
      ].map(([u, v]) =>
        // prettier-ignore
        fromUtm([r.x + u! * c - v! * s, r.y + u! * s + v! * c], zone),
      );
      return [{ id, source: SEEN_SOURCE, ring }];
    }),
  );
}
