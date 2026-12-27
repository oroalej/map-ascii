/**
 * Where along the streets round a click an accident can come about (life/crashes.ts): as near to it as
 * can be, but rather where two cars can come out of garages for it (life/crash-gates.ts), and where the
 * one that was hit has room beside the street, a little further on, to wait for the tow truck.
 */
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { GATES, gateNear, newCar, type Gate } from './crash-gates';
import { CrashStreet, type Spot, type StreetPlace } from './crash-street';
import { inTile, LifeLine } from './geometry';
import type { ServiceStop } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import { VEHICLES } from './vehicles';

export const PLACES = {
  /** A street is meant that is so near a click, m, and the places along it that are tried are so far apart. */
  reach: 45,
  apart: 5,
  /** It may be so much farther along that street, or another one, where everything fits in there, m. */
  farther: 110,
  /** So much of its street there is behind and ahead of it at least, m, if the street is that long. */
  room: [16, 10],
  /** One without room for the car that was hit, or without garages, counts as so much farther away, m. */
  roomless: 110,
  gateless: 110,
  /**
   * That room is beside the street, so many m on, up to so far: so far past the edge of the street, m,
   * or nearly. The tow truck stands so much farther on in that street, m from middle to middle.
   */
  aside: { from: 11, to: 40, off: [0.95, 0.6, 0.25] },
  truck: 14,
  /** Not so near a corner, m: nobody can be told to stop there (service-roads.ts). */
  corner: 14,
  /** So many places are looked at in a step. */
  looks: 6,
} as const;

/** One way along a street, from where on it something happens. */
export type Way = { place: StreetPlace; stop: ServiceStop };
/** Where it is to happen, and the garages the two can come out of. */
export type CrashPlace = Way & {
  gates?: { lead: Gate; rear: Gate } | undefined;
  /** The other way along the street there, where that will do as well. */
  other?: Way | undefined;
};

type LngLat = readonly [number, number];
export type PlacesWorld = {
  readonly tiles: ReadonlyMap<string, TileLife>;
  owns(life: TileLife, p: { x: number; y: number }): boolean;
  /** Whether a tile is closed to the traffic just now. */
  closes(life: TileLife): boolean;
  /** Whether a place, m in the tile, is under a roof. */
  roofed(life: TileLife, at: { x: number; y: number }): boolean;
  /** Whether a vehicle could come into the traffic on a line, so many m along it, but for others there. */
  joins(life: TileLife, m: Mover, line: number, dir: 1 | -1, at: number): boolean;
  /** Whether nothing stands so near a place, m in the tile, that nobody drives over. */
  clear: (life: TileLife, at: { x: number; y: number }, near: number) => boolean;
};

/** From the middle of a street to its edge on the right of those who drive along it, m. */
export function edgeOf({ life, line }: StreetPlace): number {
  const { span } = life.directionalLanes(line);
  return life.geo.oneway?.[line] ? span / 2 : span;
}
/** Where a car can stand beside a street, some way on, without being in anybody's way. */
export function besideStreet(street: CrashStreet, clear: PlacesWorld['clear']): Spot | undefined {
  const { from, to, off } = PLACES.aside,
    { life, line, at } = street.place,
    { length, width } = VEHICLES.car,
    edge = edgeOf(street.place),
    left = life.lineLength(line) / life.perMeter - at - PLACES.truck - PLACES.corner;
  for (const by of off)
    for (let along = from; along <= Math.min(to, left); along++) {
      const right = edge + by,
        ends = [0, -length / 2, length / 2];
      if (ends.every((on) => clear(life, street.inTile({ along: along + on, right }), width / 2)))
        return { along, right };
    }
  return;
}

/** Two garages beside a street that lie right for a place along it. */
export function gatesFor(
  street: CrashStreet,
  { roofed, joins }: Pick<PlacesWorld, 'roofed' | 'joins'>,
): CrashPlace['gates'] {
  const { lead, rear, between } = GATES,
    { life, at } = street.place;
  if (at + rear.to < 3) return;
  const { line, dir } = street.place,
    car = newCar(street.place, 0),
    enters = (along: number) => joins(life, car, line, dir, at + along),
    half = edgeOf(street.place),
    under = (spot: { along: number; right: number }) => roofed(life, street.inTile(spot));
  const first = gateNear(street, half, { ...lead, from: Math.max(lead.from, 3 - at) }, under, enters); // prettier-ignore
  if (!first) return;
  const second = gateNear(
    street,
    half,
    { ...rear, from: Math.max(rear.from, 3 - at), to: Math.min(rear.to, first.along - between) },
    ...([under, enters] as const),
  );
  return second && { lead: first, rear: second };
}

/** The best place for one round a click, a few places in every step; none where no street is near. */
export function* seekPlace(
  world: PlacesWorld,
  [lng, lat]: LngLat,
): Generator<void, CrashPlace | undefined> {
  const { reach, apart, farther, room, roomless, gateless } = PLACES,
    [behind, ahead] = room;
  const found: { life: TileLife; line: number; along: number; length: number; far: number }[] = [];
  let nearest = Infinity;
  for (const life of world.tiles.values()) {
    const { geo, perMeter: pm } = life,
      p = lngLatToTile(life.tile, lng, lat),
      most = (reach + farther) * pm;
    if (p.x < -most || p.y < -most || p.x > 4096 + most || p.y > 4096 + most) continue;
    if (life.wading || world.closes(life)) continue;
    for (let line = 0; line < geo.kinds.length; line++) {
      if (geo.kinds[line]! > LifeLine.roadMinor || geo.navigationOnly?.[line]) continue;
      if (!nearLine(life, line, p, most)) continue;
      const length = life.lineLength(line) / pm;
      for (let i = 0, count = Math.max(1, Math.round(length / apart)); i < count; i++) {
        const along = ((i + 0.5) * length) / count,
          q = life.pointAt(line, along * pm),
          far = Math.hypot(q.x - p.x, q.y - p.y) / pm;
        if (far > reach + farther || !inTile(q) || !world.owns(life, q)) continue;
        nearest = Math.min(nearest, far);
        found.push({ life, line, along, length, far });
      }
    }
  }
  if (nearest > reach) return;
  let best: CrashPlace | undefined,
    least = Infinity,
    looked = 0;
  for (const { life, line, along, length, far } of found.sort((a, b) => a.far - b.far)) {
    if (far > nearest + farther || far >= least) break;
    if (++looked % PLACES.looks === 0) yield;
    // The map may have moved on meanwhile.
    if (![...world.tiles.values()].includes(life)) continue;
    const oneway = life.geo.oneway?.[line];
    for (const dir of [1, -1] as const) {
      if (oneway && oneway !== dir) continue;
      const at = dir === 1 ? along : length - along;
      // Not in a corner, unless the street is too short for anything else.
      if (length >= behind + ahead + apart && (at < behind || at > length - ahead)) continue;
      let counts = far;
      const place = { life, line, dir, at },
        street = new CrashStreet(place);
      if (!besideStreet(street, world.clear)) counts += roomless;
      if (counts >= least) continue;
      const gates = gatesFor(street, world);
      if (!gates) counts += gateless;
      if (counts >= least) continue;
      least = counts;
      best = { ...wayAt(place), gates };
    }
  }
  if (!best || ![...world.tiles.values()].includes(best.place.life)) return;
  if (best.gates) return best;
  // Two who come along by themselves may come from either side.
  const { life, line, dir, at } = best.place,
    length = life.lineLength(line) / life.perMeter,
    back = { life, line, dir: dir === 1 ? (-1 as const) : (1 as const), at: length - at };
  const both = !life.geo.oneway?.[line] && besideStreet(new CrashStreet(back), world.clear);
  return both ? { ...best, other: wayAt(back) } : best;
}
/** Going along a street there, as a place to drive by. */
export function wayAt(place: StreetPlace): Way {
  const { life, line, dir, at } = place,
    p = life.pointAt(
      line,
      dir === 1 ? at * life.perMeter : life.lineLength(line) - at * life.perMeter,
    );
  return {
    place,
    stop: {
      ...{ at: tileToLngLat(life.tile, p), heading: [p.hx * dir, p.hy * dir] as const },
      ...{ through: true as const, seconds: 0 },
    },
  };
}
/** Whether any of a line may be so near a place. */
function nearLine({ geo }: TileLife, line: number, p: { x: number; y: number }, most: number) {
  const { coords: c, starts } = geo;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let v = starts[line]!; v < starts[line + 1]!; v++) {
    x0 = Math.min(x0, c[v * 2]!);
    x1 = Math.max(x1, c[v * 2]!);
    y0 = Math.min(y0, c[v * 2 + 1]!);
    y1 = Math.max(y1, c[v * 2 + 1]!);
  }
  return p.x > x0 - most && p.x < x1 + most && p.y > y0 - most && p.y < y1 + most;
}
