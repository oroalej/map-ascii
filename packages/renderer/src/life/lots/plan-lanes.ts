/** The service streets about a tile's parking lots, and where along them there is a place for a bay. */
import { bayPlaces } from '../../raster/lot-bays';
import { bendRoads, buildingsNear, distinct, roomBeside } from '../../raster/road-lines';
import { DEFAULT_ROAD_WIDTH_M } from '../config';
import { LifeLine } from '../geometry';
import { boundsOf, type Point } from '../occupancy';
import type { TileLife } from '../simulate';

export type Box = ReturnType<typeof boundsOf>;
export const overlaps = ([ax0, ay0, ax1, ay1]: Box, [bx0, by0, bx1, by1]: Box, pad = 0) =>
  ax0 - pad <= bx1 && ax1 + pad >= bx0 && ay0 - pad <= by1 && ay1 + pad >= by0;

/** A place on the middle of a street that a bay may lie beside, and which way the street goes. */
export type Place = { along: number; x: number; y: number; dx: number; dy: number };
/** A piece of street between two junctions, in m of the tile. */
export type Lane = {
  /** Its line in the tile. */
  line: number;
  half: number;
  points: Point[];
  box: Box;
  places: Place[];
};

/** How far off a lot a street may be for its curves to matter to those that serve it, m. */
const REACH = 15;
/** A bay keeps this far from where a street leaves on the other side of its own, m. */
const OPPOSITE = 2;

const widthOf = (life: TileLife, line: number) => life.geo.widths[line] || DEFAULT_ROAD_WIDTH_M;

/** A street as it was before junctions cut it, as its paint counts from its own start. */
type Street = { points: Point[]; lines: { line: number; from: number }[] };

function streetsOf(life: TileLife): Street[] {
  const { geo } = life;
  const out: Street[] = [];
  let before = -1,
    length = 0;
  for (let line = 0; line < geo.kinds.length; line++) {
    if (geo.kinds[line]! > LifeLine.roadMinor) continue;
    const points: Point[] = [];
    for (let v = geo.starts[line]!; v < geo.starts[line + 1]!; v++)
      points.push({ x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! });
    const last = out.at(-1)?.points.at(-1),
      first = points[0]!;
    if (
      before === line - 1 &&
      geo.lineIds?.[line] === geo.lineIds?.[before] &&
      last?.x === first.x &&
      last.y === first.y
    ) {
      out.at(-1)!.lines.push({ line, from: length });
      out.at(-1)!.points.push(...points.slice(1));
    } else {
      out.push({ points, lines: [{ line, from: 0 }] });
      length = 0;
    }
    before = line;
    length += life.lineLength(line);
  }
  return out;
}

/** The service streets that come near one of the lots, given by their bounds in tile units. */
export function lanesNear(life: TileLife, lots: readonly Box[]): Lane[] {
  const { geo, perMeter } = life;
  const about = (box: Box, m: number) => lots.some((lot) => overlaps(lot, box, m * perMeter));
  const streets = streetsOf(life).filter(({ points }) => about(boundsOf(points), REACH));
  if (!streets.length) return [];
  const buildings = (geo.areas ?? [])
    .filter(({ kind, water, rings }) => {
      return kind === 'blocked' && !water && rings[0] && about(boundsOf(rings[0]), 2 * REACH);
    })
    .map(({ rings }) => rings);
  const room = roomBeside(buildingsNear(buildings, 1 / perMeter), 1 / perMeter);
  // The curves that the map draws them with (raster/geometry.ts `tileRoads`).
  const paths = bendRoads(
    streets.map(({ points }) => distinct(points)),
    1 / perMeter,
    (curve, sharing) =>
      room(curve, Math.max(...sharing.map((s) => widthOf(life, streets[s]!.lines[0]!.line)))),
  );
  const mouths = mouthsOf(life);
  // The only ones that bays are painted beside. Ground that doesn't say which they are has no others.
  const service = geo.serviceStreetIds && new Set(geo.serviceStreetIds);
  return streets.flatMap(({ lines }, s) => {
    let bays: number[] | undefined;
    return lines.flatMap(({ line, from }): Lane[] => {
      if (geo.kinds[line] !== LifeLine.roadMinor) return [];
      if (service && !service.has(geo.lineIds?.[line] ?? -1)) return [];
      const points: Point[] = [];
      for (let v = geo.starts[line]!; v < geo.starts[line + 1]!; v++)
        points.push({ x: geo.coords[v * 2]! / perMeter, y: geo.coords[v * 2 + 1]! / perMeter });
      const box = boundsOf(points);
      if (!about(box.map((at) => at * perMeter) as Box, REACH)) return [];
      bays ??= bayPlaces(paths[s]!, 1 / perMeter);
      const others = mouths.get(line) ?? [];
      const places = placesOn(
        points,
        bays
          .map((at) => (at - from) / perMeter)
          .filter((at) => others.every((o) => Math.abs(o.along - at) > o.half + OPPOSITE)),
      );
      return [{ line, half: widthOf(life, line) / 2, points, box, places }];
    });
  });
}

/** Where a line is at each of some distances along it, those past its ends aside. */
export function placesOn(points: readonly Point[], distances: readonly number[]): Place[] {
  const out: Place[] = [];
  let next = 0,
    from = 0;
  while (distances[next]! < 0) next++;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length;
    for (; distances[next]! < from + length; next++) {
      const on = distances[next]! - from;
      out.push({ along: from + on, x: a.x + dx * on, y: a.y + dy * on, dx, dy });
    }
    from += length;
  }
  return out;
}

/** Where other streets leave each street, m along, and half of how wide the widest of them is. */
function mouthsOf(life: TileLife): Map<number, { along: number; half: number }[]> {
  const out = new Map<number, { along: number; half: number }[]>();
  for (const { arms } of life.junctionIndex.junctions) {
    if (arms.length < 3) continue;
    for (const { line, along } of arms) {
      const others = arms.filter((arm) => arm.line !== line);
      if (!others.length) continue;
      const half = Math.max(...others.map((arm) => widthOf(life, arm.line))) / 2;
      const list = out.get(line) ?? [];
      if (!list.length) out.set(line, list);
      list.push({ along: along / life.perMeter, half });
    }
  }
  return out;
}
