/** How dogs and cats pace themselves along a walk; routes and clearance stay in `simulate.ts`. */
import { CAT, DOG } from './config';
import { between } from './random';
import type { Mover } from './simulate';

/** How an animal goes about things just now: shares of its usual chances and times (life/pet-habits.ts). */
export type PetHabit = {
  stops: number;
  /** Dogs: how likely a stop is to be a lie down. Cats: how long they rest. */
  rest: number;
  trot: number;
  /** Turning back for no reason. */
  stray: number;
  /** It should turn round now, for home. */
  turn: boolean;
  /** It got home in this step. */
  arrived: boolean;
  /** The pace that keeps it behind someone, tile units/s. */
  pace: number | undefined;
};

export const plainHabit = (): PetHabit => ({
  stops: 1,
  rest: 1,
  trot: 1,
  stray: 1,
  turn: false,
  arrived: false,
  pace: undefined,
});

const PLAIN: Readonly<PetHabit> = plainHabit();

/** `v` moved toward `target` by at most `up` (speeding up) or `down` (slowing) over `dt`. */
export const easeSpeed = (v: number, target: number, up: number, down: number, dt: number) =>
  target > v ? Math.min(target, v + up * dt) : Math.max(target, v - down * dt);

/** The pace to ease on from; someone let go at a crossing starts from standing. */
const pace = (m: Mover) => {
  const wait = m.crossingWait?.waiting;
  return wait && !wait.releasing ? 0 : (m.v ?? m.speed);
};

/** Slowed down enough to turn round on the spot. */
const slowed = (m: Mover) => pace(m) <= m.speed * 0.4;

/** Still turning round on the spot (`Mover.turning`). */
function turning(m: Mover, dt: number): boolean {
  if (!m.turning) return false;
  m.turning.left -= dt;
  if (m.turning.left > 0) return true;
  m.turning = undefined;
  return false;
}

/**
 * A street dog's speed this step: undefined while it stands, sniffs or lies, `turn` when it turns
 * back. A sniff is slowed down for, and is often followed by another a few steps on. `habit`
 * (life/pet-habits.ts) shades all of it by place, hour and company.
 */
export function stepDog(
  m: Mover,
  dt: number,
  idle: boolean,
  rng: () => number,
  perMeter: number,
  habit: Readonly<PetHabit> = PLAIN,
): number | 'turn' | undefined {
  if (!idle) {
    m.pause = 0;
    m.lying = false;
    m.beat = undefined;
  }
  if (turning(m, dt)) {
    m.v = 0;
    return;
  }
  if (m.pause > 0) {
    m.v = 0;
    m.pause -= dt;
    if (m.pause <= 0) {
      if (!m.lying && rng() < DOG.sniff.again) m.beat = between(rng, DOG.sniff.apart);
      m.lying = false;
    }
    return;
  }
  if (idle && habit.turn && slowed(m)) {
    m.v = 0;
    m.beat = undefined;
    return 'turn';
  }
  const heeling = habit.pace !== undefined;
  if (idle && m.beat === undefined && !heeling) {
    if (habit.turn || habit.arrived || rng() < DOG.sniff.chance * habit.stops * dt)
      m.beat = DOG.sniff.slow;
    else if (rng() < DOG.turnChance * habit.stray * dt) {
      m.v = 0;
      return 'turn';
    }
  }
  if (m.beat !== undefined && (m.beat -= dt) <= 0) {
    m.beat = undefined;
    m.trot = 0;
    m.v = 0;
    m.lying = rng() < DOG.lie.chance * habit.rest;
    m.pause = between(rng, m.lying ? DOG.lie.seconds : DOG.sniff.seconds);
    return;
  }
  if ((m.trot ?? 0) > 0) m.trot = m.trot! - dt;
  else if (m.beat === undefined && !heeling && rng() < DOG.trot.chance * habit.trot * dt)
    m.trot = between(rng, DOG.trot.seconds);
  const slowing = m.beat !== undefined && m.beat <= DOG.sniff.slow;
  const target = slowing
    ? m.speed * DOG.sniff.pace
    : heeling
      ? habit.pace
      : (m.trot ?? 0) > 0
        ? Math.max(m.speed, DOG.trot.speed * perMeter)
        : m.speed;
  const { up, settle, stop } = DOG.ease;
  return (m.v = easeSpeed(
    pace(m),
    target,
    up * perMeter,
    (slowing ? stop : settle) * perMeter,
    dt,
  ));
}

/**
 * A cat's speed this step, undefined while it rests, or holds still a moment before setting off;
 * `turn` when it turns back for home.
 */
export function stepCat(
  m: Mover,
  dt: number,
  idle: boolean,
  rng: () => number,
  perMeter: number,
): number | undefined;
export function stepCat(
  m: Mover,
  dt: number,
  idle: boolean,
  rng: () => number,
  perMeter: number,
  habit: Readonly<PetHabit>,
): number | 'turn' | undefined;
export function stepCat(
  m: Mover,
  dt: number,
  idle: boolean,
  rng: () => number,
  perMeter: number,
  habit: Readonly<PetHabit> = PLAIN,
): number | 'turn' | undefined {
  if (!idle) {
    m.pause = 0;
    m.grooming = false;
    m.beat = undefined;
  }
  const turned = turning(m, dt);
  if (m.pause > 0) {
    m.v = 0;
    m.pause -= dt;
    if (m.pause <= 0) m.beat = between(rng, CAT.freeze);
    return;
  }
  m.grooming = false;
  if (m.beat !== undefined || turned) {
    m.v = 0;
    if (m.beat !== undefined && (m.beat -= dt) <= 0) m.beat = undefined;
    return;
  }
  if (idle && (rng() < CAT.pause.chance * habit.stops * dt || habit.arrived)) {
    m.v = 0;
    m.pause = between(rng, CAT.pause.seconds) * habit.rest;
    m.grooming = rng() < CAT.groomChance;
    return;
  }
  if (idle && habit.turn) {
    if (slowed(m)) {
      m.v = 0;
      return 'turn';
    }
    // It stops short, then turns round.
    m.v = 0;
    m.beat = CAT.freeze[0];
    return;
  }
  return (m.v = easeSpeed(pace(m), m.speed, CAT.ease * perMeter, CAT.ease * perMeter, dt));
}

/** How a dog or cat that keeps still holds itself; `settled` is one resting at a cart or tree. */
export function petRest(m: Mover, settled: boolean): 'sit' | 'lie' | 'groom' | 'sniff' {
  if (m.kind === 'cat') return m.grooming ? 'groom' : settled ? 'lie' : 'sit';
  return m.lying ? 'lie' : m.pointerDog || settled ? 'sit' : 'sniff';
}
