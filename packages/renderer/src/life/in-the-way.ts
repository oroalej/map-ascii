/**
 * Somebody stands about at the edge of a street, a little too far out, and a driver waits behind
 * them. After a moment that one honks, and they step aside for good (step-aside.ts). Without it
 * either would stand there until the other has gone. And it squeezes by, as whoever only waits
 * beside the lane, at a crossing, takes up less of it than the character they are drawn as, and
 * whoever is beside it already, as a dog that would cross right there, only has to be clear of it.
 * Where that isn't enough by the next honk, whoever waits for a ride right there gives it up and
 * goes back in.
 */
import { PEDESTRIAN } from './config';
import { ADULT_BODY, corridorDistance } from './occupancy';
import { SERVICE } from './service-vehicles';
import type { PedestrianSegment } from './pedestrians';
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
    way = [...life.wayAhead(m, reach)],
    corridors: Corridor[] = m.squeezes ? squeezing(m, way, size) : [[way, halfWay(m)]];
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
  const again = m.honked;
  m.honked = true;
  const those = life.gatherers.filter((g) => asked(life, g)),
    stands = before(life, m, those, size);
  if (stands) life.shoo(stands, false);
  // Whoever waits for a ride gives it up if the driver can't squeeze by them.
  const waits = !stands && again ? before(life, m, life.scenes.atCurb(), size) : undefined;
  m.squeezes = IN_THE_WAY.past;
  if (waits) life.scenes.wake(waits);
  const g = stands ?? waits;
  if (!g) return;
  if (clock === undefined) return;
  life.requestEmoji(m, 'driver', 'honk', clock);
  life.requestEmoji(g, 'person', 'rushing', clock, undefined, 0.6);
}
