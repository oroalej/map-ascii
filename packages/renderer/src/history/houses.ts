/**
 * Where the illustrated houses of a settlement stand (`HistorySettlement`): inside its outline,
 * clear of what is known to have stood there, most of them along its streets and the river. The
 * place has a source; the houses only show what such a place looked like. The same settlement
 * always gets the same houses.
 */
import {
  pointInPolygon,
  shownIn,
  type CityHistory,
  type HistoryFeature,
  type HistoryPosition,
  type HistorySettlement,
} from '@atlas/shared';
import { hashString } from '../raster/tile-space';

/** `hashString`, stirred: neighboring grid places must not come out alike in any of its bits. */
export function scatter(text: string): number {
  let h = hashString(text);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

type Point = [number, number];
/** A house: its corners as [lng, lat], a closed ring, its height, m, and what it is roofed with. */
export type House = { id: string; ring: HistoryPosition[]; height: number; iron: boolean };

const METERS = 111_320;
/** Between two houses' middles, m: no closer, and no farther however few they are. */
const PITCH = { min: 12, max: 24 };
/** Rows of houses run askew, radians: along the map's rows of characters, whole rows would fall between them. */
const SKEW = { sin: Math.sin(0.4), cos: Math.cos(0.4) };
/** What a house's middle keeps from a street's edge, which it faces, or from any wall or water, m. */
const CLEAR = { street: 5.5, wall: 6.2 };

/** The lines a feature is made of: a ring closes on itself. */
const linesOf = ({ geometry }: HistoryFeature): readonly (readonly HistoryPosition[])[] =>
  geometry.type === 'LineString'
    ? [geometry.coordinates]
    : geometry.type === 'Polygon'
      ? geometry.coordinates
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates.flat()
        : [];

/** How far a point is from a line, and which way the line runs there. */
function nearest(x: number, y: number, line: readonly Point[]): { far: number; angle: number } {
  let far = Infinity,
    angle = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!,
      [bx, by] = line[i]!;
    const dx = bx - ax,
      dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(x - ax - t * dx, y - ay - t * dy);
    if (d < far) {
      far = d;
      angle = Math.atan2(dy, dx);
    }
  }
  return { far, angle };
}

const overlaps = (a: HistorySettlement, b: HistoryFeature) =>
  shownIn(b, a.start_year) ||
  (b.start_year > a.start_year && (a.end_year === undefined || b.start_year < a.end_year));

export function housesOf(settlement: HistorySettlement, features: readonly HistoryFeature[]) {
  const { houses, iron = 0 } = settlement;
  if (houses === 'today') return [];
  const [lng0, lat0] = settlement.ring[0]!;
  const kx = METERS * Math.cos((lat0 * Math.PI) / 180);
  const local = ([lng, lat]: HistoryPosition): Point => [(lng - lng0) * kx, (lat - lat0) * METERS];
  const ring = settlement.ring.map(local);
  const xs = ring.map(([x, y]) => x * SKEW.cos + y * SKEW.sin),
    ys = ring.map(([x, y]) => y * SKEW.cos - x * SKEW.sin);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;

  const streets: { line: Point[]; half: number }[] = [];
  const walls: { rings: Point[][] }[] = [];
  for (const feature of features) {
    // Whatever stood at any time while these houses did: they don't move for a new street.
    if (!overlaps(settlement, feature)) continue;
    const lines = linesOf(feature).map((line) => line.map(local));
    if (feature.class === 'path')
      for (const line of lines) streets.push({ line, half: (feature.width ?? 4) / 2 });
    else if (feature.geometry.type !== 'LineString') walls.push({ rings: lines });
  }

  let area = 0;
  for (let i = 1; i < ring.length; i++)
    area += (ring[i - 1]![0] * ring[i]![1] - ring[i]![0] * ring[i - 1]![1]) / 2;
  const pitch = Math.max(
    PITCH.min,
    Math.min(PITCH.max, Math.sqrt((Math.abs(area) * 0.7) / houses)),
  );
  const found: { rank: number; house: House }[] = [];
  let row = 0;
  for (let gy = box[1]; gy <= box[3]; gy += pitch, row++)
    for (let col = 0, gx = box[0] + ((row & 1) * pitch) / 2; gx <= box[2]; gx += pitch, col++) {
      const h = scatter(`${settlement.id}/${row}/${col}`);
      const roll = (shift: number) => ((h >>> shift) & 63) / 63;
      const u = gx + (roll(0) - 0.5) * pitch * 0.35,
        v = gy + (roll(6) - 0.5) * pitch * 0.35;
      const x = u * SKEW.cos - v * SKEW.sin,
        y = u * SKEW.sin + v * SKEW.cos;
      if (!pointInPolygon([x, y], [ring])) continue;
      let far = Infinity,
        angle = 0,
        blocked = false;
      for (const { line, half } of streets) {
        const at = nearest(x, y, line);
        if (at.far < half + CLEAR.street) blocked = true;
        if (at.far < far) ({ far, angle } = at);
      }
      for (const { rings } of walls) {
        if (blocked) break;
        if (pointInPolygon([x, y], rings)) blocked = true;
        for (const one of rings) if (nearest(x, y, one).far < CLEAR.wall) blocked = true;
      }
      if (blocked) continue;
      // Along the street nearby, else along the settlement's own edge; none quite square to it.
      if (far > 90) angle = nearest(x, y, ring).angle;
      angle += (roll(12) - 0.5) * 0.3 + ((h >>> 18) & 1 ? Math.PI / 2 : 0);
      const long = 3.8 + 1.2 * roll(20),
        wide = 2.8 + 0.8 * roll(25);
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const corners = [
        [-long, -wide],
        [long, -wide],
        [long, wide],
        [-long, wide],
        [-long, -wide],
      ].map(([u, v]): HistoryPosition => [
        lng0 + (x + u! * c - v! * s) / kx,
        lat0 + (y + u! * s + v! * c) / METERS,
      ]);
      found.push({
        rank: Math.min(far, 200) / 200 + 0.7 * roll(10),
        house: {
          id: `${settlement.id}/${row}-${col}`,
          ring: corners,
          height: 3 + ((h >>> 24) & 1),
          iron: roll(18) < iron,
        },
      });
    }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, houses)
    .map(({ house }) => house);
}

/** Every settlement's houses, laid out once. */
export function createHouses(history: CityHistory) {
  const laid = new Map<string, House[]>();
  return (settlement: HistorySettlement): readonly House[] => {
    let houses = laid.get(settlement.id);
    if (!houses) laid.set(settlement.id, (houses = housesOf(settlement, history.features)));
    return houses;
  };
}
