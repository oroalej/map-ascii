/**
 * How water hyacinths float (wildlife/hyacinths.ts): down the river, faster in the middle of it than
 * by its banks, each with a sway of its own; now and then one is caught at a bank and comes loose
 * again. What comes too close, a boat above all, pushes them aside, and they ease back into the
 * drift.
 */
import { WAKE } from '../life/config';
import { sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { between } from '../touch/ink';
import type { Kind, Washed } from './hyacinth-look';
import type { Swell } from './hyacinth-swell';
import { rightOf, type Course, type Spot, type Waters } from './hyacinth-waters';
import { clamp, type Range } from './plane';
import { RUNS } from './river';
import type { Heave } from './scene';

export const DRIFT = {
  /** In the middle of a river at its usual speed, m/s, and the share of it right at a bank. */
  pace: [0.35, 0.6],
  slow: 0.45,
  /** How soon one goes with the water around it, and turns with the river, 1/s. */
  ease: 0.7,
  bends: 0.35,
  /**
   * Back to its own way down the river, so they close again behind a boat: m/s from one bank to the
   * other, and at most.
   */
  lane: [0.8, 0.14],
  /** From side to side: m/s, and how long that takes, s. */
  sway: [0.03, 0.07],
  swing: [14, 34],
  /** How far it keeps from a bank, m, and how fast it leaves one it is too close to, m/s. */
  bank: 0.7,
  off: 0.32,
  /** How often it feels for the banks, s, and how far ahead of it, m. */
  feels: 0.4,
  ahead: 4,
  /** How it turns on the water, rad/s, and how long a bob takes, s: at rest, and in a wave. */
  spin: 0.02,
  bob: [2.6, 0.55],
} as const;
/**
 * One is caught at a bank: how often one tries, s, from how far off, m, how fast it goes there, m/s,
 * for how long it stays, s, and how fast it turns there, rad/s. The share by a bank that are at first
 * sight, and how hard a push frees one, m/s; and from how high on, 0-1, the waves of a boat do too, and
 * how likely that is each second.
 */
export const CAUGHT = {
  tries: [70, 260],
  from: 7,
  speed: 0.13,
  stays: [20, 60],
  spin: [0.02, 0.045],
  share: 0.4,
  frees: 0.4,
  waves: [0.5, 0.06],
} as const;
/**
 * A boat under way: from how far ahead of its bow it moves them, m, and how long before they meet, s,
 * and for each m of their half length; how much room they get beside the hull, m; the least and the
 * most speed they go aside at, m/s, and how soon, 1/s; and how far its wave reaches past that, m, and
 * how hard it pushes, m/s.
 */
const BOATS = {
  ahead: [1, 1.3, 0.5],
  room: 0.4,
  shove: [0.3, 2],
  soon: 6,
  wave: 5,
  waves: 0.3,
  /** Along one that lies still they slip at least so fast, m/s. */
  slip: 0.22,
} as const;
/** A click: how far it reaches, m, and how hard it pushes, m/s. */
const POKE = { reach: 5, push: 1.3 } as const;
/** How close to the bank a push takes its middle, of its length, and how soon it stops there, 1/s. */
const SHORE = { near: 0.32, soon: 1.6 } as const;
/** What a push leaves: how long the rocking takes to die down, s; and how the highest waves shake one. */
const CALMS = 2.2,
  ROCKS = 0.7;
/** How close two of them come, of what they measure, and how fast they part, m/s. */
const APART = { room: 0.92, most: 0.4 } as const;

export type Clump = Spot & {
  /** What it is, which never changes; `size` is how long it is, m, and `rank` how rare, 0-1. */
  id: number;
  seed: number;
  rank: number;
  size: number;
  kind: Kind;
  /** What the rain has washed into the river, and is no hyacinth. */
  washed?: Washed | undefined;
  /** m/s, and which way the water goes here as it feels it, a step of one meter. */
  vx: number;
  vy: number;
  flow: Spot;
  course: Course;
  /** How far the banks are to its left and right, m, and what it last felt. */
  room: [number, number];
  felt: [number, number];
  /** Where between the banks it goes, -1 left to 1 right. */
  lane: number;
  /** On its way to a bank, -1 or 1, or 0; there until so long; and when it next tries. */
  seeks: number;
  caught: boolean;
  until: number;
  /** To which side of a boat it last gave way, -1 or 1, and when. */
  gives: number;
  gave: number;
  /** Away from what is ahead of it, -1 left or 1 right, or 0. */
  dodges: number;
  /** When it next feels for the banks; whether it is on water, as far as it knows; since when not. */
  feels: number;
  wet: boolean | undefined;
  dry: number;
  /** Which way it lies, rad, how far it has bobbed, and how it is shaken, 0-1. */
  way: number;
  bobs: number;
  stir: number;
  /**
   * How far the waves of boats have moved it just now, m, and how high they are, 0-1. Only what is drawn
   * of it goes there: it floats on as if there were none. And how they go through it, once that is known.
   */
  sways: Spot & { size: number };
  swell: Swell | undefined;
  /** How much of it is there, 0-1; and whether it goes, for the river does. */
  grown: number;
  goes: boolean;
  /** Leaves that came off it: where, and since when. */
  torn: (Spot & { since: number }) | undefined;
};
/** A boat as they meet it: which way it heads, half its length and width, m, and its speed, m/s. */
export type Hull = Spot & { ahead: Spot; long: number; broad: number; speed: number };

/** What a clump is like, always the same; `turn` for what it is like each time. */
export const own = ({ seed }: { seed: number }, tag: number, range: Range = [0, 1], turn = 0) =>
  between(range, sample(seed, turn, 420 + tag));
const share = (soon: number, dt: number) => 1 - Math.exp(-soon * dt);

/** The boats among them and the carabaos that bathe, not the ropes and poles over the water. */
export function hullsIn(agents: readonly VisibleAgent[], waters: Waters): Hull[] {
  const hulls: Hull[] = [];
  for (const agent of agents) {
    // Nothing else is read of everyone on the map: in every frame, that would be the most garbage.
    if (agent.kind !== 'boat') continue;
    const { vehicle, line, lng, lat, ahead, wake = 0 } = agent;
    if (line || !vehicle) continue;
    const at = waters.to([lng, lat]);
    const next = ahead ? waters.to(ahead) : { x: at.x + 1, y: at.y };
    const [x, y] = [next.x - at.x, next.y - at.y];
    const step = Math.hypot(x, y) || 1;
    const { length, width } = VEHICLES[vehicle];
    hulls.push({
      ...at,
      ahead: { x: x / step, y: y / step },
      long: length / 2,
      broad: width / 2,
      speed: wake * WAKE.fullSpeed,
    });
  }
  return hulls;
}

/** How fast it goes by itself where it is, down the river. */
function pace(clump: Clump): number {
  const [left, right] = clump.room;
  const off = (left - right) / Math.max(1, left + right);
  const fast = clump.course.speed / RUNS.river;
  return fast * own(clump, 0, DRIFT.pace) * (1 - (1 - DRIFT.slow) * off * off);
}
/**
 * One that floats there from now on, with so much room to its left and right; everything about it is under
 * way already, and it keeps to where between the banks it is. Whoever makes it launches it.
 */
export function afloat(
  what: Pick<Clump, 'id' | 'seed' | 'rank' | 'size' | 'kind' | 'washed'>,
  { x, y }: Spot,
  course: Course,
  room: [number, number],
  grown: number,
  waters: Waters,
  clock: number,
): Clump {
  const clump: Clump = {
    ...{ ...what, x, y, vx: 0, vy: 0, flow: { x: course.x, y: course.y }, course },
    ...{ room, felt: [...room], lane: 0, seeks: 0, caught: false, until: 0, dodges: 0 },
    ...{ feels: 0, wet: undefined, dry: clock, way: 0, bobs: 0, stir: 0 },
    ...{ sways: { x: 0, y: 0, size: 0 }, swell: undefined },
    ...{ gives: 1, gave: -Infinity, grown, goes: false, torn: undefined },
  };
  feel(clump, waters, clock);
  clump.feels = clock + DRIFT.feels * own(clump, 11);
  clump.way = own(clump, 12, [0, 2 * Math.PI]);
  clump.bobs = own(clump, 13, [0, 2]);
  clump.until = clock + own(clump, 14, [0, CAUGHT.tries[1]]);
  const [a, b] = clump.room;
  clump.lane = Math.max(-0.75, Math.min(0.75, (a - b) / Math.max(1, a + b)));
  return clump;
}
/** Going with the river from the start. */
export function launch(clump: Clump) {
  const speed = clump.caught ? 0 : pace(clump);
  [clump.vx, clump.vy] = [clump.flow.x * speed, clump.flow.y * speed];
}

/** The tide has turned the river round: what was to its left as it went is now to its right. */
function turned(clump: Clump) {
  const { room, felt, flow } = clump;
  room.reverse();
  felt.reverse();
  [clump.lane, clump.seeks] = [-clump.lane, -clump.seeks];
  [flow.x, flow.y] = [-flow.x, -flow.y];
}

/**
 * What it makes of the river around it: how the river flows, how far the banks are, and what is
 * ahead. Whatever lies over the river, such as a bridge, it goes under: there the middle of the river
 * is covered as well, where past a bank it is not.
 */
export function feel(clump: Clump, waters: Waters, clock: number) {
  clump.feels = clock + DRIFT.feels;
  const course = waters.course(clump);
  if (!course || waters.sea(clump)) {
    clump.goes = true;
    return;
  }
  // The tile it is on may only have been away for a moment.
  clump.goes = false;
  if (course.back !== clump.course.back) turned(clump);
  clump.course = course;
  clump.dodges = 0;
  const { aside } = course;
  const here = waters.ground(clump);
  const middle = (at: Spot, off: number) => waters.ground(rightOf(at, course, -off));
  const first = clump.wet === undefined;
  if (here !== undefined) clump.wet = here === 'water';
  if (clump.wet !== false) clump.dry = clock;
  if (here === undefined) return;
  if (here !== 'water') {
    if (middle(clump, aside) !== 'water') return;
    clump.dodges = aside > 0 ? -1 : 1;
    if (!first || middle(clump, (clump.dodges * -clump.size) / 2) === 'water') return;
    // It comes from where nothing was known, and all of it is ashore, where nobody sees it: it
    // spreads anew at the water's edge.
    for (let left = 0.9; left >= 0; left -= 0.1) {
      const at = rightOf(clump, course, -aside * (1 - left));
      if (waters.ground(at) !== 'water') continue;
      [clump.x, clump.y, clump.grown] = [at.x, at.y, 0];
      break;
    }
    return;
  }
  const next = {
    x: clump.x + course.x * (DRIFT.ahead + clump.size / 2),
    y: clump.y + course.y * (DRIFT.ahead + clump.size / 2),
  };
  const places = [clump as Spot];
  if (waters.ground(next) === 'water') places.push(next);
  else if (Math.abs(aside) > 1 && middle(next, aside) === 'water')
    clump.dodges = aside > 0 ? -1 : 1;
  const banks = places.map((at) => waters.banks(at, course));
  for (const side of [0, 1] as const) {
    const known = banks.flatMap((bank) => bank[side] ?? []);
    if (known.length) clump.felt[side] = Math.min(...known);
  }
  if (first) clump.room = [...clump.felt];
}

/** How far it may still go to its left, less than 0, or to its right before it is at the bank, m. */
const roomTo = ({ room, size }: Clump, way: number) =>
  Math.max(0, (way < 0 ? room[0] : room[1]) - SHORE.near * size);

/**
 * One step of its way, as fast as the river there runs. `hulls` are those of the boats near by.
 */
export function drift(clump: Clump, hulls: readonly Hull[], clock: number, dt: number) {
  const { flow, course, room, felt, size } = clump;
  const reach = size / 2;
  // Round the bends with the river.
  const bends = share(DRIFT.bends, dt);
  flow.x += (course.x - flow.x) * bends;
  flow.y += (course.y - flow.y) * bends;
  const step = Math.hypot(flow.x, flow.y) || 1;
  flow.x /= step;
  flow.y /= step;

  const off = (room[0] - room[1]) / Math.max(1, room[0] + room[1]);
  // On its way to a bank it has no lane, which would hold it back.
  let aside = clump.seeks ? 0 : clamp((clump.lane - off) * DRIFT.lane[0], DRIFT.lane[1]);
  const swing = (2 * Math.PI) / own(clump, 1, DRIFT.swing);
  aside += own(clump, 2, DRIFT.sway) * Math.sin(clock * swing + own(clump, 3, [0, 2 * Math.PI]));
  aside += catches(clump, clock);
  if (!clump.caught) {
    const need = reach + DRIFT.bank;
    for (const side of [0, 1] as const)
      if (clump.seeks !== side * 2 - 1 && room[side] < need)
        aside += (1 - 2 * side) * Math.min(DRIFT.off, 0.35 * (need - room[side]));
    aside += clump.dodges * 0.25;
  }
  const speed = clump.caught ? 0 : pace(clump);
  if (clump.caught) aside = 0;
  const ease = share(DRIFT.ease, dt);
  clump.vx += (flow.x * speed - flow.y * aside - clump.vx) * ease;
  clump.vy += (flow.y * speed + flow.x * aside - clump.vy) * ease;
  for (const hull of hulls) meet(clump, hull, clock, dt);

  // Nothing goes ashore, however hard it is pushed: it comes to a stop at the bank.
  let over = clump.vy * flow.x - clump.vx * flow.y;
  const less = over - clamp(over, SHORE.soon * roomTo(clump, over));
  clump.vx += flow.y * less;
  clump.vy -= flow.x * less;
  over -= less;
  clump.x += clump.vx * dt;
  clump.y += clump.vy * dt;
  room[0] += over * dt;
  room[1] -= over * dt;
  felt[0] += over * dt;
  felt[1] -= over * dt;
  const feels = share(1.2, dt);
  room[0] += (felt[0] - room[0]) * feels;
  room[1] += (felt[1] - room[1]) * feels;

  const spin = clump.caught ? own(clump, 4, CAUGHT.spin) : DRIFT.spin * own(clump, 5, [0.3, 1]);
  clump.way += (own(clump, 6) < 0.5 ? -1 : 1) * (spin + (0.4 * clump.stir) / size) * dt;
  clump.bobs += dt / between(DRIFT.bob, Math.min(1, 1.5 * clump.stir));
  clump.stir *= Math.exp(-dt / CALMS);
}

/** Whether it goes to a bank now, holds on there, or comes loose; and how fast it goes aside for it. */
function catches(clump: Clump, clock: number): number {
  const { room, size } = clump;
  if (clump.caught) {
    const pushed = Math.hypot(clump.vx, clump.vy) > CAUGHT.frees;
    if (clock >= clump.until || pushed) loosen(clump, clock);
    return 0;
  }
  if (clump.seeks) {
    const bank = clump.seeks < 0 ? room[0] : room[1];
    if (clump.wet && bank < size * 0.4 + 0.15) {
      clump.seeks = 0;
      clump.caught = true;
      clump.until = clock + own(clump, 9, CAUGHT.stays, Math.floor(clock));
      return 0;
    }
    // The bank has gone further off, or a boat was in the way.
    if (bank > CAUGHT.from + 3 || clump.stir > 0.3 || !clump.wet) clump.seeks = 0;
    return clump.seeks * CAUGHT.speed;
  }
  if (clock < clump.until) return 0;
  const near = Math.min(...room);
  if (clump.wet && near < CAUGHT.from) clump.seeks = near === room[0] ? -1 : 1;
  clump.until = clock + own(clump, 7, CAUGHT.tries, Math.floor(clock));
  return 0;
}

function loosen(clump: Clump, clock: number) {
  clump.caught = false;
  clump.lane = own(clump, 8, [-0.6, 0.6], Math.floor(clock));
  clump.until = clock + own(clump, 7, CAUGHT.tries, Math.floor(clock));
}

/** Brings its speed one way, a step of one meter, up to so many m/s. */
function push(clump: Clump, way: Spot, speed: number, soon: number, dt: number) {
  const now = clump.vx * way.x + clump.vy * way.y;
  if (now >= speed) return;
  const more = (speed - now) * share(soon, dt);
  clump.vx += way.x * more;
  clump.vy += way.y * more;
}
function shake(clump: Clump, stir: number, clock: number) {
  if (clump.kind === 2 && stir > 0.6 && !clump.torn)
    clump.torn = { x: clump.x, y: clump.y, since: clock };
  clump.stir = Math.max(clump.stir, Math.min(1, stir));
}

/**
 * The waves of boats rock it, and now and then high ones wash it off a bank. How far they move it at a
 * moment is no way that it goes, and it is never moved ashore.
 */
export function rock(clump: Clump, heave: Heave | undefined, clock: number) {
  const { sways, flow } = clump;
  sways.x = heave?.east ?? 0;
  sways.y = heave?.south ?? 0;
  sways.size = heave?.size ?? 0;
  if (!heave) return;
  const over = sways.y * flow.x - sways.x * flow.y;
  const less = over - clamp(over, roomTo(clump, over));
  sways.x += flow.y * less;
  sways.y -= flow.x * less;
  shake(clump, ROCKS * heave.size, clock);
  const [high, often] = CAUGHT.waves;
  // One throw of the dice a second, however many frames that has.
  if (clump.caught && heave.size > high && own(clump, 17, [0, 1], Math.floor(clock)) < often)
    loosen(clump, clock);
}

/** How far something round lies in a hull, m, which is as round at its ends as it is broad; and the way out. */
function into(at: Spot, reach: number, { x, y, ahead, long, broad }: Hull) {
  const [dx, dy] = [at.x - x, at.y - y];
  const along = clamp(dx * ahead.x + dy * ahead.y, Math.max(0, long - broad));
  const [ex, ey] = [dx - ahead.x * along, dy - ahead.y * along];
  const apart = Math.hypot(ex, ey);
  const off = apart > 0.05 ? { x: ex / apart, y: ey / apart } : { x: -ahead.y, y: ahead.x };
  return { by: broad + reach - apart, off };
}
/** Whether there is no room for one of that size, for a boat lies there. */
export const taken = (at: Spot, size: number, hulls: readonly Hull[]) =>
  hulls.some((hull) => into(at, 0.45 * size, hull).by > 0);

/**
 * Which side of a boat it gives way to, -1 its left: the one it is on already, or if it would end up on
 * the bank there, across the bow to the other. `beside` is how far from its middle there is room.
 */
function sideOf(clump: Clump, { ahead }: Hull, across: number, beside: number): number {
  const side = Math.abs(across) > 0.15 ? Math.sign(across) : own(clump, 10) < 0.5 ? -1 : 1;
  // How much the banks are on either side of it, not ahead of it and behind.
  const banks = ahead.x * clump.flow.x + ahead.y * clump.flow.y;
  if (Math.abs(banks) < 0.5 || Math.abs(across) > 0.6 * beside) return side;
  const [here, there] = [roomTo(clump, side * banks), roomTo(clump, -side * banks)];
  return here < beside - Math.abs(across) && there > here ? -side : side;
}

/** Out of the way of a boat, or around one that lies still. */
function meet(clump: Clump, hull: Hull, clock: number, dt: number) {
  const { ahead, long, broad, speed } = hull;
  const [x, y] = [clump.x - hull.x, clump.y - hull.y];
  const reach = clump.size / 2;
  // How fast they come together: the river may carry it toward the boat, or along with it.
  const closing = Math.max(0.3, speed - (clump.vx * ahead.x + clump.vy * ahead.y));
  // It goes no faster than the boat comes, so a large one gives way from further off.
  const early =
    BOATS.ahead[0] +
    Math.max(closing * (BOATS.ahead[1] + BOATS.ahead[2] * reach), broad + reach + BOATS.room);
  const most = long + reach + Math.max(BOATS.wave, early);
  if (Math.abs(x) > most || Math.abs(y) > most) return;
  // How far ahead of its middle, and to its right.
  const along = x * ahead.x + y * ahead.y,
    across = y * ahead.x - x * ahead.y;
  const beside = broad + reach + BOATS.room;
  // Once it gives way to one side it keeps to it.
  if (clock - clump.gave > 1) clump.gives = sideOf(clump, hull, across, beside);
  const side = clump.gives;
  const out = { x: -ahead.y * side, y: ahead.x * side };
  if (speed > 0) {
    const clear = beside - across * side;
    const bow = along - long - reach;
    if (clear > 0 && along > -long && bow < early) {
      clump.gave = clock;
      const soon = Math.max(0.5, bow / closing);
      const by = Math.min(BOATS.shove[1], Math.max(BOATS.shove[0], clear / soon));
      push(clump, out, by, BOATS.soon, dt);
      shake(clump, 0.35 * by, clock);
    } else if (clear > -BOATS.wave && along < long && along > -long - reach - 3) {
      const wave = (1 + Math.min(0, clear) / BOATS.wave) * Math.min(1, speed / 2);
      push(clump, out, BOATS.waves * wave, 3, dt);
      shake(clump, 0.7 * wave, clock);
    }
    return;
  }
  const { by, off } = into(clump, reach * 0.9 + 0.2, hull);
  if (by <= 0) return;
  push(clump, off, Math.min(0.7, by), 8, dt);
  // Along it, whichever way is more down the river, or it would lie against it for good.
  const round = { x: -off.y, y: off.x };
  const down = round.x * clump.flow.x + round.y * clump.flow.y;
  const sign = Math.abs(down) > 0.1 ? Math.sign(down) : side;
  if (!clump.caught)
    push(clump, { x: round.x * sign, y: round.y * sign }, BOATS.slip * Math.min(1, 3 * by), 2, dt);
}

/** Those that touch part softly; the small one gives way to the large, and none waits behind another. */
export function part(clumps: readonly Clump[], dt: number) {
  for (let i = 1; i < clumps.length; i++)
    for (let j = 0; j < i; j++) {
      const [a, b] = [clumps[i]!, clumps[j]!];
      const [x, y] = [a.x - b.x, a.y - b.y];
      const room = ((a.size + b.size) / 2) * APART.room + 0.2;
      if (Math.abs(x) > room || Math.abs(y) > room) continue;
      const apart = Math.hypot(x, y);
      if (apart >= room) continue;
      const off = apart > 0.05 ? { x: x / apart, y: y / apart } : { x: 0, y: 1 };
      const speed = Math.min(APART.most, 0.8 * (room - apart));
      const [heavy, light] = [a.size * a.size, b.size * b.size];
      const gives = light / (heavy + light);
      // Whoever is behind goes by on the side with more water.
      const back = off.x * a.flow.x + off.y * a.flow.y < 0 ? a : b;
      const by = back.room[0] > back.room[1] ? -1 : 1;
      if (!back.caught)
        push(back, { x: -back.flow.y * by, y: back.flow.x * by }, 0.6 * speed, 2, dt);
      if (!a.caught) push(a, off, 2 * speed * gives, 5, dt);
      if (!b.caught) push(b, { x: -off.x, y: -off.y }, 2 * speed * (1 - gives), 5, dt);
    }
}

/** A click on the water sends those near it off. */
export function poked(clump: Clump, at: Spot, clock: number) {
  const [x, y] = [clump.x - at.x, clump.y - at.y];
  const apart = Math.hypot(x, y);
  const near = 1 - Math.max(0, apart - clump.size / 2) / POKE.reach;
  if (near <= 0) return;
  const off = apart > 0.05 ? { x: x / apart, y: y / apart } : { x: 1, y: 0 };
  // Up to that and no more, or a few quick clicks would throw it.
  push(clump, off, near * POKE.push, Infinity, 1);
  shake(clump, 0.35 + 0.65 * near, clock);
}
