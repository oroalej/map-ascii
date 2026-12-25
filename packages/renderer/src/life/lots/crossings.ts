/**
 * Whose turn it is where streets meet about a parking lot. The way in often leads over two crossings
 * right after each other, one for each side of a street, and more cars go there than would without the
 * lot. Two of them that each have one of those crossings to themselves and wait for the other one
 * would stand there for long.
 */
import type { JunctionTable, Movement } from '../junctions';
import type { Mover } from '../simulate';

/** Who has booked which crossing, and who waits for it since when. */
export type Crossings = Pick<
  JunctionTable,
  'holds' | 'at' | 'canEnter' | 'release' | 'revokeGrant'
>;

const TURNS = {
  /** Whoever is slower than this stands, m/s. */
  stands: 0.3,
  /** Whoever stands in a crossing goes before all others at the next, as if it had come so much earlier, s. */
  inside: 1000,
  /** One that has a crossing to itself but can't go yet gives it up after this long, s. */
  holds: 0.5,
  /** From this far before a crossing one looks who turns there, m. */
  looks: 12,
} as const;

const right = ({ inHx, inHy, outHx, outHy }: Movement) => inHx * outHy - inHy * outHx > 0.5;
/** Whether one turns into the very street another comes out of. */
const into = (a: Movement, b: Movement) => a.outHx * b.inHx + a.outHy * b.inHy < -0.9;

/**
 * Two who turn right may cross at the same time, but the streets of a lot are too narrow for one to turn
 * into the street that the other comes out of: the later one stops before the crossing. How far off
 * that is, in tile units, if it has to.
 */
export function givesWay(crossings: Crossings, m: Mover, perMeter: number): number | undefined {
  let own;
  for (const hold of crossings.holds(m)) {
    if (hold.inside) return;
    if (!own || hold.movement.ahead < own.movement.ahead) own = hold;
  }
  if (!own || m.emergency || !right(own.movement)) return;
  const { movement, since = Infinity } = own;
  if (movement.ahead > TURNS.looks * perMeter) return;
  for (const other of crossings.at(movement.key)) {
    if (other === own || !right(other.movement)) continue;
    if (!into(movement, other.movement) && !into(other.movement, movement)) continue;
    const comes = (other.m.v ?? 0) > TURNS.stands * perMeter && (other.since ?? Infinity) < since;
    if (other.inside || comes) return Math.max(0, movement.ahead);
  }
  return;
}

/** Whether one has to stop before a crossing that is less than `room` ahead, in tile units. */
export function stopsWithin(crossings: Crossings, m: Mover, room: number): boolean {
  for (const { inside, movement } of crossings.holds(m))
    if (!inside && movement.ahead < room && !crossings.canEnter(m, movement.key)) return true;
  return false;
}

/**
 * Whoever waits for the first of several crossings waits for the others as well, so that all of them
 * have the same one go first, and nobody keeps one without the next for long.
 */
export function takesTurns(crossings: Crossings, m: Mover, perMeter: number, clock: number) {
  if ((m.v ?? 0) > TURNS.stands * perMeter || m.emergency) return;
  let since: number | undefined;
  const ahead = [];
  for (const hold of crossings.holds(m)) {
    if (hold.inside) since = (hold.arrival ?? clock) - TURNS.inside;
    else if (!hold.carried) ahead.push(hold);
  }
  if (ahead.length + Number(since !== undefined) < 2) return;
  const first = ahead.reduce((a, b) => (b.movement.ahead < a.movement.ahead ? b : a));
  since ??= first.arrival;
  if (since === undefined) return;
  for (const hold of ahead) hold.arrival = Math.min(hold.arrival ?? since, since);
  if (clock - (first.since ?? clock) > TURNS.holds && !crossings.canEnter(m, first.movement.key))
    crossings.revokeGrant(m, first.movement.key);
}

/**
 * Doesn't keep a crossing that is farther than `from` ahead, in tile units, for this one: others are
 * through long before it gets there, if it does.
 */
export function shares(crossings: Crossings, m: Mover, from: number) {
  const booked = [...crossings.holds(m)].filter(({ inside, carried }) => !inside && !carried);
  if (m.emergency || booked.some(({ movement }) => movement.ahead <= from)) return;
  for (const { movement } of booked) crossings.release(m, movement.key);
}
