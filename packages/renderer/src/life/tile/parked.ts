/** Parked vehicles. */
import { EXTENT, MERCATOR_METERS } from '../../raster/tile-space';
import { DEFAULT_ROAD_WIDTH_M, MAX_TILE_AGENTS, PARKED, ROAD_MARGIN_M } from '../config';
import { sample as hashSample } from '../exhaust';
import { inTile, LifeLine } from '../geometry';
import { placeSeed } from '../lights';
import { inCentre } from '../mover-share';
import {
  bodiesOverlap,
  type Body,
  bodyCorners,
  bodyInside,
  boundsOf,
  PolygonIndex,
  segmentBody,
} from '../occupancy';
import { transformPolygon } from '../terrain';
import { type CraftType, pickVehicle, trafficRoadFor, VEHICLES } from '../vehicles';
import { LONGEST_ROAD_VEHICLE_M, type Parked } from './actors';
import { lastVertex } from './lines';
import type { TileLife } from './tile-life';

/** Hash tag of a parked car's share (exhaust.ts `sample`); position-only, so no stream moves. */
const PARKING_SHARE_TAG = 0x70a2c;
/** And of a yard's truck's color. */
const TRUCK_PAINT_TAG = 0x70a2d;

/**
 * Parked vehicles (config.ts `PARKED`): on parking lots' stalls, and along both curbs of
 * some wide roads, facing the traffic on their side.
 */
export function* spawnParked(life: TileLife, rng: () => number): Generator<void, void, void> {
  const { geo, perMeter } = life;
  const shares = life.traffic.parked;
  const excluded = new PolygonIndex();
  for (const a of geo.areas ?? [])
    if (a.kind === 'blocked' || a.kind === 'vehicle-blocked' || a.kind === 'parking-exclusion')
      yield* excluded.addSteps(transformPolygon(a.rings, 0, 0, 1 / perMeter));
  const sample: Body[] = [];
  const curbSources = new Map<Parked, number>();
  const bodyOf = (x: number, y: number, hx: number, hy: number, vehicle: CraftType) => ({
    x,
    y,
    hx,
    hy,
    length: VEHICLES[vehicle].length * perMeter,
    width: VEHICLES[vehicle].width * perMeter,
  });
  const park = (
    x: number,
    y: number,
    hx: number,
    hy: number,
    vehicle: CraftType,
    line?: number,
  ) => {
    if (
      life.parked.length + (life.suppressedGround?.parked.hidden.length ?? 0) >= MAX_TILE_AGENTS ||
      !inTile({ x, y })
    )
      return;
    const body = bodyOf(x, y, hx, hy, vehicle);
    sample[0] = {
      ...body,
      x: x / perMeter,
      y: y / perMeter,
      length: body.length / perMeter,
      width: body.width / perMeter,
    };
    if (excluded.hits(sample)) return;
    const gap = 0.2 * perMeter;
    if (life.parked.some((p) => bodiesOverlap(body, bodyOf(p.x, p.y, p.hx, p.hy, p.vehicle), gap)))
      return;
    const paints = VEHICLES[vehicle].paints;
    const paint = paints[Math.floor(rng() * paints.length)]!;
    // Consume the original paint draw before this added rejection, preserving
    // all later placements on the independent parking stream.
    if (
      life.junctionIndex.junctions.some((j) => {
        const dx = j.x - x,
          dy = j.y - y;
        const along = Math.max(0, Math.abs(dx * hx + dy * hy) - body.length / 2);
        const across = Math.max(0, Math.abs(-dx * hy + dy * hx) - body.width / 2);
        return Math.hypot(along, across) < j.radius + PARKED.junctionGap * perMeter;
      })
    )
      return;
    const record = { x, y, hx, hy, vehicle, paint };
    life.parked.push(record);
    if (line !== undefined) curbSources.set(record, line);
  };
  const lots = geo.areas?.filter((a) => a.kind === 'parking');
  for (let i = 0; i < geo.spots.length; i += 4) {
    yield;
    const vehicle = pickVehicle(shares, rng());
    if (rng() < PARKED.lotTaken) {
      const [x, y, hx, hy] = [
        geo.spots[i]!,
        geo.spots[i + 1]!,
        geo.spots[i + 2]!,
        geo.spots[i + 3]!,
      ];
      const body = bodyOf(x, y, hx, hy, vehicle);
      if (lots?.length && !lots.some((a) => bodyInside(body, a.rings))) continue;
      park(x, y, hx, hy, vehicle);
    }
  }
  const curbParking = new Map<number, boolean>();
  for (let line = 0; line < geo.kinds.length; line++) {
    const road = trafficRoadFor[geo.kinds[line]! as LifeLine];
    const width = geo.widths[line] ?? 0;
    const onWater = road === 'river' || road === 'canal';
    if (!road || onWater || width < PARKED.minWidth) continue;
    const id = geo.lineIds?.[line] ?? 0;
    let chosen = id ? curbParking.get(id) : undefined;
    if (chosen === undefined) {
      chosen = rng() < PARKED.chance;
      if (id) curbParking.set(id, chosen);
    }
    if (!chosen) continue;
    life.parkingLines.add(line);
    life.laneLayouts.length = 0;
    life.laneEnds.clear();
    const length = life.along[lastVertex(life, line)]!;
    for (const side of [1, -1]) {
      for (let at = 0; ;) {
        yield;
        const vehicle = pickVehicle(shares, rng());
        const spec = VEHICLES[vehicle];
        const center = at + (spec.length / 2) * perMeter;
        at += (spec.length + PARKED.gap) * perMeter;
        if (at > length) break;
        if (rng() >= PARKED.taken) continue;
        if (spec.width > PARKED.strip - ROAD_MARGIN_M) continue;
        const p = life.pointAt(line, center);
        if (
          life.junctions.some(
            (j) =>
              Math.hypot(p.x - j.x, p.y - j.y) <
              j.radius + (PARKED.junctionGap + spec.length / 2) * perMeter,
          )
        )
          continue;
        const offset = (width / 2 - spec.width / 2 - ROAD_MARGIN_M) * perMeter * side;
        // At a bend, both ends of a long vehicle must fit the actual carriageway.
        const fits = [-spec.length / 2, spec.length / 2].every((d) => {
          const q = life.pointAt(line, center + d * perMeter);
          const x = p.x - p.hy * offset + p.hx * d * perMeter;
          const y = p.y + p.hx * offset + p.hy * d * perMeter;
          return (
            Math.hypot(x - q.x, y - q.y) + (spec.width / 2) * perMeter <=
            (width / 2) * perMeter + 0.01
          );
        });
        if (!fits) continue;
        // Right of the line's own direction for `side` 1, facing along it; left, facing back.
        park(p.x - p.hy * offset, p.y + p.hx * offset, p.hx * side, p.hy * side, vehicle, line);
      }
    }
  }
  // Finish every legacy placement and conditional RNG draw before changing live parking.
  const eligible = (line: number) =>
    PARKED.classes.some((kind) => kind === geo.kinds[line]) &&
    !geo.openLineIds?.includes(geo.lineIds?.[line] ?? 0);
  const ways = yield* parkingWays(life);
  let kept = 0;
  for (const record of life.parked) {
    const line = curbSources.get(record);
    if (line === undefined ? !ways?.hits([parkedBody(life, record)]) : eligible(line))
      life.parked[kept++] = record;
  }
  life.parked.length = kept;
  for (const line of life.parkingLines) if (!eligible(line)) life.parkingLines.delete(line);
  life.laneLayouts.length = 0;
  life.laneEnds.clear();
  yield* classifyParked(life, curbSources);
  parkTrucks(life);
}

/** Those of a yard, which stand there day and night: they draw nothing from the stream of the others. */
function parkTrucks({ geo: { trucks }, parked, tile }: TileLife) {
  if (!trucks) return;
  const { paints } = VEHICLES.truck;
  for (let i = 0; i < trucks.length; i += 4) {
    const [x, y, hx, hy] = [trucks[i]!, trucks[i + 1]!, trucks[i + 2]!, trucks[i + 3]!];
    if (parked.length >= MAX_TILE_AGENTS || !inTile({ x, y })) continue;
    const seed = placeSeed(tile.x * EXTENT + x, tile.y * EXTENT + y);
    const paint = paints[Math.floor(hashSample(seed, 0, TRUCK_PAINT_TAG) * paints.length)]!;
    parked.push({ x, y, hx, hy, vehicle: 'truck', paint });
  }
}

/** A parked vehicle's body, m. */
function parkedBody(life: TileLife, { x, y, hx, hy, vehicle }: Parked): Body {
  const { length, width } = VEHICLES[vehicle];
  return { x: x / life.perMeter, y: y / life.perMeter, hx, hy, length, width };
}

/** The middle of each street near a lot's stalls, which whoever parks there leaves free, m. */
function* parkingWays(life: TileLife): Generator<void, PolygonIndex | undefined, void> {
  const { geo, perMeter } = life;
  if (!geo.spots.length) return;
  const near = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < geo.spots.length; i += 4)
    for (const axis of [0, 1]) {
      near[axis] = Math.min(near[axis]!, geo.spots[i + axis]! / perMeter);
      near[axis + 2] = Math.max(near[axis + 2]!, geo.spots[i + axis]! / perMeter);
    }
  const ways = new PolygonIndex(),
    at = (v: number) => ({
      x: geo.coords[v * 2]! / perMeter,
      y: geo.coords[v * 2 + 1]! / perMeter,
    });
  for (let line = 0; line < geo.kinds.length; line++) {
    if (geo.kinds[line]! > LifeLine.roadMinor) continue;
    const width = geo.widths[line] || DEFAULT_ROAD_WIDTH_M,
      way = Math.max(Math.min(width, PARKED.way), width - 2 * PARKED.strip);
    for (let v = life.first(line); v < lastVertex(life, line); v++) {
      const body = { ...segmentBody(at(v), at(v + 1)), width: way };
      const corners = bodyCorners(body),
        [x0, y0, x1, y1] = boundsOf(corners);
      const reach = LONGEST_ROAD_VEHICLE_M / 2;
      if (x0 - reach > near[2]! || x1 + reach < near[0]!) continue;
      if (y0 - reach > near[3]! || y1 + reach < near[1]!) continue;
      yield* ways.addSteps([corners]);
    }
  }
  return ways;
}

/**
 * Whose hours each parked car keeps: a lot's, or by its line's place among the shops. No random
 * stream moves; a car's share comes from where it stands in the world.
 */
function* classifyParked(
  life: TileLife,
  curbSources: ReadonlyMap<Parked, number>,
): Generator<void, void, void> {
  const { geo, perMeter, tile } = life;
  const metersPerTile = MERCATOR_METERS / (EXTENT * 2 ** tile.z);
  const centres = new Map<number, boolean>();
  for (const car of life.parked) {
    yield;
    const line = curbSources.get(car);
    if (line === undefined) car.slot = 'lot';
    else {
      let centre = centres.get(line);
      if (centre === undefined) {
        const middle = life.pointAt(line, life.along[lastVertex(life, line)]! / 2);
        centre = inCentre(middle.x, middle.y, geo.commerce, perMeter);
        centres.set(line, centre);
      }
      car.slot = centre ? 'centre' : 'home';
    }
    car.share = hashSample(
      placeSeed(
        (tile.x * EXTENT + car.x) * metersPerTile,
        (tile.y * EXTENT + car.y) * metersPerTile,
      ),
      0,
      PARKING_SHARE_TAG,
    );
  }
}
