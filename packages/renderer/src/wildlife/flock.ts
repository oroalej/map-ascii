/**
 * The birds of a flock of pigeons that is fed (wildlife/pigeons.ts): how they stroll and peck, close
 * in on what is thrown and jostle for it. How all of them burst up and come down again is in
 * flock-flight.ts. They know nothing of the map: whoever moves them says what is near.
 */
import { drawSeedOf, sample } from '../life/exhaust';
import {
  near,
  own,
  ROAM,
  roll,
  smooth,
  spotBy,
  stand,
  stands,
  TAU,
  type Flock,
  type Grain,
  type Now,
  type Pigeon,
} from './flock-birds';
import { fly, takeOff } from './flock-flight';
import { apart, bearing, clamp, off, turnTo, type Spot } from './plane';

/**
 * On foot: m/s in no hurry, after what was thrown, and out of somebody's way; how fast they gather
 * and lose speed, m/s²; how fast they turn, rad/s, and in a hurry; and how far they stroll at a time,
 * m.
 */
const WALK = {
  speed: [0.4, 0.65],
  hurry: [0.9, 1.5],
  ease: 4,
  turn: 4,
  spin: 9,
  stride: [0.4, 1.5],
} as const;
/**
 * Between meals each likes so many times as much room round it as it puts up with over the food, and
 * goes to look for it.
 */
const AIRY = 1.7;
/** And over the food it does with so much of its width. */
const CROWDS = 0.75;
/**
 * They spread out again after a handful, each to its own distance from the middle, m, or there would
 * be nothing to close in from; and what each meter it is off that takes from a place.
 */
const RING = { far: [2.1, ROAM + 0.3], off: 1 } as const;
/** How each shoulders the others out of its way, m/s, and how fast that comes and goes, 1/s. */
const JOSTLE = { push: 1.1, soon: 7 } as const;
/**
 * How long until one has seen what was thrown, s, and how much longer for each meter it is away; how
 * long they look for more where the last grain was, s; and how long the bill is down, and up, as they
 * peck, s.
 */
const FEED = { notice: [0.05, 0.6], far: 0.14, after: [0.4, 2.2], down: 0.26, up: 0.34 } as const;
/** A flutter over the ground: s to get off and down, m/s in between; and how many do it to be first. */
const HOP = { s: 0.4, speed: 4.2, share: 0.35, from: 1.7 } as const;

function hop(bird: Pigeon, clock: number, goal: Spot) {
  bird.mode = 'hop';
  bird.from = { x: bird.x, y: bird.y };
  bird.goal = goal;
  bird.since = clock;
  bird.until = clock + HOP.s + apart(bird, goal) / HOP.speed;
}

/** What was thrown: whoever is nearest sees it first. */
export function scatter(flock: Flock, grains: readonly Grain[]) {
  flock.grains.push(...grains);
  const middle = grains[grains.length >> 1];
  if (!middle) return;
  for (const bird of flock.birds)
    bird.notices = middle.lands + roll(bird, FEED.notice) + FEED.far * apart(bird, middle);
}
/** The grain it goes for: a near one that few others are after. */
function choose(flock: Flock, bird: Pigeon, { threats, clock }: Now): Grain | undefined {
  let best: Grain | undefined;
  let least = Infinity;
  for (const grain of flock.grains) {
    if (clock < grain.lands || threats.some((threat) => apart(threat.at, grain) < threat.reach))
      continue;
    let sum = apart(bird, grain) + 0.5 * roll(bird);
    for (const other of flock.birds) if (other !== bird && other.grain === grain) sum += 0.7;
    if (sum < least) [best, least] = [grain, sum];
  }
  return best;
}

/** What it does next on the ground, unless it is at something. */
function decide(flock: Flock, bird: Pigeon, now: Now) {
  const { clock } = now;
  if (bird.grain && !flock.grains.includes(bird.grain)) {
    // Somebody had it. It looks for another one, and then for what may be left.
    bird.grain = undefined;
    if (flock.grains.length) bird.notices = clock + roll(bird, [0, 0.3]);
    stand(bird, clock, FEED.after);
    bird.does = 'pecks';
  }
  if (!bird.grain && clock >= bird.notices) {
    bird.notices = flock.grains.length ? clock + 0.6 : Infinity;
    const grain = choose(flock, bird, now);
    if (grain) {
      bird.grain = grain;
      bird.hurries = true;
      if (apart(bird, grain) > HOP.from && roll(bird) < HOP.share) {
        hop(bird, clock, spotBy(flock, bird, grain, 0.9, now));
        return;
      }
    }
  }
  if (bird.grain) {
    bird.goal = bird.grain;
    return;
  }
  if (clock < bird.until) return;
  /** How much room there is at a place, as many times what they put up with. */
  const roomAt = (at: Spot) =>
    flock.birds.reduce(
      (least, other) =>
        other === bird || !stands(other) ? least : Math.min(least, near(other, at, now.room)),
      AIRY,
    );
  const { middle } = flock;
  const ring = own(bird, 10, RING.far);
  const strays = ring - apart(bird, middle);
  const has = roomAt(bird);
  if (bird.goal || roll(bird) < (has < AIRY || Math.abs(strays) > 0.6 ? 0.15 : 0.5)) {
    stand(bird, clock);
    // It looks about, a little to one side or the other.
    if (roll(bird) < 0.5) bird.bearing = bird.way + roll(bird, [-1.2, 1.2]);
    return;
  }
  // A few steps on, where there is more room, and first of all to about where it is at home.
  let best: Spot | undefined;
  let most = has - 0.7 - RING.off * Math.abs(strays);
  for (let i = 0; i < 5; i++) {
    const goal = i
      ? off(bird, bird.way + roll(bird, [-1.7, 1.7]), roll(bird, WALK.stride))
      : off(bird, bearing(middle, bird) + roll(bird, [-0.5, 0.5]), clamp(strays, WALK.stride[1]));
    if (now.threats.some((threat) => apart(threat.at, goal) < threat.reach)) continue;
    const good = roomAt(goal) - RING.off * Math.abs(ring - apart(goal, middle));
    if (good > most) [best, most] = [goal, good];
  }
  if (!best) return stand(bird, clock);
  bird.goal = best;
  bird.until = clock + 5;
}

/** On foot: to its goal, past the others and clear of who comes near. */
function walk(flock: Flock, bird: Pigeon, now: Now) {
  const { clock, dt, threats } = now;
  decide(flock, bird, now);
  if (bird.mode !== 'ground') return;
  // Over the food they put up with less of it.
  const room = [now.room[0] * (bird.grain ? CROWDS : 1), now.room[1]] as const;
  // Out of somebody's way, at a walk or, if they are right there, in a flutter.
  let [pushX, pushY] = [0, 0];
  for (const threat of threats) {
    const far = apart(threat.at, bird);
    if (far >= threat.reach) continue;
    const away = bearing(threat.at, bird);
    if (far < threat.close) {
      if (threat.flies) {
        bird.exit = away + roll(bird, [-0.4, 0.4]);
        bird.bolt = clock;
        bird.lands = clock + roll(bird, [3, 5]);
        return;
      }
      hop(bird, clock, spotBy(flock, bird, off(bird, away, threat.reach + 0.5), 1, now));
      bird.grain = undefined;
      return;
    }
    bird.goal = off(bird, away, 1);
    bird.hurries = true;
    bird.grain = undefined;
    bird.until = clock + 0.4;
  }
  let speed = 0;
  let way = bird.bearing;
  const left = bird.goal ? apart(bird, bird.goal) : 0;
  const reach = bird.grain ? 0.45 * room[0] : 0.08;
  if (bird.goal && left > 0.02) way = bearing(bird, bird.goal);
  if (bird.goal) {
    if (left > reach)
      speed = Math.min(own(bird, 1, bird.hurries ? WALK.hurry : WALK.speed), 3 * (left - reach) + 0.1); // prettier-ignore
    else if (!bird.grain) stand(bird, clock);
    bird.bearing = way;
  }
  const [across, down] = [1 / room[0], 1 / room[1]];
  for (const other of flock.birds) {
    if (other === bird || !stands(other)) continue;
    const at = other.mode === 'hop' ? other.goal! : other;
    // How near they are, squared: most are not (`near`), and every bird asks after every other.
    const aside = (bird.x - at.x) * across,
      along = (bird.y - at.y) * down;
    const near2 = aside * aside + along * along;
    if (near2 >= 1.3225) continue;
    const close = Math.sqrt(near2);
    // Right on top of each other, each has a side to go to.
    const from = close > 0.05 ? bearing(at, bird) : own(bird, 2, [0, TAU]);
    const push = JOSTLE.push * Math.max(0, 1 - close);
    pushX += Math.cos(from) * push;
    pushY += Math.sin(from) * push;
    // Whoever is in front of it is not walked over.
    const ahead = -Math.cos(turnTo(way, from));
    if (ahead > 0.35) speed *= Math.max(0, (close - 0.95) / 0.2);
  }
  // It turns where it stands before it goes.
  const turn = bird.hurries ? WALK.spin : WALK.turn;
  bird.way += clamp(turnTo(bird.way, way), turn * dt);
  speed *= Math.max(0, Math.cos(turnTo(bird.way, way)));
  bird.pace += clamp(speed - bird.pace, WALK.ease * dt);
  const push = Math.min(1, WALK.hurry[1] / Math.max(0.01, Math.hypot(pushX, pushY)));
  const share = 1 - Math.exp(-JOSTLE.soon * dt);
  bird.vx += (Math.cos(bird.way) * bird.pace + pushX * push - bird.vx) * share;
  bird.vy += (Math.sin(bird.way) * bird.pace + pushY * push - bird.vy) * share;
  bird.x += bird.vx * dt;
  bird.y += bird.vy * dt;
}

function flutter(bird: Pigeon, { clock, dt }: Now) {
  const share = smooth((clock - bird.since) / (bird.until - bird.since));
  const { from } = bird;
  const goal = bird.goal!;
  const [x, y] = [from.x + (goal.x - from.x) * share, from.y + (goal.y - from.y) * share];
  [bird.vx, bird.vy] = [(x - bird.x) / dt, (y - bird.y) / dt];
  [bird.x, bird.y] = [x, y];
  bird.way += clamp(turnTo(bird.way, bearing(from, goal)), 9 * dt);
  if (share < 1) return;
  bird.vx = bird.vy = bird.pace = 0;
  bird.bearing = bird.way;
  bird.mode = 'ground';
  if (!bird.grain) stand(bird, clock, [0.2, 0.8]);
}

/** One step for all of them; `stays`: they come down again. */
export function stepFlock(flock: Flock, now: Now, stays: boolean) {
  const { clock } = now;
  for (const bird of flock.birds) {
    if (clock >= bird.bolt) takeOff(bird, clock, stays ? 'round' : 'leave');
    if (bird.mode === 'ground') walk(flock, bird, now);
    else if (bird.mode === 'hop') flutter(bird, now);
    else fly(flock, bird, now, stays);
  }
  // Each grain has whoever stands over it, once it is found; what nobody finds is trodden in.
  flock.grains = flock.grains.filter(
    (grain) =>
      clock < grain.ripe ||
      (clock < grain.ripe + 5 &&
        !flock.birds.some(
          (bird) => bird.mode === 'ground' && bird.grain === grain && apart(bird, grain) < now.room[0] * 0.7, // prettier-ignore
        )),
  );
}

/** How it holds its head (life/simulate.ts `VisibleAgent.bird`). */
export function headOf(bird: Pigeon, { clock, room }: Now): 0 | 1 | 2 | 3 {
  const beat = clock + own(bird, 7, [0, 5]);
  // It nods as it walks.
  if (Math.hypot(bird.vx, bird.vy) > 0.22) return beat % 0.36 < 0.18 ? 1 : 0;
  const feeds = bird.grain ? apart(bird, bird.grain) < 1.6 * room[0] : bird.does === 'pecks';
  if (feeds) {
    const long = (FEED.down + FEED.up) * own(bird, 8, [0.85, 1.3]);
    // After a few it looks up for once.
    return beat % long < FEED.down && Math.floor(beat / long) % 5 ? 2 : 0;
  }
  return bird.does === 'preens' ? 3 : 0;
}

/** A flock of so many round a place, as they stand about. */
export function flockAt(seed: number, middle: Spot, count: number, clock: number): Flock {
  const birds = Array.from({ length: count }, (_, i): Pigeon => {
    const own = Math.floor(sample(seed, i, 243) * 0x100000000);
    const far = Math.sqrt((i + 0.5) / count) * ROAM * 0.8;
    const at = off(middle, i * 2.399963 + TAU * sample(seed, 0, 244), far);
    const way = TAU * sample(own, 0, 245);
    return {
      ...at,
      ...{ seed: own, drawSeed: drawSeedOf(seed, i), mode: 'ground', from: at },
      ...{ goal: undefined, grain: undefined, hurries: false, does: 'pecks' },
      ...{ way, bearing: way, exit: way, pace: 0, vx: 0, vy: 0, rank: (i + 0.5) / count, rolls: 0 },
      ...{ since: clock, until: clock + 2 * sample(own, 0, 246), bolt: Infinity, lands: 0 },
      notices: Infinity,
    };
  });
  // As if they had last been up a while ago: whoever goes up alone wheels by that.
  return { seed, birds, grains: [], middle, up: clock - 60, heading: 0, side: 1 };
}
