/** How fast somebody may go where they are: the street, its corners, and what they can see. */
import { DRIVE, FILLET, kinematicsOf, SHARP, SWING } from '../config';
import { cruise } from '../driving';
import { approach, settleFrom } from '../motion';
import { brakeShare, hasTemperament, paceDrift } from '../temperament';
import type { Mover } from './actors';
import { cornerPace, jointTurn } from './corners';
import { plannedExit } from './exits';
import { lastVertex, segment } from './lines';
import type { TileLife } from './tile-life';

/** The pace a mover wants now. The drift eases a vehicle down; it never makes one brake. */
export function cruiseOf(life: TileLife, m: Mover): number {
  const speed = dryCruise(life, m);
  return life.wading?.drive(m, speed) ?? speed;
}

function dryCruise(life: TileLife, m: Mover): number {
  const own = cruise(m, life.scenes.raining, life.sight.of(m));
  const speed = life.passing.pace(m, own, life.coasting);
  if (m.kind !== 'boat' && !hasTemperament(m)) return speed;
  const eased = speed * paceDrift(m, life.crossingClock),
    v = m.v ?? m.speed;
  return v <= eased ? eased : Math.max(eased, Math.min(speed, v - life.coasting));
}

/** Target speed for stopping within `room`: drivers let the brake go gently, urgent runs don't. */
export function stopTarget(life: TileLife, m: Mover, room: number, lead = 0): number {
  const brake = kinematicsOf(m.vehicle).brake * life.perMeter;
  return hasTemperament(m)
    ? settleFrom(m.v ?? m.speed, room, lead, brake * brakeShare(m), life.perMeter, life.stepSeconds)
    : approach(room, lead, brake);
}

/** A short line that ends in a turn is too short to brake on, so it slows down before it. */
export function sharpTarget(life: TileLife, m: Mover, target: number): number {
  const code = m.routing?.plan?.exit;
  if (code === undefined || m.kind !== 'vehicle') return target;
  const pm = life.perMeter,
    line = code >> 1,
    length = life.lineLength(line),
    own = life.lineLength(m.line) - life.travelled(m) * pm;
  // Into a street that runs nearly back the way it came it comes about, as at a dead end.
  const vertex = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  if (jointTurn(life, m.line * 2 + (m.dir === 1 ? 1 : 0), code, vertex)?.back)
    return Math.min(target, approach(Math.max(0, own), SWING.pace * pm, SHARP.brake * pm));
  if (length > SHARP.within * pm) return target;
  let known = life.sharpEnds.get(m);
  if (known?.code !== code) {
    const dir = code & 1 ? -1 : 1,
      end = dir === 1 ? lastVertex(life, line) : life.first(line),
      there: Mover = {
        ...m,
        line,
        dir,
        from: dir === 1 ? life.first(line) : lastVertex(life, line),
        d: 0,
        routing: { ...m.routing!, turns: m.routing!.turns + 1, plan: undefined },
      },
      exit = plannedExit(life, there, end, life.exitOptions(there, end))?.exit;
    let sharp = false;
    if (exit !== undefined) {
      const [hx, hy] = life.endHeading(line * 2 + (dir === 1 ? 1 : 0), end),
        [x, y] = life.endHeading(exit, end);
      sharp = -hx * x - hy * y < Math.cos((SHARP.angle * Math.PI) / 180);
    }
    life.sharpEnds.set(m, (known = { code, sharp }));
  }
  if (!known.sharp) return target;
  const room = Math.max(0, own + length - SHARP.before * pm);
  return Math.min(target, approach(room, SHARP.pace * pm, SHARP.brake * pm));
}

export function ownCurveTarget(life: TileLife, m: Mover, speed: number): number {
  if (!life.curvable[m.line]) return speed;
  if (
    lastVertex(life, m.line) - life.first(m.line) === 1 &&
    m.came === undefined &&
    m.routing?.plan === undefined &&
    m.next === undefined
  )
    return speed;
  const k = kinematicsOf(m.vehicle),
    pm = life.perMeter,
    lateral =
      k.lateral *
      (life.scenes.raining && m.kind === 'vehicle' && m.vehicle ? DRIVE.rain.lateral : 1);
  let target = speed;
  const behind = life.corner(m, m.from);
  if (behind && m.d <= behind.after) target = Math.min(target, cornerPace(life, behind, lateral));
  let distance = -m.d;
  let v = m.from;
  const end = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line);
  for (let count = 0; count < 3 && v !== end; count++) {
    distance += segment(life, v, v + m.dir);
    v += m.dir;
    if (distance > FILLET.lookaheadM * pm) break;
    const curve = life.corner(m, v);
    if (curve)
      target = Math.min(
        target,
        approach(distance - curve.before, cornerPace(life, curve, lateral), k.brake * pm),
      );
  }
  return target;
}
