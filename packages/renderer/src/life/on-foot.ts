/**
 * How someone walks over open ground to a place and back to where they came from: a neighbor who
 * comes to a vendor (life/buyers.ts), or out with the garbage (life/outings.ts). `FreeGround` finds
 * them the way; here they follow it, round whoever is in it.
 */
import { steerGatherer, turnToward } from './gatherer-motion';
import { bodiesOverlap, type Body, type Point } from './occupancy';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from './people';
import type { PeddlerOwner } from './peddlers';
import type { Gatherer, Mover, TileLife, Walker } from './simulate';

export const ON_FOOT = {
  /** Someone held up looks for another way after so many s, and after twice as many squeezes past
   * whoever it is for a moment. */
  stuck: 1.5,
  push: 1.5,
} as const;

export type Guard = {
  (
    life: TileLife,
    person: Gatherer | Mover,
    before?: Gatherer | Mover,
    ignore?: object,
    reserve?: boolean,
    identity?: Gatherer | Mover,
  ): boolean;
  remove(owner: object): void;
};
/** What they ask of the world. Places are in meters of the tile, as peddlers' are. */
export type FootWorld = {
  /**
   * Whether someone could stand there: no wall, water, street or track, and in this tile. `side`:
   * how wide a space they need, m; `street`: whether they may be in the street too.
   */
  open(life: TileLife, at: Point, side?: number, street?: boolean): boolean;
  /** Parked vehicles and stalls, m, and for a vendor who calls people over, the other vendors. */
  fixed(life: TileLife, caller?: PeddlerOwner): Body[];
  /** Whether a mover is out; whoever isn't stands still and unseen. */
  out(life: TileLife, m: Mover): boolean;
  /** Whether the pointer holds someone. */
  held(owner: object): boolean;
  /** Whether a tile is on the map, only kept for later, or gone. */
  state(life: TileLife): 'here' | 'kept' | 'gone';
  /** Takes someone off the streets who is out of sight; false while they are to be seen. */
  dismiss(m: Mover): boolean;
};

export type Walk = {
  person: Gatherer;
  /** The corners of their way, m, and which of them they walk to. */
  path: Point[];
  next: number;
  /** The least they still had to walk to the next corner, m, and for how long that hasn't changed, s. */
  least: number;
  stuck: number;
  /** Seconds left to push past whoever is in the way. */
  pushes: number;
};
export const walkAlong = (path: Point[]) => ({ path, next: 1, least: Infinity });

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const scaled = ({ x, y }: Point, by: number): Point => ({ x: x * by, y: y * by });

/** Whether there is room for someone at a place, beside whatever is `taken`: for `FreeGround`. */
export function roomBeside(
  world: FootWorld,
  life: TileLife,
  taken: readonly Body[],
  side = 1,
  street = false,
) {
  return (p: Point) => {
    const body = { ...p, hx: 1, hy: 0, length: side, width: side };
    return (
      !taken.some((other) => bodiesOverlap(body, other, 0.05)) &&
      world.open(life, p, side + 0.05, street)
    );
  };
}

/** Someone who turns up at a place, m, on their way to another, and goes where they are led. */
export function newcomer(
  { perMeter }: TileLife,
  from: Point,
  to: Point,
  rank: number,
  walker: Walker,
): Gatherer {
  const { x, y } = scaled(from, perMeter),
    far = dist(from, to) || 1;
  return {
    ...{ place: 'bench', behavior: 'gather' },
    ...{ cx: x, cy: y, inner: 0, outer: 0, rx: 1, ry: 0, sign: 1 },
    ...{ x, y, tx: x, ty: y, speed: perMeter, pause: 0, walked: 0 },
    ...{ hx: (to.x - from.x) / far, hy: (to.y - from.y) / far },
    ...{ rank, walker },
  };
}
/** What someone out of a house looks like. */
export const anyone = (figure: Walker['figure'], rng: () => number): Walker => ({
  figure,
  shirt: SHIRT_PAINTS[Math.floor(rng() * SHIRT_PAINTS.length)]!,
  umbrella: rng(),
  canopy: UMBRELLA_PAINTS[Math.floor(rng() * UMBRELLA_PAINTS.length)]!,
  ...{ lateral: 0, back: 0, step: rng() < 0.5 ? 0 : 1 },
});

/** A step on the ground that is open to people, past everybody else. */
export function onOpenGround(life: TileLife, person: Gatherer, guard: Guard) {
  const legal = life.canIdle(person);
  return (before: Gatherer) => (!legal || life.canIdle(person)) && guard(life, person, before);
}

/** Where they stand, they turn to a place, m, by so much at most, rad, while they still `stand` well. */
export function turnTo(
  person: Gatherer,
  perMeter: number,
  at: Point,
  limit: number,
  stands: (before: Gatherer) => boolean,
) {
  const [dx, dy] = [at.x - person.x / perMeter, at.y - person.y / perMeter];
  if (person.hx * dx + person.hy * dy > 0.98 * Math.hypot(dx, dy)) return;
  const before = { ...person };
  turnToward(person, dx, dy, limit);
  if (!stands(before)) Object.assign(person, before);
}

/**
 * A step along their way, at `pace` m/s. `stands` says whether they may stand where they are by now,
 * instead of where they were; `another` looks for another way for them. Says whether they are
 * `there`, `squeezed` past someone, or can't get any nearer, right `beside` the place.
 */
export function walkOn(
  walk: Walk,
  perMeter: number,
  pace: number,
  dt: number,
  stands: (before: Gatherer) => boolean,
  another: () => void,
  hurried = true,
  /** For how long they wait for others to get out of their way, s. */
  patience: number = ON_FOOT.stuck,
): 'on' | 'there' | 'squeezed' | 'beside' {
  const { person, path } = walk;
  if (walk.next >= path.length) return 'there';
  const target = path[walk.next]!,
    last = walk.next === path.length - 1,
    here = scaled(person, 1 / perMeter),
    left = dist(here, target);
  if (left <= (last ? 0.15 : 0.5)) {
    // How long they have been held up goes on: some find a corner a step ahead again and again.
    walk.next++;
    walk.least = Infinity;
    return 'on';
  }
  // Only a good step nearer counts: someone who shuffles about is stuck.
  if (walk.least === Infinity) walk.least = left;
  if (left < walk.least - 0.3) {
    walk.least = left;
    walk.stuck = 0;
  } else walk.stuck += dt;
  // Another way, and then right past what is there, even if they still turn this way and that.
  if (walk.stuck > 2 * patience) {
    walk.pushes = ON_FOOT.push;
    walk.stuck = 0;
  } else if (walk.stuck > patience && walk.stuck - dt <= patience) {
    another();
    return 'on';
  }
  person.speed = pace * perMeter;
  const [ux, uy] = [(target.x - here.x) / left, (target.y - here.y) / left];
  // Round a corner they do not slow down as for a stop.
  const on = left + (last ? 0 : 1);
  person.tx = (here.x + ux * on) * perMeter;
  person.ty = (here.y + uy * on) * perMeter;
  const before = { ...person };
  const go = (hx: number, hy: number, move: number) => {
    const [x, y] = [before.x + hx * move, before.y + hy * move];
    Object.assign(person, { hx, hy, x, y, walked: before.walked + move / perMeter });
  };
  if (walk.pushes > 0) {
    walk.pushes -= dt;
    go(ux, uy, Math.min(left * perMeter, person.speed * dt));
    return 'squeezed';
  }
  const move = steerGatherer(person, dt, perMeter, hurried);
  const { hx, hy, pace: gait } = person;
  for (const turn of [0, 0.8, -0.8, 1.5, -1.5]) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    go(hx * c - hy * s, hx * s + hy * c, move);
    if (stands(before)) return 'on';
    Object.assign(person, before, { pace: gait });
  }
  person.pace = 0;
  return last && left < 1.5 && walk.stuck > Math.min(1, 1.5 * patience) ? 'beside' : 'on';
}
