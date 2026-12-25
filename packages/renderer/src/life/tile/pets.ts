/** Dogs and cats, and people who run. */
import { DRIVE, GLANCE, hotAt, POINTER, RUN } from '../config';
import type { Pose } from '../curves';
import { glanceAngle } from '../glances';
import { restoreMover, snapshotMover } from '../mover-pose';
import { chooseHome, petHabit, type PetHome } from '../pet-habits';
import { type PetHabit, stepDog } from '../pet-motion';
import { leadPace } from '../petting';
import { runPace } from '../running';
import { swingFrom } from '../swing';
import { VEHICLES } from '../vehicles';
import { hurriedPace, walkerKind } from '../walker-kinds';
import {
  between,
  type FlockPointer,
  type GroundGuard,
  type LifeEnv,
  type Mover,
  RUSH_KINDS,
} from './actors';
import { lastVertex, segment } from './lines';
import { turnAnimal } from './recovery';
import type { TileLife } from './tile-life';

/**
 * Someone waiting alone at a stop, a stall or under cover turns to it gently as they arrive, and
 * glances aside now and then (life/glances.ts). A company stands as it is: it turns as one body.
 */
export function lookAbout(
  life: TileLife,
  dt: number,
  clock: number,
  guard?: GroundGuard,
  near?: (x: number, y: number) => boolean,
  owns?: (p: { x: number; y: number }) => boolean,
) {
  for (const [m, { state }] of life.scenes.visits) {
    if (m.kind !== 'person' || m.group?.length !== 1 || m === life.inspected) continue;
    const waits = state === 'wait' || state === 'shelter' || state === 'shade';
    if (!waits && state !== 'purchase') continue;
    const angle = waits ? glanceAngle(m.rank, clock) : 0;
    if ((!angle && !m.momentFacing) || (near && !near(m.x, m.y)) || (owns && !owns(m))) continue;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    life.momentHost.turn(
      m,
      angle ? { hx: m.hx * c - m.hy * s, hy: m.hx * s + m.hy * c } : undefined,
      GLANCE.radPerS * dt,
      guard,
    );
  }
}

/** Walkers see who is ahead of them on their line (life/overtaking.ts); a runner just runs. */
export function lookAhead(life: TileLife, dt: number, minutes?: number) {
  life.overtaking.step(
    dt,
    life.movers,
    life.geo.widths,
    (m, i) => !!life.eligible[i] || m === life.inspected,
    (m) => life.scenes.visits.has(m) && !life.scenes.hidden(m),
    (m) =>
      m.pause > 0 || m.turning || (m.run ?? 0) > 0 || life.momentHost.holds(m)
        ? 0
        : Math.max(m.v ?? 0, m.speed * (walkerKind(m, minutes) === 'hurried' ? hurriedPace(m) : 1)),
    life.inspected,
  );
}

/** Turned about in one step, a vehicle or boat is drawn swinging round to where it is. */
export function comeAbout(life: TileLife, m: Mover, was: Pose) {
  m.swing = swingFrom(was, life.pose(m), VEHICLES[m.vehicle!].length, life.perMeter);
}

/** Frozen and seasonally hidden residents retain a burst slot until it ends. */
export function reconcileRush(life: TileLife): number {
  let count = 0;
  for (let pool = 0; pool < 2; pool++) {
    const movers = pool === 0 ? life.movers : life.suppressedGround?.movers.hidden;
    if (!movers) continue;
    for (let i = 0; i < movers.length; i++) {
      const m = movers[i]!;
      if ((m.rush ?? 0) <= 0) continue;
      if (
        life.scenes.raining ||
        m.kind !== 'vehicle' ||
        !RUSH_KINDS.has(m.vehicle!) ||
        life.scenes.visits.has(m) ||
        life.scenes.services.has(m) ||
        count >= DRIVE.rush.maxPerTile
      )
        m.rush = 0;
      else count++;
    }
  }
  return count;
}

/** Cancel a live run, reporting whether it occupied a running slot. */
export function stopRun(life: TileLife, m: Mover): boolean {
  if ((m.run ?? 0) <= 0) return false;
  m.run = 0;
  return true;
}

/**
 * A random run's pace (config.ts `RUN`), or undefined while walking or in rain. Someone
 * walking alone now and then runs a few seconds while there is `room` (fewer than
 * `RUN.maxPerTile` in the tile running). A run ends early when held up or rain starts.
 */
export function runSpeed(life: TileLife, m: Mover, dt: number, room: boolean): number | undefined {
  if (life.scenes.raining) {
    if (m.run) m.run = 0;
    return;
  }
  if ((m.run ?? 0) > 0) m.run = (m.waiting ?? 0) > 0 ? 0 : Math.max(0, m.run! - dt);
  else if (
    room &&
    (m.waiting ?? 0) <= 0 &&
    m.group?.length === 1 &&
    m.group[0]!.figure === 'adult' &&
    life.runRng() < RUN.chance * dt &&
    walkerKind(m) !== 'elder'
  )
    m.run = between(life.runRng, RUN.seconds);
  return (m.run ?? 0) > 0 ? runPace(m, RUN.speed, life.perMeter) : undefined;
}

/** A pet going after the cursor: along its walking lines, to sit where it is nearest. */
export function followPointer(
  life: TileLife,
  m: Mover,
  pointer: FlockPointer,
  guard: GroundGuard,
  dt: number,
): number | undefined {
  const pose = life.pose(m),
    dx = pointer.x - pose.x,
    dy = pointer.y - pose.y;
  const distance = Math.hypot(dx, dy),
    speed = Math.max(m.speed, leadPace(m.kind) * life.perMeter),
    tolerance = Math.max(0.5 * life.perMeter, speed * dt),
    along = dx * m.hx + dy * m.hy,
    to = m.from + m.dir;
  const lineEnd = to === life.first(m.line) || to === lastVertex(life, m.line);
  const toward = (from: number, next: number) => {
    const c = life.geo.coords;
    return (
      (pointer.x - c[to * 2]!) * (c[next * 2]! - c[from * 2]!) +
        (pointer.y - c[to * 2 + 1]!) * (c[next * 2 + 1]! - c[from * 2 + 1]!) >
      0
    );
  };
  const onward = lineEnd
    ? life.exitOptions(m, to).some((code) => {
        const exit = life.directedExit(code, to),
          next = exit.vertex + exit.dir;
        return toward(exit.vertex, next);
      })
    : toward(to, to + m.dir);
  const blockedEnd = lineEnd && segment(life, m.from, to) - m.d <= tolerance && !onward;
  const arrived = distance <= POINTER.sit * pointer.cellMeters * life.perMeter;
  if ((arrived || (Math.abs(along) <= tolerance && !onward) || blockedEnd) && life.canIdle(m)) {
    const before = snapshotMover(m);
    if (distance > 1e-9) m.momentFacing = { hx: dx / distance, hy: dy / distance };
    if (guard(m, before)) {
      if (arrived && m.pointerDog !== 'sit') life.pointerEvents.push({ owner: m, mood: 'happy' });
      m.pointerDog = arrived ? 'sit' : 'follow';
      m.pause = arrived ? 1 : 0;
      m.v = 0;
      m.lying = false;
      m.waiting = 0;
      return;
    }
    restoreMover(m, before);
  }
  m.pointerDog = 'follow';
  m.pause = 0;
  m.momentFacing = undefined;
  if (along < 0 && !onward) {
    const before = snapshotMover(m);
    life.turnBack(m);
    life.advance(m, 0, false);
    if (!guard(m, before)) {
      restoreMover(m, before);
      return;
    }
  }
  m.v = speed;
  return speed;
}

export function pointerExit(life: TileLife, m: Mover, options: readonly number[], vertex: number) {
  const pointer = m.pointerDog && life.tilePointer;
  if (!pointer || !options.length) return;
  let best = options[0]!,
    score = -Infinity;
  const dx = pointer.x - m.x,
    dy = pointer.y - m.y;
  for (const code of options) {
    const target = life.directedExit(code, vertex),
      next = target.vertex + target.dir;
    const x = life.geo.coords[next * 2]! - life.geo.coords[target.vertex * 2]!,
      y = life.geo.coords[next * 2 + 1]! - life.geo.coords[target.vertex * 2 + 1]!;
    const value = (dx * x + dy * y) / (Math.hypot(x, y) || 1);
    if (value > score || (value === score && code < best)) {
      best = code;
      score = value;
    }
  }
  return best;
}

export function homeFor(life: TileLife, m: Mover): PetHome {
  const { coords } = life.geo;
  const [first, last] = [life.first(m.line), lastVertex(life, m.line)];
  return chooseHome(m, coords, first, last, life.scenes.sites, life.perMeter);
}

/** How a dog or cat behaves this far from home, at this hour; borrowed until the next call. */
export function habitOf(life: TileLife, m: Mover, env: LifeEnv | undefined): PetHabit {
  m.home ??= homeFor(life, m);
  const minutes = env?.minutes;
  const hot = hotAt(minutes, env?.rain ?? 0, env?.sunAltitude);
  return petHabit(m, life.perMeter, minutes, hot, life.habit);
}

/** A street dog wandering about its home (life/pet-motion.ts, life/pet-habits.ts). */
export function dogSpeed(
  life: TileLife,
  m: Mover,
  dt: number,
  idle: boolean,
  guard: GroundGuard,
  env: LifeEnv | undefined,
): number | undefined {
  const habit = habitOf(life, m, env);
  habit.pace = life.petCompany.pace(m);
  const speed = stepDog(m, dt, idle, life.dogRng, life.perMeter, habit);
  if (speed !== 'turn') return speed;
  if (habit.turn) life.turnForHome(m, guard);
  else turnAnimal(life, m, guard);
  return undefined;
}
