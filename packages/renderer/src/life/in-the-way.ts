/**
 * Somebody stands about at the edge of a street, a little too far out, and a driver waits behind
 * them. After a moment that one honks, and they step aside for good (step-aside.ts). Without it
 * either would stand there until the other has gone. And it squeezes by, as whoever only waits
 * beside the lane, at a crossing, takes up less of it than the character they are drawn as, and
 * whoever is beside it already, as a dog that would cross right there, only has to be clear of it.
 * Where that isn't enough by the next honk, whoever waits for a ride right there gives it up and
 * goes back in. A car that is outside the traffic for a road accident does the same (`LookOut`).
 */
import { PEDESTRIAN } from './config';
import { ADULT_BODY, corridorDistance, type Body } from './occupancy';
import { SERVICE } from './service-vehicles';
import type { PedestrianSegment, PedestrianView } from './pedestrians';
import type { Gatherer, Mover } from './tile/actors';
import type { TileLife } from './tile/tile-life';
import { VEHICLES } from './vehicles';

export const IN_THE_WAY = {
  /** So long a driver waits before the first honk, and before the next one, s. */
  after: 4,
  again: 6,
  /** How far before its bumper whoever is in its way can stand, m. */
  ahead: 6,
  /** Once it moves again, it still goes by as close as that for so long, s. */
  past: 5,
  /** So fast it is on its way again, m/s: slower, and it is still behind the same one. */
  drives: 1.5,
} as const;

const asked = (life: TileLife, g: Gatherer) =>
  !g.buys && !g.sent && !life.momentHost.moments.busy(g);

/**
 * Which of them a driver brakes for: the nearest on the way that it takes from here, by the same
 * bodies, `size` m wide at least, and the same width of that way as it does (tile/pedestrian-way.ts).
 */
function before<T extends Gatherer | Mover>(
  life: TileLife,
  m: Mover,
  those: Iterable<T>,
  size: number,
): T | undefined {
  const reach = VEHICLES[m.vehicle!].length / 2 + IN_THE_WAY.ahead,
    way = [...life.wayAhead(m, reach)];
  return nearestIn(life, those, m.squeezes ? squeezing(m, way, size) : [[way, halfWay(m)]], size, reach); // prettier-ignore
}
/** Of those the nearest in one of the corridors, no farther along them than `reach`, m. */
function nearestIn<T extends Gatherer | Mover>(
  life: TileLife,
  those: Iterable<T>,
  corridors: readonly Corridor[],
  size: number,
  reach: number,
): T | undefined {
  let nearest: T | undefined,
    least = Infinity;
  for (const g of those)
    for (const body of life.groundBodies(g, size))
      for (const [parts, half] of corridors)
        for (const { x, y, hx, hy, length, ahead } of parts) {
          if (ahead > reach) break;
          const far = ahead + corridorDistance(body, x, y, hx, hy, half, Math.min(length, reach - ahead)); // prettier-ignore
          if (far < least) [nearest, least] = [g, far];
        }
  return nearest;
}

/** How far to each side of its middle a driver brakes for whoever is there, m. */
export const halfWay = (m: Mover) =>
  VEHICLES[m.vehicle!].width / 2 + (m.siren === 'on' ? -SERVICE.brushes : PEDESTRIAN.corridorPad);
/** A part of its way, and how far to each side of that it brakes for whoever is there, m. */
type Corridor = readonly [PedestrianSegment[], number];
/**
 * Where a driver who squeezes by still brakes for someone, a character `size` m wide at least. Whoever
 * is beside it already, as a dog that would cross right there, only has to be clear of it.
 */
export function squeezing(m: Mover, way: Iterable<PedestrianSegment>, size: number): Corridor[] {
  const { length, width } = VEHICLES[m.vehicle!],
    beside: PedestrianSegment[] = [],
    before: PedestrianSegment[] = [];
  for (const part of way) {
    const { x, y, hx, hy, ahead } = part,
      by = Math.min(part.length, Math.max(0, length / 2 - ahead));
    if (by > 0) beside.push({ ...part, length: by });
    if (by < part.length)
      before.push({ ...part, x: x + hx * by, y: y + hy * by, length: part.length - by, ahead: ahead + by }); // prettier-ignore
  }
  return [
    [beside, width / 2],
    [before, Math.max(0, halfWay(m) - squeezed(size))],
  ];
}
/** How much of a drawn character, `size` m wide, a driver who squeezes by leaves out on each side, m. */
const squeezed = (size: number) => Math.max(0, (size - ADULT_BODY.width) / 2);

/**
 * A driver honks: whoever just stands about there steps aside, and whoever waits for a ride there gives
 * it up at the second honk that is meant for them, if the driver can't squeeze by. Who does either.
 */
function honks(
  life: TileLife,
  driver: { honked?: object | undefined },
  before: <T extends Gatherer | Mover>(those: Iterable<T>) => T | undefined,
  /** The driver's car, where nothing else keeps people out of it. */
  around?: Body,
): Gatherer | Mover | undefined {
  const stands = before(life.gatherers.filter((g) => asked(life, g)));
  if (stands) {
    driver.honked = undefined;
    life.shoo(stands, false, around);
    return stands;
  }
  const waits = before(life.scenes.atCurb()),
    again = waits && waits === driver.honked;
  driver.honked = waits;
  if (!again) return;
  life.scenes.wake(waits);
  return waits;
}

/** `held`: whether somebody on foot, `size` m wide at least, keeps a driver standing in this step. */
export function askAside(
  life: TileLife,
  m: Mover,
  held: boolean,
  dt: number,
  size: number,
  clock?: number,
) {
  if (!held) {
    // Someone who goes to and fro there keeps it no less than who stands still.
    if (m.behindSomeone !== undefined && (m.v ?? 0) > IN_THE_WAY.drives * life.perMeter)
      m.behindSomeone = m.honked = undefined;
    if (m.squeezes !== undefined) m.squeezes = m.squeezes > dt ? m.squeezes - dt : undefined;
    return;
  }
  m.behindSomeone = (m.behindSomeone ?? 0) + dt;
  if (m.behindSomeone < IN_THE_WAY.after) return;
  m.behindSomeone = IN_THE_WAY.after - IN_THE_WAY.again;
  const g = honks(life, m, (those) => before(life, m, those, size));
  m.squeezes = IN_THE_WAY.past;
  if (!g) return;
  if (clock === undefined) return;
  life.requestEmoji(m, 'driver', 'honk', clock);
  life.requestEmoji(g, 'person', 'rushing', clock, undefined, 0.6);
}

/** Where one's bumper is once it has gone on for `by` m, and which way it goes there, in a tile, m. */
export type Bumper = (by: number) => { x: number; y: number };
const LOOKS = {
  /** So far before somebody it stops, m, and how hard it brakes for them, m/s². */
  gap: 0.8,
  brakes: 3,
  /** Its way is looked along in steps of so much, m. */
  step: 0.6,
} as const;

/**
 * How a driver who is outside the traffic for a while looks out for people: no lane says where it goes,
 * so it looks along the way of its own bumper.
 */
export class LookOut {
  /** For how long somebody has kept it standing, s, and whom it has honked at. */
  private held = 0;
  private squeezes = 0;
  honked?: object | undefined;
  /** Somebody is right before it. */
  get waits() {
    return this.held > 0;
  }
  /** How fast it may be with so much room, m/s. */
  static pace(room: number) {
    return Math.sqrt(2 * LOOKS.brakes * room);
  }

  /** How far it can go on, m, where it is so `long` and `wide`, goes so fast, m/s, and has `left` to go, m. */
  room(
    dt: number,
    life: TileLife,
    people: PedestrianView,
    bumper: Bumper,
    { long, wide, speed, left }: { long: number; wide: number; speed: number; left: number },
  ): number {
    if (people.empty) return this.goes(dt);
    const { gap, brakes, step } = LOOKS,
      reach = Math.min(left, speed ** 2 / (2 * brakes) + 2 + gap),
      size = people.minimum,
      half = wide / 2 + PEDESTRIAN.corridorPad - (this.squeezes ? squeezed(size) : 0),
      way: PedestrianSegment[] = [];
    let at = bumper(0),
      ahead = 0;
    for (let by = step; ahead < reach; by += step) {
      const to = bumper(by),
        length = Math.hypot(to.x - at.x, to.y - at.y);
      if (length < 1e-6) break;
      const [hx, hy] = [(to.x - at.x) / length, (to.y - at.y) / length];
      way.push({ ...at, hx, hy, length, ahead, line: 0 });
      ahead += length;
      at = to;
    }
    const nearest = people.walkersAlong(way, Math.max(wide / 2, half), Math.min(reach, ahead));
    if (nearest === Infinity) return this.goes(dt);
    const room = Math.max(0, nearest - gap);
    if (room > 0.1) {
      this.goes(dt);
      return room;
    }
    if ((this.held += dt) < IN_THE_WAY.after) return room;
    this.held = IN_THE_WAY.after - IN_THE_WAY.again;
    const corridor: Corridor = [way, Math.max(wide / 2, half)];
    const { x, y, hx, hy } = way[0]!,
      middle = { x: x - (hx * long) / 2, y: y - (hy * long) / 2 };
    honks(life, this, (those) => nearestIn(life, those, [corridor], size, reach), {
      ...middle,
      ...{ hx, hy, length: long, width: wide },
    });
    this.squeezes = IN_THE_WAY.past;
    return room;
  }
  private goes(dt: number) {
    this.held = 0;
    this.squeezes = Math.max(0, this.squeezes - dt);
    return Infinity;
  }
}
