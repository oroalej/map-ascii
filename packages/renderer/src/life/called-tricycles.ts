/**
 * The tricycles that hear the bell of a school that a visitor lets out (SPEC.md §4 "Set off"): one after
 * another they drive up along the lane, pull over by the gate, and go on the same way. Nobody in the
 * traffic sees them, so they stand where no parked vehicle does, and set off only while the way is free.
 */
import { lngLatToTile } from '../raster/tile-space';
import type { TileAddress } from '@atlas/shared';
import { ROAD_MARGIN_M } from './config';
import { bodiesOverlap, type Body } from './occupancy';
import type { VisibleAgent } from './simulate';
import { VEHICLES } from './vehicles';

export const CALLED_TRICYCLES = {
  /** They come from so far, m, in so many s, and leave as they came. */
  from: 45,
  drives: 8,
  /** The first comes so long after the bell, and the next ones so long after each other, s; whoever finds no gap by then stays away. */
  comes: 0.5,
  every: 1.7,
  until: 35,
  /** Whoever looks there only so long after the bell finds them at the curb, s. */
  missed: 15,
  /** They wait so long, and leave so long after each other, s; and by then they do, gap or not. */
  leaves: 55,
  apart: 6,
  latest: 100,
  /** They are over in the lane so far from their place, m. */
  over: 9,
  /** Where the street is too narrow for that they drive so far right of its middle, m, or a little left of it. */
  past: [0, -0.6],
  /** The way is free where nobody is, nor so far behind, m; it is looked at every so many m. */
  behind: 8,
  looks: 1.2,
  room: 0.3,
  /** So many places along the curb are looked at. */
  places: 12,
} as const;

/** Where a tricycle is `u` m along the road from the gate and `aside` m right of its middle, in m of the tile; none past its end. */
export type OnRoad = (u: number, aside: number) => Omit<Body, 'length' | 'width'> | undefined;
export type Other = Pick<VisibleAgent, 'lng' | 'lat' | 'ahead' | 'vehicle' | 'parked'>;
type Road = { at: OnRoad; curb: number; lane: number };
type Ride = { place: number; came?: number; left?: number };
/** `age`: since the bell, s. */
export type CalledPlan = { id: number; age: number; road: Road; rides: Ride[] };

const { from, drives, over } = CALLED_TRICYCLES;
const { length, width } = VEHICLES.tricycle;

/** The bodies of the others, in m of the tile. */
export function bodiesOf(others: readonly Other[], tile: TileAddress, perMeter: number) {
  return others.flatMap(({ lng, lat, ahead, vehicle, parked }) => {
    const spec = vehicle && VEHICLES[vehicle];
    if (!spec || !ahead) return [];
    const p = lngLatToTile(tile, lng, lat),
      q = lngLatToTile(tile, ...ahead);
    const far = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const [x, y] = [p.x / perMeter, p.y / perMeter];
    const [hx, hy] = [(q.x - p.x) / far, (q.y - p.y) / far];
    return [{ x, y, hx, hy, length: spec.length, width: spec.width, parked: !!parked }];
  });
}
type Bodies = ReturnType<typeof bodiesOf>;

/** Where it is, `past` m beyond its place. */
export function onWay({ at, curb, lane }: Road, place: number, past: number) {
  const aside = (by: number) => {
    const t = Math.min(1, Math.abs(by) / over);
    return curb + (lane - curb) * t * t * (3 - 2 * t);
  };
  const here = at(place + past, aside(past));
  if (!here || !past) return here;
  // It faces where it goes.
  const next = at(place + past + 0.5, aside(past + 0.5)) ?? here,
    far = Math.hypot(next.x - here.x, next.y - here.y);
  return far > 0.1 ? { ...here, hx: (next.x - here.x) / far, hy: (next.y - here.y) / far } : here;
}

/** Whether nobody is anywhere on its way between so far before or past its place. */
function isFree(road: Road, place: number, [a, b]: readonly [number, number], others: Bodies) {
  for (let past = a; past <= b; past += CALLED_TRICYCLES.looks) {
    const here = onWay(road, place, past);
    // Where the road ends nobody is.
    if (!here) continue;
    const body = { ...here, length, width };
    if (others.some((one) => bodiesOverlap(body, one, CALLED_TRICYCLES.room))) return false;
  }
  return true;
}
const comesBy = [-from - CALLED_TRICYCLES.behind, 0] as const;
const leavesBy = [-1, from] as const;

/** The first `count` places by the gate, one every so many m on one side of it, that no parked vehicle is at or before: the farthest ahead first. */
function placesBy(road: Road, count: number, every: number, others: Bodies): number[] {
  const parked = others.filter((one) => one.parked),
    places: number[] = [];
  for (let k = 1; k <= CALLED_TRICYCLES.places && places.length < count; k++) {
    const place = k * every;
    if (
      road.at(place, road.curb) &&
      isFree(road, place, comesBy, parked) &&
      isFree(road, place, leavesBy, parked)
    )
      places.push(place);
  }
  return places.sort((a, b) => b - a);
}

/**
 * Where up to `count` of them can stand, and by which way: rather after the gate than before it, and rather
 * in their lane than in the middle of the street, where they get past whoever is parked in a narrow one.
 */
export function planRides(
  { at, width }: { at: OnRoad; width: number },
  { id, count, every, age }: { id: number; count: number; every: number; age: number },
  others: Bodies,
): CalledPlan {
  const curb = Math.max(0, (width - VEHICLES.tricycle.width) / 2 - ROAD_MARGIN_M);
  let best: { road: Road; places: number[] } | undefined;
  for (const lane of [Math.min(curb, width / 4), ...CALLED_TRICYCLES.past])
    for (const side of [every, -every]) {
      const road = { at, curb, lane },
        places = placesBy(road, count, side, others);
      if (!best || places.length > best.places.length) best = { road, places };
    }
  const { road, places } = best!;
  const rides: Ride[] = places.map((place) => ({ place }));
  if (age <= CALLED_TRICYCLES.missed) return { id, age, road, rides };
  // They have been there for a while, as the map was somewhere else.
  const there = age < CALLED_TRICYCLES.leaves ? rides : [];
  return {
    id,
    age,
    road,
    rides: there
      .filter(({ place }) => isFree(road, place, [0, 0], others))
      .map(({ place }) => ({ place, came: age - drives })),
  };
}

/** Whether any of them is there, or may still come. */
export const isOn = ({ age, rides }: CalledPlan) =>
  rides.some(({ came, left }) =>
    came === undefined ? age <= CALLED_TRICYCLES.until : left === undefined || age - left < drives,
  );

/** Has each set off once it is its turn and the way is free; and none comes while those of the bell before are `on`. */
export function stepRides(plan: CalledPlan, age: number, others: () => Bodies, on = false) {
  const { rides, road } = plan;
  plan.age = age;
  const { comes, every, until, leaves, apart, latest } = CALLED_TRICYCLES;
  let [came, left] = [comes - every, leaves - apart];
  for (const [i, ride] of rides.entries()) {
    if (ride.came === undefined) {
      // Nobody passes the one before.
      if (on || age > until || age < came + every || !isFree(road, ride.place, comesBy, others()))
        return;
      ride.came = age;
    }
    came = ride.came;
    if (ride.left === undefined) {
      if (age < Math.max(left + apart, came + drives)) continue;
      const must = age >= latest - every * (rides.length - 1 - i);
      if (!must && !isFree(road, ride.place, leavesBy, others())) {
        left = Infinity;
        continue;
      }
      ride.left = age;
    }
    left = ride.left;
  }
}

/** How far past its place it is, m; undefined while it isn't there. */
export function pastOf({ came, left }: Ride, age: number): number | undefined {
  if (came === undefined) return undefined;
  if (left !== undefined)
    return age - left < drives ? from * ((age - left) / drives) ** 2 : undefined;
  // It slows down to a stop.
  return age - came < drives ? -from * (1 - (age - came) / drives) ** 2 : 0;
}
