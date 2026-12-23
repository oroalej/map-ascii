/**
 * How water hyacinths float (wildlife/hyacinths.ts): down the river, faster in the middle of it than
 * by its banks, each with a sway of its own; now and then one is caught at a bank and comes loose
 * again. What comes too close, a boat above all, pushes them aside, and they ease back into the
 * drift.
 */
import { sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { between } from '../touch/ink';
import type { Kind } from './hyacinth-look';
import { rightOf, type Course, type Spot, type Waters } from './hyacinth-waters';

export const DRIFT = {
  /** In the middle of the river, m/s, and the share of it right at a bank. */
  pace: [0.35, 0.6],
  slow: 0.45,
  /** How soon one goes with the water around it, and turns with the river, 1/s. */
  ease: 0.7,
  bends: 0.35,
  /** Back to its own way down the river, m/s from one bank to the other, and at most. */
  lane: [0.12, 0.05],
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
 * sight, and how hard a push frees one, m/s.
 */
export const CAUGHT = {
  tries: [70, 260],
  from: 7,
  speed: 0.13,
  stays: [20, 60],
  spin: [0.04, 0.09],
  share: 0.4,
  frees: 0.4,
} as const;
/**
 * A boat under way: how far ahead of its bow it moves them, in m and in s of its way; how much room
 * they get beside the hull, m; the least and the most speed they are shoved at, m/s; and how far its
 * wave reaches past that, m, and how hard it pushes, m/s. `full` is how fast one goes that has a
 * whole wake (life/config.ts `boatWake`), m/s.
 */
export const BOATS = {
  ahead: [1.5, 1.3],
  room: 0.5,
  shove: [0.5, 2.8],
  wave: 5,
  waves: 0.4,
  full: 3.2,
  /** Along one that lies still they slip at least so fast, m/s. */
  slip: 0.22,
} as const;
/** A click: how far it reaches, m, and how hard it pushes, m/s. */
export const POKE = { reach: 5, push: 1.3 } as const;
/** What a push leaves: how long the rocking takes to die down, s. */
const CALMS = 2.2;
/** How close two of them come, of what they measure, and how fast they part, m/s. */
const APART = { room: 0.92, most: 0.4 } as const;

export type Clump = Spot & {
  /** What it is, which never changes; `size` is how long it is, m, and `rank` how rare, 0-1. */
  id: number;
  seed: number;
  rank: number;
  size: number;
  kind: Kind;
  /** m/s, and which way the river goes here as it feels it, a step of one meter. */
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
  /** How much of it is there, 0-1; and whether it goes, for the river does. */
  grown: number;
  goes: boolean;
  /** Leaves that came off it: where, and since when. */
  torn: (Spot & { since: number }) | undefined;
};
/** A boat as they meet it: which way it heads, half its length and width, m, and its speed, m/s. */
export type Hull = Spot & { ahead: Spot; long: number; broad: number; speed: number };

type Range = readonly [number, number];
/** What a clump is like, always the same; `turn` for what it is like each time. */
export const own = ({ seed }: { seed: number }, tag: number, range: Range = [0, 1], turn = 0) =>
  between(range, sample(seed, turn, 420 + tag));
const clamp = (by: number, most: number) => Math.max(-most, Math.min(most, by));
const share = (soon: number, dt: number) => 1 - Math.exp(-soon * dt);

/** The boats among them, not the ropes and poles over the water. */
export function hullsIn(agents: readonly VisibleAgent[], waters: Waters): Hull[] {
  const hulls: Hull[] = [];
  for (const { kind, vehicle, line, lng, lat, ahead, wake = 0 } of agents) {
    if (kind !== 'boat' || line || !vehicle || vehicle === 'carabao') continue;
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
      speed: wake * BOATS.full,
    });
  }
  return hulls;
}

/** How fast it goes by itself where it is, down the river. */
function pace(clump: Clump): number {
  const [left, right] = clump.room;
  const off = (left - right) / Math.max(1, left + right);
  return own(clump, 0, DRIFT.pace) * (1 - (1 - DRIFT.slow) * off * off);
}
/** Going with the river from the start. */
export function launch(clump: Clump) {
  const speed = clump.caught ? 0 : pace(clump);
  [clump.vx, clump.vy] = [clump.flow.x * speed, clump.flow.y * speed];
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
    // It comes from where nothing was known, and all of it is ashore, where nobody sees it.
    for (let left = 0.9; left >= 0; left -= 0.1) {
      const at = rightOf(clump, course, -aside * (1 - left));
      if (waters.ground(at) !== 'water') continue;
      [clump.x, clump.y] = [at.x, at.y];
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

/** One step of its way. `hulls` are those of the boats near by. */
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
  let aside = clamp((clump.lane - off) * DRIFT.lane[0], DRIFT.lane[1]);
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

  // Nothing goes ashore, however hard it was pushed.
  let over = clump.vy * flow.x - clump.vx * flow.y;
  const shore = over < 0 ? room[0] : room[1];
  if (clump.wet && shore < reach * 0.7) {
    const less = over * share(9, dt);
    clump.vx += flow.y * less;
    clump.vy -= flow.x * less;
    over -= less;
  }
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
    if (clock < clump.until && !pushed) return 0;
    clump.caught = false;
    clump.lane = own(clump, 8, [-0.6, 0.6], Math.floor(clock));
    clump.until = clock + own(clump, 7, CAUGHT.tries, Math.floor(clock));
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

/** Brings its speed one way, a step of one meter, up to so many m/s. */
function push(clump: Clump, way: Spot, speed: number, soon: number, dt: number) {
  const now = clump.vx * way.x + clump.vy * way.y;
  if (now >= speed) return;
  const more = (speed - now) * share(soon, dt);
  clump.vx += way.x * more;
  clump.vy += way.y * more;
}
export function shake(clump: Clump, stir: number, clock: number) {
  if (clump.kind === 2 && stir > 0.6 && !clump.torn)
    clump.torn = { x: clump.x, y: clump.y, since: clock };
  clump.stir = Math.max(clump.stir, Math.min(1, stir));
}

/** Out of the way of a boat, or around one that lies still. */
function meet(clump: Clump, hull: Hull, clock: number, dt: number) {
  const { ahead, long, broad, speed } = hull;
  const [x, y] = [clump.x - hull.x, clump.y - hull.y];
  const reach = clump.size / 2;
  // A large one takes longer to give way.
  const early = BOATS.ahead[0] + (BOATS.ahead[1] + 0.25 * reach) * speed;
  const most = long + reach + BOATS.wave + early;
  if (Math.abs(x) > most || Math.abs(y) > most) return;
  // How far ahead of its middle, and to its right.
  const along = x * ahead.x + y * ahead.y,
    across = y * ahead.x - x * ahead.y;
  // To the side it is on already.
  const side = Math.abs(across) > 0.15 ? Math.sign(across) : own(clump, 10) < 0.5 ? -1 : 1;
  const out = { x: -ahead.y * side, y: ahead.x * side };
  if (speed > 0) {
    const clear = broad + reach + BOATS.room - Math.abs(across);
    const bow = along - long - reach;
    if (clear > 0 && along > -long && bow < early) {
      const soon = Math.max(0.25, bow / speed);
      push(clump, out, Math.min(BOATS.shove[1], Math.max(BOATS.shove[0], clear / soon)), 12, dt);
      shake(clump, 0.4 + 0.25 * speed, clock);
    } else if (clear > -BOATS.wave && along < long && along > -long - reach - 3) {
      const wave = (1 + Math.min(0, clear) / BOATS.wave) * Math.min(1, speed / 2);
      push(clump, out, BOATS.waves * wave, 3, dt);
      shake(clump, 0.7 * wave, clock);
    }
    return;
  }
  // The hull is as round at its ends as it is broad.
  const spine = clamp(along, Math.max(0, long - broad));
  const [ex, ey] = [x - ahead.x * spine, y - ahead.y * spine];
  const apart = Math.hypot(ex, ey);
  const into = broad + reach * 0.9 + 0.2 - apart;
  if (into <= 0) return;
  const off = apart > 0.05 ? { x: ex / apart, y: ey / apart } : out;
  push(clump, off, Math.min(0.7, into), 8, dt);
  // Along it, whichever way is more down the river, or it would lie against it for good.
  const round = { x: -off.y, y: off.x };
  const down = round.x * clump.flow.x + round.y * clump.flow.y;
  const sign = Math.abs(down) > 0.1 ? Math.sign(down) : side;
  if (!clump.caught)
    push(
      clump,
      { x: round.x * sign, y: round.y * sign },
      BOATS.slip * Math.min(1, 3 * into),
      2,
      dt,
    );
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
  clump.vx += off.x * near * POKE.push;
  clump.vy += off.y * near * POKE.push;
  shake(clump, 0.35 + 0.65 * near, clock);
}
