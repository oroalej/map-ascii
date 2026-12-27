/**
 * The lay-out of a tile's parking lots: a row of bays along each side of the service streets that run
 * through one, or right beside it, between the lines that are painted there (raster/lot-bays.ts).
 */
import { BAY } from '../../raster/lot-bays';
import { stretchesInside } from '../../raster/lot-outline';
import { EXTENT, placeOn, signedArea, tileToLngLat } from '../../raster/tile-space';
import { inTile, type LifeArea } from '../geometry';
import {
  bodiesOverlap,
  bodyInside,
  boundsOf,
  segmentBody,
  type Body,
  type Point,
  type Polygon,
} from '../occupancy';
import { hashString } from '../random';
import type { TileLife } from '../simulate';
import { transformPolygon } from '../terrain';
import { VEHICLES } from '../vehicles';
import { bodyOf } from './lot-state';
import { doorFor, groundAbout, type Ground } from './plan-ground';
import { lanesNear, overlaps, placesOn, type Box, type Lane, type Place } from './plan-lanes';
import type { Aisle, Bay, Lot, LotPlan } from './types';

const LOT = {
  /** Tiles whose units are longer than this, m, are too coarse for bays: only the finest have any. */
  unitM: 0.2,
  /** Fewer bays than this are no lot that cars come and go at. */
  least: 4,
  /** Bays start up to so much further in than their lot, where its edge is aslant, m. */
  further: [0, 0.3, 0.6, 0.9],
  /** Bays keep this far from the edge of a street that leaves theirs, for others to turn, m. */
  corner: 2.4,
  /** And their cars from those in other bays, and from those that are parked in the street, m. */
  gap: 0.35,
  /** How much of a bay's share is how near the door it is; the rest is chance. */
  near: 0.6,
} as const;

const car = VEHICLES.car;

/** A place for a bay, before it is known who gets the ground: its car's body is in m of the tile. */
type Candidate = {
  readonly bay: Omit<Bay, 'lot' | 'share'>;
  readonly body: Body;
  /** Its street is the next tile's there. */
  readonly still: boolean;
};
type Site = { area: LifeArea; polygon: Polygon; bounds: Box };

/**
 * The lots of a tile whose bays cars can drive into, from its ground and its streets. `yards`: ground
 * that is a terminal's, where nobody else parks.
 */
export function planLots(life: TileLife, yards?: (at: Point) => boolean): LotPlan {
  const { geo, perMeter } = life;
  if (1 / perMeter > LOT.unitM) return { lots: [] };
  const least = LOT.least * BAY.width * BAY.depth * perMeter ** 2;
  const all = (geo.areas ?? []).filter(
    ({ kind, rings }) =>
      kind === 'parking' && rings[0] && Math.abs(signedArea(rings[0])) / 2 >= least,
  );
  if (!all.length) return { lots: [] };
  const lanes = lanesNear(
    life,
    all.map(({ rings }) => boundsOf(rings[0]!)),
  );
  const sites = all
    .map((area): Site => {
      const polygon = transformPolygon(area.rings, 0, 0, 1 / perMeter);
      return { area, polygon, bounds: boundsOf(polygon[0]!) };
    })
    .filter(({ bounds }) => lanes.some((lane) => serves(lane, bounds)));
  if (!sites.length) return { lots: [] };
  const ground = groundAbout(
    geo,
    perMeter,
    sites.map(({ area }) => boundsOf(area.rings[0]!)),
    BAY.beside,
  );
  const taken = life.parked
    .filter((p) => p.slot !== 'lot')
    .map((p) => bodyOf(p, p.vehicle, perMeter));
  const lots: Lot[] = [];
  for (const site of sites) {
    const about = lanes.filter((lane) => serves(lane, site.bounds));
    const beyond = beyondSeam(site, about, perMeter);
    const rows = about
      .flatMap((lane) =>
        ([1, -1] as const).map((side) => rowBeside(life, lane, side, site, ground, beyond)),
      )
      .filter((row) => row.length)
      // Where two rows want the same ground the longer one has it.
      .sort(
        ([a, ...as], [b, ...bs]) =>
          bs.length - as.length || a!.bay.line - b!.bay.line || b!.bay.side - a!.bay.side,
      );
    const found: Candidate[] = [];
    for (const one of rows.flat()) {
      const { body } = one;
      if (yards?.({ x: body.x * perMeter, y: body.y * perMeter })) continue;
      if (taken.some((other) => near(body, other) && bodiesOverlap(body, other, LOT.gap))) continue;
      taken.push(body);
      found.push(one);
    }
    if (found.filter(({ still }) => !still).length >= LOT.least)
      lots.push(lotOf(life, site, found, lanes, ground, lots.length));
    else taken.length -= found.length;
  }
  return { lots };
}

/** Whether a street comes close enough to a lot for bays there. */
const serves = ({ box, half }: Lane, bounds: Box) => overlaps(box, bounds, half + BAY.beside);

const near = (a: Body, b: Body) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) < a.length + b.length + 2;

/** The car in the bay at a place beside a street, if the lot has the ground for it; and how far off. */
function bayBeside(
  { x, y, dx, dy }: Place,
  half: number,
  side: 1 | -1,
  { polygon, bounds }: Site,
): { body: Body; off: number } | undefined {
  // Right of the street's own direction, for `side` 1.
  const hx = -dy * side,
    hy = dx * side;
  const at = (off: number): Point => ({ x: x + hx * off, y: y + hy * off });
  if (!overlaps(boundsOf([at(half), at(half + BAY.beside + BAY.depth)]), bounds, car.width)) return;
  // Beside a street that is not in the lot itself, the row starts at the lot's own edge.
  const start = stretchesInside([at(half + 0.05), at(half + BAY.beside)], polygon)[0]?.[0];
  if (start === undefined) return;
  const body: Body = { x: 0, y: 0, hx, hy, length: car.length, width: car.width };
  for (const further of LOT.further) {
    const off = half + start + BAY.depth / 2 + further;
    Object.assign(body, at(off));
    if (bodyInside(body, polygon)) return { body, off };
  }
}

/** The places for bays on one side of a street, on the ground of one lot. */
function rowBeside(
  { perMeter, roadTerrain }: TileLife,
  { line, half, places }: Lane,
  side: 1 | -1,
  site: Site,
  { shut }: Ground,
  beyond: readonly Body[],
): Candidate[] {
  const out: Candidate[] = [];
  const { roads } = roadTerrain.access;
  for (const place of places) {
    const { body, off } = bayBeside(place, half, side, site) ?? {};
    if (!body || !off || !reserve(body, place).every((p) => inTile(units(p, perMeter)))) continue;
    if (roads.hits([{ ...body, width: car.width + 2 * LOT.corner }])) continue;
    // The way in from the street, for a row that starts behind its edge.
    const kerb = { x: place.x + body.hx * half, y: place.y + body.hy * half };
    if (shut.hits([body, { ...segmentBody(kerb, body), width: car.width }])) continue;
    if (beyond.some((other) => near(body, other) && bodiesOverlap(body, other, 0))) continue;
    const { hx, hy } = body;
    out.push({
      bay: { ...units(body, perMeter), hx, hy, line, along: place.along * perMeter, side, off },
      body,
      still: !inTile(units(place, perMeter)),
    });
  }
  return out;
}
const units = ({ x, y }: Point, perMeter: number): Point => ({ x: x * perMeter, y: y * perMeter });

/** The stretch of its row that a bay's car has for itself: from end to end, by its middle. */
function reserve({ x, y }: Body, { dx, dy }: Place): [Point, Point] {
  const half = (car.width + LOT.gap) / 2;
  return [
    { x: x - dx * half, y: y - dy * half },
    { x: x + dx * half, y: y + dy * half },
  ];
}

/**
 * Wherever a car may stand that is the next tile's, m, on a lot that runs on there. Both tiles know
 * the same streets on either side of the seam, but not from where the other one counts its bays.
 */
function beyondSeam(site: Site, lanes: readonly Lane[], perMeter: number): Body[] {
  const [x0, y0, x1, y1] = site.bounds;
  const size = EXTENT / perMeter;
  if (Math.min(x0, y0) >= 0 && Math.max(x1, y1) < size) return [];
  return lanes.flatMap(({ points, half }) => {
    const length = points.reduce(
      (sum, p, i) => (i ? sum + Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y) : 0),
      0,
    );
    const step = BAY.width / 4;
    const all = Array.from({ length: Math.floor(length / step) }, (_, i) => (i + 0.5) * step);
    return placesOn(points, all).flatMap((place) => {
      const deep = Math.min(place.x, place.y, size - place.x, size - place.y);
      if (deep > half + BAY.beside + BAY.depth) return [];
      return ([1, -1] as const).flatMap((side) => {
        const body = bayBeside(place, half, side, site)?.body;
        return body && !reserve(body, place).some((p) => inTile(units(p, perMeter))) ? [body] : [];
      });
    });
  });
}

function lotOf(
  { tile, perMeter }: TileLife,
  { area, polygon }: Site,
  found: readonly Candidate[],
  lanes: readonly Lane[],
  ground: Ground,
  lot: number,
): Lot {
  const place = (p: Point) =>
    tileToLngLat(tile, p)
      .map((degrees) => degrees.toFixed(6))
      .join();
  const middle = placeOn(area.rings);
  const cars = found.map(({ body }) => body);
  const door = doorFor(amid(cars), cars, !!area.mall, ground);
  const ways = cars.map((car) => (door ? Math.hypot(car.x - door.x, car.y - door.y) : 0));
  const farthest = Math.max(...ways) || 1;
  const wanted = found.map(({ bay }, i) => {
    const chance = hashString(place(bay)) / 2 ** 32;
    return door ? LOT.near * (ways[i]! / farthest) + (1 - LOT.near) * chance : chance;
  });
  // By rank, so that as many bays are taken as the hour says, however near they are.
  const share = new Float64Array(found.length);
  [...wanted.keys()]
    .sort((a, b) => wanted[a]! - wanted[b]! || a - b)
    .forEach((bay, rank) => (share[bay] = (rank + 0.5) / found.length));
  const bays = (still: boolean): Bay[] =>
    found.flatMap((one, i) => (one.still === still ? [{ ...one.bay, lot, share: share[i]! }] : []));
  const still = bays(true);
  return {
    key: place(middle),
    kind: area.mall ? 'mall' : 'lot',
    middle,
    outline: area.rings,
    bays: bays(false),
    ...(still.length && { still }),
    aisles: aislesOf(lanes, polygon, found, perMeter),
    ...(door && { door: { x: door.x * perMeter, y: door.y * perMeter } }),
  };
}

/** The car nearest to the middle of them all: that itself may be off a lot that bends. */
function amid(cars: readonly Body[]): Point {
  const x = cars.reduce((sum, car) => sum + car.x, 0) / cars.length,
    y = cars.reduce((sum, car) => sum + car.y, 0) / cars.length;
  const way = (car: Body) => Math.hypot(car.x - x, car.y - y);
  return cars.reduce((a, b) => (way(b) < way(a) ? b : a));
}

/** The stretches of street inside a lot, and those beside it that have bays there. */
function aislesOf(
  lanes: readonly Lane[],
  polygon: Polygon,
  bays: readonly Candidate[],
  perMeter: number,
): Aisle[] {
  return lanes.flatMap(({ line, points }): Aisle[] => {
    const inside = stretchesInside(points, polygon, BAY.width).filter(
      ([from, to]) => to - from >= BAY.width,
    );
    const beside = bays
      .filter(({ bay, still }) => bay.line === line && !still)
      .map(({ bay }) => bay.along / perMeter)
      .filter((along) => !inside.some(([from, to]) => along >= from && along <= to));
    const aisle = (from: number, to: number) => ({
      ...{ line, from: from * perMeter, to: to * perMeter },
    });
    return [
      ...inside.map(([from, to]) => aisle(from, to)),
      ...(beside.length
        ? [
            {
              ...aisle(
                Math.max(0, Math.min(...beside) - BAY.width / 2),
                Math.max(...beside) + BAY.width / 2,
              ),
              beside: true as const,
            },
          ]
        : []),
    ];
  });
}
