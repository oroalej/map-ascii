/** Which corners a vehicle gets round, and which streets it gets out of again. */
import { RECOVERY, WAY_ROUND } from '../config';
import { VEHICLES, type CraftType } from '../vehicles';
import { onCall } from '../wade';
import type { Mover } from './actors';
import { lastVertex, segment } from './lines';
import { turnRound } from './recovery';
import type { TileLife } from './tile-life';

/** Whether a vehicle that isn't sent there would never get out of the street that it drives along. */
export function trapped(life: TileLife, m: Mover): boolean {
  if (m.kind !== 'vehicle' || !m.vehicle || m.emergency || m.service || onCall(m)) return false;
  const code = m.line * 2 + (m.dir === 1 ? 0 : 1);
  return life.deadEnds.traps(m.vehicle, code) || life.deadEnds.walledIn(m.vehicle, code);
}

/** A vehicle by itself at the end of the street that `code` leads into, with nothing to steer round. */
function arriving(life: TileLife, vehicle: CraftType, code: number, lane = 0.5): Mover {
  const line = code >> 1,
    dir = code & 1 ? -1 : 1,
    from = (dir === 1 ? lastVertex(life, line) : life.first(line)) - dir;
  const m: Mover = {
    ...{ kind: 'vehicle', vehicle, line, from, dir, d: segment(life, from, from + dir) },
    ...{ x: 0, y: 0, hx: 0, hy: 0, speed: 0, paint: 0, lane, pause: 0, rank: 0 },
  };
  life.advance(m, 0, false);
  return m;
}

/**
 * The exit that a vehicle chooses among some, unless it doesn't get round the corner to that one, or
 * out of the street behind it again. Then it chooses among those where it does.
 */
export function leading(
  life: TileLife,
  m: Mover,
  exits: readonly number[],
  choose: (from: readonly number[]) => number,
): number {
  const exit = choose(exits),
    code = m.line * 2 + (m.dir === 1 ? 0 : 1),
    leadsOn = (to: number) =>
      getsRound(life, m.vehicle!, code, to) && !life.deadEnds.walledIn(m.vehicle!, to);
  // Only its own choice is tried at first, as that takes a while.
  if (exits.length < 2 || leadsOn(exit)) return exit;
  const wide = exits.filter(leadsOn);
  return wide.length ? choose(wide) : exit;
}

/**
 * Whether a vehicle gets from one street into another, and some way down that, without touching a
 * wall, whichever lane it is in.
 */
export function getsRound(life: TileLife, vehicle: CraftType, code: number, exit: number): boolean {
  if (!life.laneTerrain) return true;
  const key = `${vehicle}/${code}/${exit}`;
  let round = life.rounds.get(key);
  if (round !== undefined) return round;
  life.roundsLeft--;
  const { before, past, step } = WAY_ROUND,
    { perMeter: pm } = life,
    { count } = life.directionalLanes(code >> 1);
  round = true;
  for (let lane = 0; lane < count && round; lane++) {
    const m = arriving(life, vehicle, code, (lane + 0.5) / count),
      back = Math.min(before, m.d / pm);
    const { line, dir, vertex } = life.directedExit(exit, m.from + m.dir),
      end = dir === 1 ? lastVertex(life, line) : life.first(line),
      // As far as the next corner at most: which way it goes there is not known.
      on = Math.min(past, Math.abs(life.along[end]! - life.along[vertex]!) / pm - step);
    m.d -= back * pm;
    m.next = exit;
    life.advance(m, 0, false);
    round = !life.hitches(m, Math.max(0, back + on), step, false);
  }
  life.rounds.set(key, round);
  return round;
}

/** Whether a vehicle has the room to turn round at the end of a street, or a little before it. */
export function turnsRound(life: TileLife, vehicle: CraftType, code: number): boolean {
  const terrain = life.laneTerrain;
  if (!terrain) return true;
  const { length, width } = VEHICLES[vehicle],
    { perMeter: pm } = life;
  return [0, ...RECOVERY.retreats].some((back) => {
    const m = arriving(life, vehicle, code);
    if (back * pm > m.d) return false;
    m.d -= back * pm;
    life.advance(m, 0, false);
    const a = life.pose(m);
    turnRound(life, m);
    const b = life.pose(m),
      heading = Math.atan2(a.hy, a.hx);
    for (let i = 0; i <= 16; i++) {
      const t = i / 16,
        at = heading + Math.PI * t;
      const [x, y] = [(a.x + (b.x - a.x) * t) / pm, (a.y + (b.y - a.y) * t) / pm];
      if (terrain.hits({ x, y, hx: Math.cos(at), hy: Math.sin(at), length, width })) return false;
    }
    return true;
  });
}
