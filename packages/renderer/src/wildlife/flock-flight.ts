/**
 * How a flock of pigeons (wildlife/flock.ts) bursts up, wheels round the plaza and comes down again in
 * ones and twos, or is off for good.
 */
import {
  apart,
  bearing,
  clamp,
  near,
  off,
  own,
  ROAM,
  roll,
  smooth,
  spotBy,
  stand,
  stands,
  turnTo,
  type Flock,
  type Now,
  type Pigeon,
  type Spot,
} from './flock-birds';

/**
 * In the air: how fast the scare runs through the flock, m/s; how fast they are off, how much wider
 * than they stood they fan out, how fast each goes its own way, and all at most and at least, m/s; how
 * long that is, s; how fast the flock wheels, rad/s, how far out, m, how much that leans to one side,
 * and how far ahead of and behind the others they fly, rad; how soon they turn, 1/s; and after how
 * long the first come down, and how much later each of the next, s.
 */
export const FLY = {
  wave: 8,
  off: 2.2,
  fan: 1.9,
  flown: [5.5, 9.5],
  most: 12.5,
  least: 4.8,
  burst: 0.7,
  round: 0.92,
  out: [8, 13],
  lean: 0.17,
  spread: 1.15,
  turn: 2.7,
  up: 5,
  next: 0.23,
} as const;
/**
 * Coming down: how much slower with each meter, 1/s, and how fast still as they touch the ground, m/s;
 * below what speed their wings beat hard, m/s; how soon they turn, 1/s; and how close to a place, m,
 * they no longer look for another.
 */
const LAND = { slow: 1.7, touch: 0.9, hard: 5, turn: 5, sure: 0.4 } as const;
/** So far out of the view, m, whoever leaves is gone, and whoever comes back sets off. */
const OUTSIDE = 8;
/** For so long after they are off they are seen to flee, s. */
const FLEES = 1.6;

export function takeOff(bird: Pigeon, clock: number, mode: 'round' | 'leave') {
  bird.mode = mode;
  bird.goal = bird.grain = undefined;
  bird.bolt = Infinity;
  bird.since = clock;
  bird.vx = Math.cos(bird.exit) * FLY.off;
  bird.vy = Math.sin(bird.exit) * FLY.off;
}

/** Whoever is on the ground goes up from what comes from there: the nearest first, and then the rest. */
export function startle(flock: Flock, clock: number, from: Spot, heading: number) {
  const sitting = flock.birds.filter((bird) => stands(bird) || bird.mode === 'land');
  if (!sitting.length) return;
  flock.up = clock;
  flock.heading = heading;
  flock.side = roll(sitting[0]!) < 0.5 ? 1 : -1;
  // Each has its own place in the air, those who are off first among the first to come down.
  sitting
    .sort((a, b) => apart(a, from) - apart(b, from))
    .forEach((bird, i) => {
      bird.rank = (i + 0.5) / sitting.length;
      bird.bolt = Math.min(bird.bolt, clock + apart(bird, from) / FLY.wave + roll(bird, [0, 0.14]));
      // Away from it in a wide fan, those at the sides out to the sides: no two the same way.
      const aside = turnTo(heading, bearing(from, bird));
      bird.exit = heading + clamp(FLY.fan * aside + roll(bird, [-0.35, 0.35]), 2.2);
      bird.until = clock + FLY.up + FLY.next * (i ^ 1) + roll(bird, [0, 0.35]);
    });
}
/** They all go for good, one after another; `heading` is where to. */
export function dismiss(flock: Flock, clock: number, heading: number) {
  flock.birds.forEach((bird, i) => {
    if (bird.mode === 'away' || bird.mode === 'leave') return;
    bird.exit = heading + roll(bird, [-0.3, 0.3]);
    // Whoever is up already just turns that way.
    if (stands(bird)) bird.bolt = clock + (0.12 * i + roll(bird, [0, 0.4]));
    else [bird.mode, bird.bolt] = ['leave', Infinity];
  });
}
/** They come back from outside the view, in ones and twos. */
export function recall(flock: Flock, clock: number, { view }: Now) {
  flock.birds.forEach((bird, i) => {
    bird.bolt = Infinity;
    if (bird.mode === 'leave') [bird.mode, bird.since, bird.until] = ['round', clock, clock + 1];
    if (bird.mode !== 'away') return;
    bird.until = clock + FLY.next * 3 * (i ^ 1) + roll(bird, [0, 0.8]);
    const [cos, sin] = [Math.cos(bird.exit), Math.sin(bird.exit)];
    const far = Math.min(
      ((cos < 0 ? view[0] : view[2]) - flock.middle.x) / cos,
      ((sin < 0 ? view[1] : view[3]) - flock.middle.y) / sin,
    );
    bird.from = off(flock.middle, bird.exit, Math.max(20, far + OUTSIDE));
  });
}

/** Takes its flight closer to a speed, `soon` 1/s. */
function steer(bird: Pigeon, vx: number, vy: number, soon: number, dt: number) {
  const share = 1 - Math.exp(-soon * dt);
  bird.vx += (vx - bird.vx) * share;
  bird.vy += (vy - bird.vy) * share;
  bird.x += bird.vx * dt;
  bird.y += bird.vy * dt;
  if (Math.hypot(bird.vx, bird.vy) > 0.4)
    bird.way += clamp(turnTo(bird.way, Math.atan2(bird.vy, bird.vx)), 9 * dt);
}
/**
 * Up in a fan from where they were, each its own way, and then round the plaza in a loose crowd that
 * gathers as it goes; the round leans, so nobody goes over the same ground twice in a row.
 */
function circle(flock: Flock, bird: Pigeon, now: Now) {
  const { clock, dt, threats } = now;
  const gone = clock - bird.since;
  const { side, heading, up, middle } = flock;
  const turned = FLY.round * (clock - up) - 0.7 - FLY.spread * (bird.rank - 0.5) * 2;
  const angle = heading + side * (turned + own(bird, 3, [-0.12, 0.12]));
  const lean = 1 + FLY.lean * Math.cos(angle - own(bird, 4, [0, 1]) - heading);
  const out = own(bird, 5, FLY.out) * lean * smooth(0.25 + gone / 1.8);
  const at = off(middle, angle, out);
  // Along with its place in the round, and faster as far as it is behind that.
  const along = angle + (side * Math.PI) / 2;
  let [vx, vy] = [
    Math.cos(along) * out * FLY.round + (at.x - bird.x) * 1.1,
    Math.sin(along) * out * FLY.round + (at.y - bird.y) * 1.1,
  ];
  const gathers = smooth((gone - FLY.burst * 0.6) / (2 * FLY.burst));
  const flown = own(bird, 9, FLY.flown);
  vx = vx * gathers + Math.cos(bird.exit) * flown * (1 - gathers);
  vy = vy * gathers + Math.sin(bird.exit) * flown * (1 - gathers);
  const speed = Math.hypot(vx, vy) || 1;
  const kept = Math.max(FLY.least, Math.min(FLY.most, speed)) / speed;
  steer(bird, vx * kept, vy * kept, FLY.turn, dt);
  if (clock < bird.until) return;
  bird.goal = spotBy(flock, bird, middle, ROAM * 0.8, now);
  if (threats.some((threat) => apart(threat.at, bird.goal!) < threat.reach))
    bird.until = clock + 0.7;
  else bird.mode = 'land';
}
function comeDown(flock: Flock, bird: Pigeon, now: Now) {
  const { clock, dt, room, threats } = now;
  // Somebody has walked there in the meantime: right beside them, then.
  if (
    apart(bird, bird.goal!) > LAND.sure &&
    flock.birds.some((other) => other.mode === 'ground' && near(other, bird.goal!, room) < 0.8)
  )
    bird.goal = spotBy(flock, bird, bird.goal!, 1.2, now);
  const goal = bird.goal!;
  const left = apart(bird, goal);
  if (left < 0.25) {
    bird.vx *= 0.4;
    bird.vy *= 0.4;
    bird.pace = 0;
    bird.bearing = bird.way;
    stand(bird, clock, [0.2, 1]);
    return;
  }
  if (threats.some((threat) => threat.flies && apart(threat.at, goal) < threat.reach)) {
    [bird.mode, bird.until] = ['round', clock + roll(bird, [1.5, 3])];
    return;
  }
  const way = bearing(bird, goal);
  const speed = Math.min(own(bird, 6, [7, 9]), LAND.touch + LAND.slow * left);
  steer(bird, Math.cos(way) * speed, Math.sin(way) * speed, left > 6 ? FLY.turn : LAND.turn, dt);
}

const outside = ({ x, y }: Spot, [west, south, east, north]: Now['view']) =>
  x < west - OUTSIDE || x > east + OUTSIDE || y < south - OUTSIDE || y > north + OUTSIDE;
/** One step for whoever is in the air, or away. */
export function fly(flock: Flock, bird: Pigeon, now: Now, stays: boolean) {
  const { clock, dt, view } = now;
  switch (bird.mode) {
    case 'round':
      return circle(flock, bird, now);
    case 'land':
      return comeDown(flock, bird, now);
    case 'leave': {
      const speed = own(bird, 6, [8, 10]);
      steer(bird, Math.cos(bird.exit) * speed, Math.sin(bird.exit) * speed, 2, dt);
      if (outside(bird, view)) bird.mode = 'away';
      return;
    }
    case 'away':
      if (!stays || clock < bird.until) return;
      Object.assign(bird, bird.from);
      bird.way = bearing(bird, flock.middle);
      [bird.vx, bird.vy] = [Math.cos(bird.way) * 8, Math.sin(bird.way) * 8];
      bird.goal = spotBy(flock, bird, flock.middle, ROAM * 0.8, now);
      bird.mode = 'land';
  }
}

/** Whether its wings beat hard: just off the ground, or about to be on it. */
export const flutters = (bird: Pigeon, clock: number) =>
  bird.mode === 'hop' ||
  (bird.mode === 'land'
    ? Math.hypot(bird.vx, bird.vy) < LAND.hard
    : clock - bird.since < FLY.burst * 1.3);
export const flees = (bird: Pigeon, clock: number) =>
  bird.mode === 'round' && clock - bird.since < FLEES;
