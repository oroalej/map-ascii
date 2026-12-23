/**
 * How the visitor moves as a person, a car or a bird, and how they meet what is in the way.
 *
 * A frame is worked out in parts of at most `PLAY.partS`, so a slow computer and a fast one get the
 * same moves. In one part nobody goes further than a fraction of their own size, so what they would
 * stand in at its end is all there is to meet: even a thin wall can't be jumped.
 *
 * Positive angles turn right (clockwise on the screen), as y points south.
 */
import { BIRD_SPECIES } from '../life/birds';
import { MAX_STEP_S } from '../life/config';
import {
  BODY_KIND,
  bodiesOverlap,
  overlapDepth,
  sweptBodyOverlap,
  type Body,
  type Point,
} from '../life/occupancy';
import { VEHICLES } from '../life/vehicles';
import {
  ON_FOOT_M,
  type Avatar,
  type PlayGround,
  type PlayKind,
  type PlaySteer,
  type PlayWorld,
} from './types';

/** Meters, seconds, m/s, m/s² and radians. */
export const PLAY = {
  /** The longest part of a frame that is worked out at once. */
  partS: 1 / 120,
  /** Steering shorter than this is a finger resting on the pad. */
  idle: 0.08,
  person: {
    size: ON_FOOT_M,
    walk: 3,
    run: 7,
    /** Stepping back, still facing ahead. */
    back: 1.5,
    accelerate: 22,
    /** How fast they turn, rad/s; and how fast they get to that and stop it, in shares of it per second. */
    turn: 2.6,
    turnIn: 4,
    turnBack: 10,
    /** The steepest they walk into a wall and still slide along it. */
    slide: 1.4,
    /** How far they step aside by themselves to get past a corner. */
    aside: 0.36,
  },
  car: {
    speed: 14,
    fast: 20,
    reverse: 4,
    /** The most it does off the street. */
    offStreet: 6,
    accelerate: 6,
    /**
     * How it slows down: by itself, for a tight turn, when it is too fast for where it is, and with
     * the brakes.
     */
    coast: 2.5,
    ease: 4.5,
    slow: 8,
    brake: 10,
    /** The turning circle's radius at a crawl; it grows by v² over `grip`. */
    radius: 4.8,
    grip: 12,
    /** Full lock takes this much of its speed. */
    cornering: 0.4,
    /** How fast the wheel turns in, and back to the middle, full locks per second. */
    wheelIn: 4,
    wheelBack: 6,
    /** From its middle back to the axle it turns about. */
    axle: 1.3,
    /** Those ahead: how it brakes for them, at the very most, and how far from them it stops. */
    yield: 7,
    yieldHard: 16,
    standoff: 1,
    /** The least room between it and anyone else; and what it leaves beside it on its way. */
    touch: 0.1,
    beside: 0.15,
    /** The steepest it meets a wall and still glides along it, and how fast that turns it, rad/s. */
    glide: 0.7,
    glideTurn: 2.5,
    glideDrag: 12,
    /** Between bodies that walked into it from both ends, it creeps out. */
    creep: 1,
    /** How long it is held behind someone before it makes room to pull out, and how much. */
    pullOutAfterS: 0.3,
    pullOut: 2,
    /** Its brake lights go on when it slows down more than this, m/s², and off below that. */
    lightOn: 5,
    lightOff: 3.5,
    /** Over how long that is measured: following someone, it slows down and speeds up a little. */
    lightS: 0.15,
  },
  /** A car that is told where to go instead of how (`by: 'aim'`). */
  autopilot: {
    /** How often it looks around. */
    everyS: 0.1,
    /** Pointing further aside than this asks for the next street there; less is still along its own. */
    corner: 0.7,
    /** Pointing further back than this is for the brakes and the reverse. */
    behind: 2,
    /** So near to where it turns to, or with the pad as near to straight on, that turn is over. */
    turned: 0.2,
    /** This far from where it began to turn, and hardly turned, it has missed the street there. */
    missed: 12,
    /**
     * Along a street it makes for its lane, this far ahead and as many seconds at its speed. It
     * looks for that on its right too, within so many meters, and where the street ends not much
     * further on, for one that leads aside.
     */
    laneM: 6,
    laneS: 0.8,
    right: 3,
    within: 8,
    ends: 8,
    /** The speed it takes a tight turn at. */
    turning: 4.5,
    /** The speed it goes on at to where it can turn. */
    seek: 7,
    /** Closer than this, it points where it should. */
    aligned: 0.35,
    /** With less room than this ahead, it stands. */
    room: 1.2,
    /** What it leaves between it and anyone beside its way. */
    beside: 0.3,
    /** Turning round without the room for it, it goes back and forth as long as that turns it this. */
    leg: 0.2,
    /** How far it turns to get past something. */
    swerve: 0.5,
    /** How long it stands before it backs out to turn, and to go around something. */
    turnAfterS: 0.3,
    aroundAfterS: 2.5,
    /** Told to go aside behind someone who stands, it waits this long before it turns round. */
    patienceS: 10,
    /** How far it backs out at once, at most, and how often in the same place to turn. */
    back: 6,
    tries: 3,
  },
  bird: {
    speed: 13,
    fast: 24,
    /** When it only turns. */
    gentle: 7,
    /** Without steering: a slow circle with this radius. */
    glide: 4.5,
    circle: 7,
    /** How long it takes to change its speed and its bank. */
    speedS: 0.45,
    bankS: 0.14,
    /** The tightest turn, rad/s. */
    turn: 1.6,
    /** How it brakes to land. */
    land: 26,
    /** This close to the city's bounds it turns along them. */
    edge: 12,
  },
  /** How far a car is taken to a lane, and anyone to open ground (`settle`). */
  settleM: 150,
} as const;

/** What an avatar carries from one step to the next that is nobody else's business. */
type Memory = {
  /** Which way someone on foot last got along a wall: to their right (1) or left (-1). */
  side: 1 | -1;
  /** Whether a car is told where to go, not how: a plan for one is none for the other. */
  aims: boolean;
  /** How a car slows down lately, m/s². */
  slowing: number;
  /** A bird's turn, rad/s, and the circle it flies while nobody steers. */
  turn: number;
  home: Point | undefined;
  /** Where an autopilot makes for, a unit vector, and how far to the right it was told to, rad. */
  goal: Point;
  asked: number;
  /**
   * That it is turning to there, and so keeps to it until it has turned: into the street that it
   * saw there, or round, as it can't go on.
   */
  turning: 'in' | 'round' | undefined;
  /** Where it began to turn in. */
  began: Point;
  /** Its plan: the wheel, whether only until it points the right way, and how fast. */
  wheel: number;
  toward: boolean;
  speed: number;
  /** Until it looks around again, s. */
  wait: number;
  /** How long it has stood with nowhere to go, s. */
  stuck: number;
  /** How long it has stood because of others, s; `Infinity` where it couldn't go on without them. */
  held: number;
  /** How far it still backs out, and has, m. */
  back: number;
  backed: number;
  /** Where it last backed out to go around something. */
  tried: Point | undefined;
  /** Where it last backed out to turn, facing where, where it should go, and how often. */
  turned: { at: Body; aim: Point; times: number } | undefined;
};
const memories = new WeakMap<Avatar, Memory>();
const newMemory = (): Memory => ({
  side: 1,
  aims: false,
  slowing: 0,
  turn: 0,
  home: undefined,
  goal: { x: 1, y: 0 },
  asked: Infinity,
  turning: undefined,
  began: { x: 0, y: 0 },
  wheel: 0,
  toward: true,
  speed: 0,
  wait: 0,
  stuck: 0,
  held: 0,
  back: 0,
  backed: 0,
  tried: undefined,
  turned: undefined,
});
function memoryOf(avatar: Avatar): Memory {
  let memory = memories.get(avatar);
  if (!memory) memories.set(avatar, (memory = newMemory()));
  return memory;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const approach = (v: number, to: number, by: number) =>
  v < to ? Math.min(to, v + by) : Math.max(to, v - by);
/** The angle from a heading to a way, the shorter way round; both of any length. */
const angleTo = (hx: number, hy: number, x: number, y: number) =>
  Math.atan2(hx * y - hy * x, hx * x + hy * y);
function turnBy(who: { hx: number; hy: number }, angle: number) {
  if (!angle) return;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const x = who.hx * cos - who.hy * sin,
    y = who.hx * sin + who.hy * cos;
  const length = Math.hypot(x, y);
  who.hx = x / length;
  who.hy = y / length;
}

/** What the controls ask for: to go on, less than 0 for back, and to turn to the right. */
const pedals = { gas: 0, turn: 0 };
/** Two keys at once are each held all the way, though together a pad's are no longer than 1. */
function press({ x, y }: PlaySteer) {
  const most = Math.max(Math.abs(x), Math.abs(y));
  const full = most ? Math.min(1, Math.hypot(x, y)) / most : 0;
  const { idle } = PLAY;
  pedals.gas = Math.abs(y) > idle ? y * full : 0;
  pedals.turn = Math.abs(x) > idle ? x * full : 0;
}
/** Turn the wheel, or whoever is on foot, more (`inward`) or less. */
function turnWheel(avatar: Avatar, to: number, inward: number, back: number, dt: number) {
  const more = Math.abs(to) > Math.abs(avatar.wheel) && to * avatar.wheel >= 0;
  avatar.wheel = approach(avatar.wheel, to, (more ? inward : back) * dt);
}

/** The avatar's body, or `out` as it. */
function shape(avatar: Avatar, out: Body): Body {
  const { kind } = avatar;
  out.x = avatar.x;
  out.y = avatar.y;
  if (kind === 'person') {
    // Square to the map whichever way they face, so that turning never puts a shoulder in a wall.
    out.hx = 1;
    out.hy = 0;
    out.length = out.width = PLAY.person.size;
    out.kind = BODY_KIND.human;
    return out;
  }
  out.hx = avatar.hx;
  out.hy = avatar.hy;
  if (kind === 'car') {
    out.length = VEHICLES.car.length;
    out.width = VEHICLES.car.width;
    out.kind = BODY_KIND.vehicle;
  } else {
    out.length = BIRD_SPECIES.egret.wingspan / 2;
    out.width = BIRD_SPECIES.egret.wingspan;
    out.kind = BODY_KIND.animal;
  }
  return out;
}
const newBody = (): Body => ({ x: 0, y: 0, hx: 1, hy: 0, length: 0, width: 0 });
export const bodyOf = (avatar: Avatar): Body => shape(avatar, newBody());

export function createAvatar(
  kind: PlayKind,
  { x, y, hx = 1, hy = 0 }: { x: number; y: number; hx?: number; hy?: number },
): Avatar {
  const length = Math.hypot(hx, hy);
  return {
    kind,
    x,
    y,
    hx: length ? hx / length : 1,
    hy: length ? hy / length : 0,
    speed: kind === 'bird' ? PLAY.bird.glide : 0,
    walked: 0,
    wheel: 0,
    braking: false,
    perched: false,
  };
}

// ---------------------------------------------------------------------------------------------
// What is in the way

/** What the one who moves has around them, for one step. */
type Room = {
  ground: PlayGround;
  bounds: PlayWorld['bounds'];
  /** Those near enough to meet, and the least space to keep from them, m. */
  near: Body[];
  gap: number;
  /** Whether they stand in something already, and the way out of it; (0, 0) when that is far. */
  buried: boolean;
  out: Point;
};

/** Whether going from one place to another gets them into a body, or deeper into it. */
const meets = (from: Body, to: Body, other: Body, gap: number) => {
  const depth = overlapDepth(to, other, gap);
  return depth > 0 && depth > overlapDepth(from, other, gap) + 1e-6;
};

/** Whether a move leaves the city, or goes further away from it. */
const leaves = ({ x0, y0, x1, y1 }: PlayWorld['bounds'], from: Point, to: Point) =>
  (to.x < x0 && to.x < from.x) ||
  (to.x > x1 && to.x > from.x) ||
  (to.y < y0 && to.y < from.y) ||
  (to.y > y1 && to.y > from.y);

const NEARBY_M = [0.1, 0.3, 0.6, 1.2];
const nearby = newBody();
/** See whether a body stands in something, and which way it would stand free soonest. */
function findWayOut(body: Body) {
  const { ground, out } = room;
  out.x = out.y = 0;
  room.buried = ground.blocked(body);
  if (!room.buried) return;
  Object.assign(nearby, body);
  for (const away of NEARBY_M) {
    for (let i = 0; i < 8; i++) {
      const x = Math.cos((i * Math.PI) / 4),
        y = Math.sin((i * Math.PI) / 4);
      nearby.x = body.x + x * away;
      nearby.y = body.y + y * away;
      if (ground.blocked(nearby)) continue;
      out.x += x;
      out.y += y;
    }
    const length = Math.hypot(out.x, out.y);
    if (length < 1e-6) continue;
    out.x /= length;
    out.y /= length;
    return;
  }
}

/** Whether a body may take a small step. Whoever is in something already may, if not deeper in. */
function mayStep(from: Body, to: Body): boolean {
  if (leaves(room.bounds, from, to)) return false;
  for (const other of room.near) if (meets(from, to, other, room.gap)) return false;
  if (!room.buried) return !room.ground.blocked(to);
  const dx = to.x - from.x,
    dy = to.y - from.y;
  // Straight along a wall is no deeper, give or take what the way out is measured by.
  return dx * room.out.x + dy * room.out.y >= -0.05 * Math.hypot(dx, dy);
}

// Scratch, for the moves of every frame: where they are now, and where they would be.
const here = newBody();
const there = newBody();
const room: Room = {
  ground: {
    ready: () => false,
    blocked: () => false,
    onStreet: () => false,
    nearestLane: () => undefined,
  },
  bounds: { x0: 0, y0: 0, x1: 0, y1: 0 },
  near: [],
  gap: 0,
  buried: false,
  out: { x: 0, y: 0 },
};

/** Look around an avatar, as far as `far` m from its body. */
function lookAround(avatar: Avatar, { ground, bounds, neighbors }: PlayWorld, far: number) {
  shape(avatar, here);
  room.ground = ground;
  room.bounds = bounds;
  room.gap = avatar.kind === 'car' ? PLAY.car.touch : 0;
  room.near.length = 0;
  for (const { kind, body } of neighbors) {
    // On foot one gets through between people and animals.
    if (avatar.kind === 'person' && kind !== 'vehicle') continue;
    const within = far + (body.length + body.width + here.length + here.width) / 2;
    const dx = body.x - here.x,
      dy = body.y - here.y;
    if (dx * dx + dy * dy < within * within) room.near.push(body);
  }
  findWayOut(here);
}

// ---------------------------------------------------------------------------------------------
// On foot

/** Take a step, if nothing is in the way. */
function walk(avatar: Avatar, x: number, y: number, far: number): boolean {
  shape(avatar, here);
  Object.assign(there, here);
  there.x += x * far;
  there.y += y * far;
  if (!mayStep(here, there)) return false;
  avatar.x = there.x;
  avatar.y = there.y;
  avatar.walked += far;
  if (room.buried) findWayOut(there);
  return true;
}

/** Go as much of a step as there is room for; what is left of it. */
function walkUpTo(avatar: Avatar, x: number, y: number, far: number): number {
  let left = far;
  for (let part = far / 2; part >= far / 8; part /= 2) if (walk(avatar, x, y, part)) left -= part;
  return left;
}

const SLIDES = 4;
/** Step along what is in the way, as near to a way as it goes; how far off it, or undefined. */
function slide(
  avatar: Avatar,
  memory: Memory,
  x: number,
  y: number,
  far: number,
): number | undefined {
  shape(avatar, here);
  Object.assign(there, here);
  const free = (angle: number) => {
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    there.x = here.x + (x * cos - y * sin) * far;
    there.y = here.y + (x * sin + y * cos) * far;
    return mayStep(here, there);
  };
  const part = PLAY.person.slide / SLIDES;
  // The way they already go first, or a wall that opens both ways would have them dither.
  const { side } = memory;
  for (let i = 1; i <= SLIDES; i++)
    for (const way of [side, -side] as (1 | -1)[]) {
      if (!free(way * i * part)) continue;
      let near = (i - 1) * part,
        off = i * part;
      for (let halving = 0; halving < 3; halving++) {
        const middle = (near + off) / 2;
        if (free(way * middle)) off = middle;
        else near = middle;
      }
      const cos = Math.cos(off),
        sin = Math.sin(way * off);
      walk(avatar, x * cos - y * sin, x * sin + y * cos, far);
      memory.side = way;
      return off;
    }
  return undefined;
}

const onTheWay = newBody();
/** Whether a straight way is free of walls and water. */
function freeWay(ground: PlayGround, from: Body, to: Point): boolean {
  // Nobody is as short as these steps, so not even a thin wall is missed between two of them.
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.4);
  Object.assign(onTheWay, from);
  for (let i = 1; i <= steps; i++) {
    onTheWay.x = from.x + ((to.x - from.x) * i) / steps;
    onTheWay.y = from.y + ((to.y - from.y) * i) / steps;
    if (ground.blocked(onTheWay)) return false;
  }
  return true;
}

/** Whether it is free of whoever is in their way, too. */
const openWay = (from: Body, to: Point) =>
  freeWay(room.ground, from, to) &&
  !room.near.some((other) => sweptBodyOverlap(from, to, other, room.gap));

/** How far aside, m to the right, the way ahead is open past a corner; 0 if it isn't. */
function pastCorner(avatar: Avatar, x: number, y: number): number {
  shape(avatar, here);
  const { aside, size } = PLAY.person;
  for (let off = aside / 3; off <= aside + 1e-9; off += aside / 3)
    for (const right of [off, -off]) {
      Object.assign(there, here);
      there.x -= y * right;
      there.y += x * right;
      if (!openWay(here, there)) continue;
      const on = { x: there.x + x * size, y: there.y + y * size };
      if (openWay(there, on)) return right;
    }
  return 0;
}

/** They turn only as they are told: what is in the way moves them aside, facing where they faced. */
function stepPerson(avatar: Avatar, memory: Memory, steer: PlaySteer, dt: number) {
  const { walk: walking, run, back, accelerate, turn, turnIn, turnBack } = PLAY.person;
  press(steer);
  const { gas } = pedals;
  turnWheel(avatar, pedals.turn, turnIn, turnBack, dt);
  turnBy(avatar, avatar.wheel * turn * dt);
  const { speed: before } = avatar;
  if (!gas && !before) return;
  const wish = gas * (gas < 0 ? back : steer.fast ? run : walking);
  const reach = (share: number) => approach(before, wish * share, accelerate * dt);
  const speed = reach(1);
  const on = ((before + speed) / 2) * dt,
    far = Math.abs(on);
  const x = on < 0 ? -avatar.hx : avatar.hx,
    y = on < 0 ? -avatar.hy : avatar.hy;
  avatar.speed = speed;
  if (walk(avatar, x, y, far)) return;
  const off = slide(avatar, memory, x, y, walkUpTo(avatar, x, y, far));
  if (off !== undefined) {
    avatar.speed = reach(Math.cos(off));
    return;
  }
  avatar.speed = 0;
  const aside = gas ? Math.sign(pastCorner(avatar, x, y)) : 0;
  const pace = reach(0.6);
  if (aside && walk(avatar, -y * aside, x * aside, Math.abs(pace) * dt)) avatar.speed = pace;
}

// ---------------------------------------------------------------------------------------------
// On wheels

/** Where a car is after `far` m (less than 0 in reverse), its back axle following its front. */
function drive(from: Body, far: number, curve: number, out: Body) {
  const { axle } = PLAY.car;
  const { x, y, hx, hy } = from;
  Object.assign(out, from);
  if (!curve) {
    out.x = x + hx * far;
    out.y = y + hy * far;
    return;
  }
  turnBy(out, (far * curve) / 2);
  const mx = out.hx,
    my = out.hy;
  turnBy(out, (far * curve) / 2);
  out.x = x + mx * far + (out.hx - hx) * axle;
  out.y = y + my * far + (out.hy - hy) * axle;
}
const radiusAt = (speed: number) => PLAY.car.radius + (speed * speed) / PLAY.car.grip;

const LOOK_M = 0.8;
const look = newBody();
/** How far a car gets on its way before it would meet someone, m, up to `range`. */
function roomAhead(way: 1 | -1, curve: number, range: number): number {
  if (!room.near.length) return Infinity;
  const clear = (far: number) => {
    drive(here, way * far, curve, look);
    for (const other of room.near) if (meets(here, look, other, PLAY.car.beside)) return false;
    return true;
  };
  for (let far = LOOK_M; far < range + LOOK_M; far += LOOK_M) {
    if (clear(far)) continue;
    let near = far - LOOK_M,
      met = far;
    // To a few millimeters, or it would brake in little jerks.
    for (let i = 0; i < 9; i++) {
      const middle = (near + met) / 2;
      if (clear(middle)) near = middle;
      else met = middle;
    }
    return near;
  }
  return Infinity;
}

function park(avatar: Avatar, at: Body) {
  avatar.walked += Math.hypot(at.x - avatar.x, at.y - avatar.y);
  avatar.x = at.x;
  avatar.y = at.y;
  avatar.hx = at.hx;
  avatar.hy = at.hy;
  if (room.buried) findWayOut(at);
}

/** Go on along a wall that the car meets at a shallow angle, turning along it. */
function glide(avatar: Avatar, far: number, dt: number): boolean {
  const { glide: steepest, glideTurn, glideDrag } = PLAY.car;
  const parts = 5;
  const attempt = (off: number, turn: number) => {
    Object.assign(there, here);
    turnBy(there, off);
    there.x += there.hx * far * Math.cos(off);
    there.y += there.hy * far * Math.cos(off);
    there.hx = here.hx;
    there.hy = here.hy;
    turnBy(there, turn);
    return mayStep(here, there);
  };
  for (let i = 1; i <= parts; i++)
    for (const side of [1, -1]) {
      const off = (side * steepest * i) / parts;
      const turn = clamp(off, -glideTurn * dt, glideTurn * dt);
      // Nearly along the wall, turning all of that would put its back in it.
      if (!attempt(off, turn) && !attempt(off, turn / 8) && !attempt(off, 0)) continue;
      park(avatar, there);
      avatar.speed = approach(avatar.speed, 0, glideDrag * Math.abs(Math.sin(off)) * dt);
      return true;
    }
  return false;
}

/** Go `far` m, or what the walls leave of it. */
function roll(avatar: Avatar, far: number, curve: number, dt: number) {
  const attempt = (length: number, bend: number, aside = 0) => {
    drive(here, length, bend, there);
    // Its back swings out in a turn, for which it needs a little room beside a wall.
    there.x -= there.hy * aside;
    there.y += there.hx * aside;
    if (!mayStep(here, there)) return false;
    park(avatar, there);
    return true;
  };
  shape(avatar, here);
  if (attempt(far, curve)) return;
  if (curve) {
    if (attempt(far, curve, Math.sign(curve) * Math.abs(far) * 0.3)) return;
    // Something beside it: it can't turn there, but it can go on.
    if (attempt(far, 0)) return;
  }
  if (glide(avatar, far, dt)) return;
  for (let part = far / 2, i = 0; i < 3; part /= 2, i++) if (attempt(part, 0)) break;
  avatar.speed = 0;
}

/** What a driver does: the wheel, the speed they want (less than 0 back) and how they slow down. */
const orders = { wheel: 0, speed: 0, slow: 0 };

/** Go on backing out, slowly to the end of it. */
function backUp(avatar: Avatar, memory: Memory, limit: number, dt: number) {
  const gone = Math.abs(avatar.speed) * dt;
  memory.backed += gone;
  memory.back = Math.max(0, memory.back - gone);
  orders.speed = -Math.min(PLAY.car.reverse, limit, 0.6 + 2 * memory.back);
}

/**
 * A car that has stopped behind someone is too close to them to get past. With the gas and the
 * wheel held it makes room by itself: it backs up a little, but only once, and only if nothing is
 * close behind it. True while it does.
 */
function makesRoom(avatar: Avatar, memory: Memory, limit: number, dt: number): boolean {
  const { radius, standoff, pullOut, pullOutAfterS } = PLAY.car;
  const held = !avatar.speed && (memory.back > 0 || !limitAhead(avatar, 1, avatar.wheel / radius));
  memory.stuck = held ? memory.stuck + dt : 0;
  if (memory.stuck >= pullOutAfterS) {
    shape(avatar, here);
    // It keeps its distance from whoever is behind it, too.
    const need = pullOut + standoff;
    const clear = !triedHere(memory) && followBack(here, 0, need) === need;
    if (clear) memory.tried = { x: here.x, y: here.y };
    memory.back = clear ? pullOut : 0;
    memory.stuck = 0;
  }
  if (!memory.back) return false;
  backUp(avatar, memory, limit, dt);
  return true;
}

/** The keys as pedals and a wheel. */
function byWheel(avatar: Avatar, memory: Memory, steer: PlaySteer, limit: number, dt: number) {
  const { speed, fast, reverse, coast, ease, slow, cornering } = PLAY.car;
  press(steer);
  const { gas } = pedals;
  orders.wheel = pedals.turn;
  if (gas <= 0 || !orders.wheel) dropPlan(memory);
  else if (makesRoom(avatar, memory, limit, dt)) {
    orders.wheel = 0;
    orders.slow = slow;
    return;
  }
  const top = (steer.fast ? fast : speed) * (1 - cornering * Math.abs(avatar.wheel));
  if (!gas) {
    orders.speed = 0;
    // Into a turn it slows down no less than with the gas on, or it would turn wider.
    orders.slow = avatar.speed > limit ? slow : avatar.wheel && avatar.speed > top ? ease : coast;
    return;
  }
  orders.speed = gas > 0 ? Math.min(top * gas, limit) : Math.max(reverse * gas, -limit);
  orders.slow = avatar.speed > limit ? slow : ease;
}

/** Between bodies that overlap it from both ends it could never move, so those don't count. */
function letOut(): boolean {
  if (!room.near.some((other) => bodiesOverlap(here, other, 0))) return false;
  for (const far of [0.15, -0.15]) {
    drive(here, far, 0, there);
    if (mayStep(here, there)) return false;
  }
  let kept = 0;
  for (const other of room.near) if (!bodiesOverlap(here, other, 0)) room.near[kept++] = other;
  room.near.length = kept;
  return true;
}

/** Room ahead for this frame, m, the way the car goes. */
const ahead = { way: 0, left: 0 };

/** The most it may do for those ahead of it, m/s. */
function limitAhead(avatar: Avatar, way: 1 | -1, curve: number): number {
  const { yield: slow, standoff } = PLAY.car;
  if (ahead.way !== way) {
    shape(avatar, here);
    const { speed } = avatar;
    ahead.way = way;
    ahead.left = roomAhead(way, curve, (speed * speed) / (2 * slow) + standoff + 2);
  }
  return Math.sqrt(2 * slow * Math.max(0, ahead.left - standoff));
}

/** The brake lights, for a driver who brakes or a car that slows down as if they did. */
function shine(avatar: Avatar, memory: Memory, braked: boolean, slowing: number, dt: number) {
  const { lightOn, lightOff, lightS } = PLAY.car;
  memory.slowing += (slowing - memory.slowing) * (1 - Math.exp(-dt / lightS));
  avatar.braking = braked || memory.slowing > (avatar.braking ? lightOff : lightOn);
}

function stepCar(avatar: Avatar, memory: Memory, dt: number) {
  const { accelerate, brake, wheelIn, wheelBack, yieldHard } = PLAY.car;
  const before = avatar.speed;
  turnWheel(avatar, orders.wheel, wheelIn, wheelBack, dt);
  const curve = avatar.wheel / radiusAt(before);

  let speed: number;
  let braked = false;
  if (before * orders.speed < 0) {
    // The brakes first, before it goes the other way.
    speed = approach(before, 0, brake * dt);
    braked = true;
  } else {
    const faster = Math.abs(orders.speed) > Math.abs(before);
    speed = approach(before, orders.speed, (faster ? accelerate : orders.slow) * dt);
  }
  if (speed) {
    const way = speed > 0 ? 1 : -1;
    const most = limitAhead(avatar, way, curve);
    if (Math.abs(speed) > most) {
      speed = way * Math.max(most, Math.abs(before) - yieldHard * dt) || 0;
      // Held, with the foot on the brake.
      braked ||= !most;
    }
  }
  shine(avatar, memory, braked, (Math.abs(before) - Math.abs(speed)) / dt, dt);

  avatar.speed = speed;
  const far = ((before + speed) / 2) * dt;
  if (!far) return;
  roll(avatar, far, curve, dt);
  ahead.left -= Math.abs(far);
}

// ---------------------------------------------------------------------------------------------
// A car that finds its own way

/** Where a car makes for (`goal`), and the angle to that from where it points. */
let aim: Point = { x: 1, y: 0 };
const offAim = ({ hx, hy }: Body) => angleTo(hx, hy, aim.x, aim.y);

/** A part of a way: an arc, or straight on where the curve is 0. */
type Leg = { curve: number; length: number };
const arc = (curve: number, angle: number): Leg => ({ curve, length: angle / Math.abs(curve) });

/** A way that the autopilot thinks of, and how it turns out. */
type Way = {
  wheel: number;
  /** It turns only until the car points where it should. */
  toward: boolean;
  /** How far it is free, m, and whether that is all of it. */
  free: number;
  whole: boolean;
  /** Whether it ends on a street. */
  street: boolean;
  /** How far it gets where it should, m. */
  gain: number;
  score: number;
};
const plan = newBody();
const next = newBody();

/** Whether a car on its way from one place could be at another. */
function mayBe(from: Body, at: Body): boolean {
  if (leaves(room.bounds, from, at)) return false;
  for (const other of room.near) if (meets(from, at, other, PLAY.autopilot.beside)) return false;
  // Inside a building the only plan is to get out of it.
  return room.buried || !room.ground.blocked(at);
}

/** Follow a way, and straight on from its end; `plan` gets to where it ends or meets something. */
function follow(from: Body, legs: readonly Leg[], length: number, back = false): number {
  Object.assign(plan, from);
  let far = 0;
  for (let i = 0; far < length; i++) {
    const { curve, length: long } = legs[i] ?? { curve: 0, length: Infinity };
    for (let left = Math.min(long, length - far); left > 1e-6;) {
      const part = Math.min(1, left);
      drive(plan, back ? -part : part, curve, next);
      if (!mayBe(from, next)) return far;
      Object.assign(plan, next);
      far += part;
      left -= part;
    }
    if (length - far < 1e-6) break;
  }
  return length;
}

/** How far back a car can go, m. */
const followBack = (from: Body, curve: number, length: number) =>
  follow(from, curve ? [{ curve, length }] : [], length, true);

/** The best way forward, seen from a place, at least `least` m long. */
function bestWay(from: Body, speed: number, kept: number, least = 8): Way {
  const { turning, behind, aligned, swerve, corner } = PLAY.autopilot;
  const signed = offAim(from);
  const side = signed < 0 ? -1 : 1,
    off = Math.abs(signed);
  const radius = radiusAt(clamp(speed, turning, 9));
  let length = least + (speed * speed) / (2 * PLAY.car.slow);
  if (off > 1) length = Math.max(length, radius * off + 4);

  const judge = (wheel: number, legs: readonly Leg[], toward: boolean): Way => {
    const free = follow(from, legs, length);
    const whole = free >= length;
    const street = room.ground.onStreet(plan);
    const gain = (plan.x - from.x) * aim.x + (plan.y - from.y) * aim.y;
    const score =
      plan.hx * aim.x +
      plan.hy * aim.y +
      clamp(gain / length, -1, 1) -
      (whole ? 0 : 0.3 + 0.8 * (1 - free / length)) +
      (street ? 2 : 0) -
      0.05 * Math.abs(wheel - kept);
    return { wheel, toward, free, whole, street, gain, score };
  };
  if (off < corner) {
    // Along a street it goes on bending as it does to there. It sees no further than the houses
    // at a bend, but as far as it takes to stop.
    const bend = judge(side, [{ curve: (side * 2 * Math.sin(off)) / length, length }], true);
    const seen = bend.free > length - least + 2 && room.ground.blocked(next);
    if (bend.street && (bend.whole || seen)) return bend;
  }
  let best = judge(side, [arc(side / radius, off)], true);
  // Most of the time the way is simply free. Along a street it may lead off it.
  if (best.whole && (best.street || !room.ground.onStreet(from))) return best;
  const consider = (way: Way) => {
    if (way.score > best.score) best = way;
  };
  const straight = judge(0, [], false);
  consider(straight);

  // What is left must lead past whatever is ahead.
  length = Math.max(length, Math.max(straight.free, best.free) + 8);
  const past = (wheel: number, legs: readonly Leg[]) => {
    const way = judge(wheel, legs, false);
    if (way.whole) consider(way);
  };
  if (off < aligned)
    for (const on of [2, 5])
      for (const way of [side, -side])
        for (const turn of [swerve, swerve / 2]) {
          const back = Math.max(0, way === side ? turn - off : turn + off);
          past(way, [arc(way / radius, turn), { curve: 0, length: on }, arc(-way / radius, back)]);
        }
  // Along a wall, or a bend of the street that leads a little away from where it should go.
  for (const turn of [swerve / 2, swerve, swerve * 1.5]) {
    if (off + turn > (off > aligned ? behind : swerve * 1.5 + 0.05)) continue;
    past(-side, [arc(-side / radius, turn)]);
    if (off < aligned) past(side, [arc(side / radius, off + turn)]);
  }
  return best;
}

/** Whether it would stand here with nobody else about, too. */
function endsHere(): boolean {
  const { near } = room;
  room.near = [];
  const { free } = bestWay(here, 0, 0);
  room.near = near;
  return free < PLAY.autopilot.room;
}

/** Whether a car is still about where it once was. */
const isAround = ({ x, y }: Point) => Math.hypot(x - here.x, y - here.y) < PLAY.autopilot.back;
/** Whether it has backed out here to go around something, and didn't get past. */
const triedHere = ({ tried }: Memory) => !!tried && isAround(tried);
/** How often it has backed out here to turn, standing as it does and with the same way to go. */
const timesTurnedHere = ({ turned }: Memory) =>
  turned &&
  isAround(turned.at) &&
  turned.at.hx * here.hx + turned.at.hy * here.hy > 0.97 &&
  turned.aim.x * aim.x + turned.aim.y * aim.y > 0.95
    ? turned.times
    : 0;

const from = newBody();
/** How far to back out to get around what is right ahead, m; 0 when that doesn't help. */
function backToGoAround(): number {
  const { back, room: least } = PLAY.autopilot;
  const free = followBack(here, 0, back);
  if (free < least) return 0;
  Object.assign(from, plan);
  const way = bestWay(from, 0, 0, free + 8);
  return way.whole && way.gain >= free + 2 ? free : 0;
}

/** Whether there is street so far ahead. */
const goesOn = (far: number) =>
  room.ground.onStreet({ x: here.x + aim.x * far, y: here.y + aim.y * far });

/** Not even that: on for a moment, as with the keys, along what it stands against. */
function onWithoutPlan(memory: Memory) {
  memory.toward = false;
  memory.speed = PLAY.autopilot.turning;
  memory.wait = 0.8;
}

/** Back out, so that the car turns to where it should go or at least gets out of where it is. */
function backOut(memory: Memory) {
  const { aligned, back, turning, leg, tries, ends } = PLAY.autopilot;
  const signed = offAim(here);
  const off = Math.abs(signed);
  memory.back = memory.backed = memory.wheel = 0;
  if (off < aligned) {
    if (memory.turning) {
      // That is as good as turned.
      memory.turning = undefined;
      return;
    }
    if (triedHere(memory)) return;
    memory.back = backToGoAround();
    memory.tried = { x: here.x, y: here.y };
    // At a dead end it would go along the wall there until it faced the way it came.
    if (!memory.back && goesOn(ends)) onWithoutPlan(memory);
    return;
  }
  // It did that here a few times, and it is here again: nothing opens up, so it stands.
  const times = timesTurnedHere(memory);
  if (times >= tries) return;
  memory.turned = { at: { ...here }, aim: { ...aim }, times: times + 1 };
  // In reverse the front goes the other way than the wheel.
  const side = signed > 0 ? -1 : 1;
  const curve = 1 / radiusAt(turning);
  const turns = followBack(here, side * curve, Math.min(back, off / curve));
  if (turns * curve >= leg) {
    memory.back = turns;
    memory.wheel = side;
    return;
  }
  for (const wheel of [0, side / 4, -side / 4, side / 2, -side / 2, -side]) {
    const free = followBack(here, wheel * curve, back);
    if (free < 0.5 || free < memory.back + 0.5) continue;
    memory.back = free;
    memory.wheel = wheel;
  }
  if (!memory.back) onWithoutPlan(memory);
}

/** On its way back: whether it goes on with that. */
function staysBacking(avatar: Avatar, memory: Memory, best: Way): boolean {
  const { everyS, aligned } = PLAY.autopilot;
  memory.stuck = Math.abs(avatar.speed) < 0.1 ? memory.stuck + everyS : 0;
  if (memory.stuck >= 0.5) return false;
  // To get around something it needs all of the way that it saw.
  return Math.abs(offAim(here)) < aligned || !best.whole || memory.backed < 1.5;
}

/** Look around, and decide on the way. */
function choose(avatar: Avatar, memory: Memory, top: number) {
  const { everyS, aligned, room: least, seek } = PLAY.autopilot;
  const { turnAfterS, aroundAfterS, patienceS } = PLAY.autopilot;
  const best = bestWay(here, Math.max(0, avatar.speed), memory.back ? 0 : memory.wheel);
  if (memory.back) {
    if (staysBacking(avatar, memory, best)) return;
    memory.back = memory.stuck = 0;
  }
  if (best.free >= least) {
    memory.stuck = memory.held = 0;
    memory.wheel = best.wheel;
    memory.toward = best.toward;
    const seen = best.whole
      ? Infinity
      : Math.sqrt(2 * PLAY.car.yield * Math.max(0, best.free - least / 2));
    // Where it can't turn yet, or the street ends, it goes on slowly to where it can.
    const worth = Math.max(seek, top * clamp((1.4 * best.gain) / best.free, 0, 1));
    const ends = !best.street && room.ground.onStreet(here);
    memory.speed = Math.min(seen, ends ? seek : worth);
    return;
  }
  memory.speed = 0;
  if (Math.abs(avatar.speed) > 0.1) return;
  memory.stuck += everyS;
  memory.held = endsHere() ? Infinity : memory.held + everyS;
  // Those in its way may well go on, and a wall won't.
  const waits = memory.held < patienceS || Math.abs(offAim(here)) < aligned;
  if (memory.stuck < (waits ? aroundAfterS : turnAfterS)) return;
  memory.stuck = 0;
  backOut(memory);
}

function dropPlan(memory: Memory) {
  memory.back = memory.wait = memory.stuck = memory.held = memory.wheel = 0;
  memory.tried = memory.turned = undefined;
  memory.asked = Infinity;
  memory.turning = undefined;
}

/** How far to the right it is to its lane ahead, rad, if the street goes on there. */
function offLane(speed: number): number | undefined {
  const { laneM, laneS, right, within, ends } = PLAY.autopilot;
  const { ground } = room;
  const { x, y, hx, hy } = here;
  const on = (laneM + laneS * speed) / 2;
  // Its own lane first, which from the wrong side of the street is the next one on the right. One
  // that leads aside is for a street with a corner, or that ends at another.
  for (const least of !ground.onStreet(here) || goesOn(on + ends) ? [0.4] : [0.4, -0.7])
    for (const aside of least > 0 ? [0, right] : [right, -right]) {
      const at = { x: x + aim.x * on - hy * aside, y: y + aim.y * on + hx * aside };
      const lane = ground.nearestLane(at, within);
      if (!lane || hx * lane.hx + hy * lane.hy < least) continue;
      at.x = lane.x + lane.hx * on;
      at.y = lane.y + lane.hy * on;
      if (ground.onStreet(at)) return angleTo(hx, hy, at.x - x, at.y - y);
    }
  return undefined;
}

const head = { hx: 1, hy: 0 };
/** Make for what is so far to the right of where the car points, rad. */
function aimAside(angle: number) {
  head.hx = here.hx;
  head.hy = here.hy;
  turnBy(head, angle);
  aim.x = head.hx;
  aim.y = head.hy;
}

/** Whether it is past the street that it was turning into, as someone was in its way. */
const missed = ({ turning, began }: Memory) =>
  turning === 'in' &&
  Math.hypot(here.x - began.x, here.y - began.y) > PLAY.autopilot.missed &&
  Math.abs(offAim(here)) > PLAY.autopilot.corner;

/** Decide where to make for, told how far to the right of where the car points that is, rad. */
function setGoal(avatar: Avatar, memory: Memory, asked: number) {
  const { corner, turned, patienceS } = PLAY.autopilot;
  const speed = Math.max(0, avatar.speed);
  const { turning, asked: before } = memory;
  const onItsWay = turning && Math.abs(offAim(here)) > turned;
  // The pad may ease off on the way, as long as it still points to that side.
  if (onItsWay && asked * Math.sign(before) > turned && !missed(memory)) return;
  memory.asked = asked;
  memory.turning = undefined;
  // Straight on is where it points now, and stays that way past whatever it goes around.
  if (onItsWay || before === Infinity) aimAside(0);
  const lane = offLane(speed);
  const along = lane !== undefined || room.ground.onStreet(here);
  if (Math.abs(asked) > corner) {
    const { x, y } = aim;
    aimAside(asked);
    const { toward, whole, street } = bestWay(here, speed, memory.wheel);
    // It turns where a street leads there, and where it can't go on. Else it goes on until it can.
    const opens = toward && whole && (street || !along);
    if (memory.held >= patienceS) memory.turning = 'round';
    else if (opens && along) {
      memory.turning = 'in';
      memory.began = { x: here.x, y: here.y };
    }
    if (opens || memory.turning) return;
    aim.x = x;
    aim.y = y;
  }
  if (lane !== undefined) aimAside(lane);
  else if (!along && Math.abs(asked) < corner && (asked || before)) aimAside(asked);
}

/** Go where the pad points, seen from the car: up is on ahead. */
function byAim(avatar: Avatar, memory: Memory, steer: PlaySteer, limit: number, dt: number) {
  const { speed, fast, coast, slow } = PLAY.car;
  const { everyS, turning, behind, corner, seek } = PLAY.autopilot;
  const push = Math.hypot(steer.x, steer.y);
  if (push <= PLAY.idle) {
    dropPlan(memory);
    orders.wheel = orders.speed = 0;
    orders.slow = avatar.speed > limit ? slow : coast;
    return;
  }
  const asked = Math.atan2(steer.x, steer.y);
  if (Math.abs(asked) > behind) {
    byWheel(avatar, memory, steer, limit, dt);
    return;
  }
  aim = memory.goal;
  let top = Math.min(limit, Math.min(push, 1) * (steer.fast ? fast : speed));
  if (Math.abs(asked) > corner && !memory.turning) top = Math.min(top, seek);
  memory.wait -= dt;
  if (memory.wait <= 0) {
    memory.wait = Math.max(0, memory.wait + everyS);
    shape(avatar, here);
    setGoal(avatar, memory, asked);
    choose(avatar, memory, top);
  }
  orders.slow = slow;
  orders.wheel = memory.wheel;
  if (memory.back) {
    backUp(avatar, memory, limit, dt);
    if (!memory.back) memory.wait = 0;
    return;
  }
  const off = angleTo(avatar.hx, avatar.hy, aim.x, aim.y);
  // The nearer it is, the less it turns.
  if (memory.toward)
    orders.wheel *= Math.min(1, Math.abs(1.6 * off) / (Math.abs(memory.wheel) || 1));
  const inTurn = turning + Math.max(0, top - turning) * (1 - Math.abs(orders.wheel));
  orders.speed = Math.min(top, memory.speed, inTurn);
}

// ---------------------------------------------------------------------------------------------
// In the air

/** The turn a bird wants, or near the city's bounds the one next to it that keeps it inside, rad/s. */
function withinBounds(
  bird: Avatar,
  memory: Memory,
  want: number,
  { x0, y0, x1, y1 }: PlayWorld['bounds'],
): number {
  const { edge } = PLAY.bird;
  // The way out.
  const x = +(bird.x > x1 - edge) - +(bird.x < x0 + edge),
    y = +(bird.y > y1 - edge) - +(bird.y < y0 + edge);
  if (!x && !y) return want;
  const off = angleTo(x, y, bird.hx, bird.hy);
  // Less than 0 while it leads out; in a corner only the way back leads out of neither side.
  const spare = (Math.abs(off) - (x && y ? 0.75 : 0.5) * Math.PI) * 2.6;
  return off < 0 || (!off && memory.turn < 0) ? Math.min(want, spare) : Math.max(want, -spare);
}

/** Between two bounds, but not closer to them than `inset`, if there is room for that. */
const inside = (v: number, lo: number, hi: number, inset: number) =>
  hi - lo > 2 * inset ? clamp(v, lo + inset, hi - inset) : (lo + hi) / 2;

/** Where a bird that nobody steers makes its circle: right where its way takes it. */
function homeOf(bird: Avatar, side: number, { x0, y0, x1, y1 }: PlayWorld['bounds']): Point {
  const { glide, circle, speedS } = PLAY.bird;
  const on = Math.max(0, bird.speed - glide) * speedS;
  return {
    x: inside(bird.x + bird.hx * on - bird.hy * side * circle, x0, x1, circle),
    y: inside(bird.y + bird.hy * on + bird.hx * side * circle, y0, y1, circle),
  };
}

/** The middle of the circle that a bird flies while nobody steers it. */
export const circleOf = (avatar: Avatar): Point | undefined => memories.get(avatar)?.home;

/** The turn that takes it around its circle, rad/s; it keeps to the side it was banking to. */
function circling(bird: Avatar, memory: Memory, bounds: PlayWorld['bounds']): number {
  const { circle } = PLAY.bird;
  const side = memory.turn < 0 ? -1 : 1;
  const home = (memory.home ??= homeOf(bird, side, bounds));
  const dx = bird.x - home.x,
    dy = bird.y - home.y;
  const away = Math.hypot(dx, dy);
  if (!away) return (side * bird.speed) / circle;
  const inward = clamp((away - circle) / circle, -1, 1);
  const cos = Math.cos(inward) * side,
    sin = Math.sin(inward);
  const off = angleTo(
    bird.hx,
    bird.hy,
    (-dy * cos - dx * sin) / away,
    (dx * cos - dy * sin) / away,
  );
  return off * 1.5 + (side * bird.speed) / circle;
}

function stepBird(bird: Avatar, memory: Memory, steer: PlaySteer, world: PlayWorld, dt: number) {
  const { speed, fast, gentle, glide, speedS, bankS, turn, land } = PLAY.bird;
  const { bounds } = world;
  press(steer);
  const { gas } = pedals;
  const asked = gas || pedals.turn;
  if (asked && bird.perched) takeOff(bird);
  const before = bird.speed;
  if (bird.perched) {
    bird.speed = approach(before, 0, land * dt);
    memory.turn = 0;
    memory.home = undefined;
  } else {
    let want: number,
      top: number = glide;
    if (asked) {
      memory.home = undefined;
      if (gas >= 0) top = Math.max(gentle, gas * (steer.fast ? fast : speed));
      want = withinBounds(bird, memory, pedals.turn * turn, bounds);
    } else want = circling(bird, memory, bounds);
    memory.turn += (clamp(want, -turn, turn) - memory.turn) * (1 - Math.exp(-dt / bankS));
    bird.speed += (top - before) * (1 - Math.exp(-dt / speedS));
    turnBy(bird, memory.turn * dt);
  }
  const far = ((before + bird.speed) / 2) * dt;
  bird.x = clamp(bird.x + bird.hx * far, bounds.x0, bounds.x1);
  bird.y = clamp(bird.y + bird.hy * far, bounds.y0, bounds.y1);
  bird.walked += far;
}

/**
 * A bird sits down wherever it is. It takes a moment to come to a stop: its wings fold when its
 * speed is 0. Steering makes it take off by itself.
 */
export function perch(avatar: Avatar): void {
  if (avatar.kind === 'bird') avatar.perched = true;
}

export function takeOff(avatar: Avatar): void {
  if (!avatar.perched) return;
  avatar.perched = false;
  avatar.speed = Math.max(avatar.speed, PLAY.bird.glide / 2);
}

// ---------------------------------------------------------------------------------------------

/** Move someone on by `dt` seconds. They do nothing while they stand and nobody steers. */
export function stepAvatar(avatar: Avatar, steer: PlaySteer, world: PlayWorld, dt: number): void {
  const time = clamp(dt, 0, MAX_STEP_S);
  if (!time) return;
  const parts = Math.max(1, Math.ceil(time / PLAY.partS - 1e-6));
  const part = time / parts;
  const { kind } = avatar;
  const memory = memoryOf(avatar);
  if (kind === 'bird') {
    for (let i = 0; i < parts; i++) stepBird(avatar, memory, steer, world, part);
    return;
  }
  const still = !avatar.speed && Math.hypot(steer.x, steer.y) <= PLAY.idle;
  if (kind === 'person') {
    if (still && !avatar.wheel) return;
    lookAround(avatar, world, PLAY.person.run * MAX_STEP_S + PLAY.person.size);
    for (let i = 0; i < parts; i++) stepPerson(avatar, memory, steer, part);
    return;
  }
  const aims = steer.by === 'aim';
  if (still || aims !== memory.aims) dropPlan(memory);
  memory.aims = aims;
  if (still && !avatar.wheel && !avatar.braking) return;
  const { speed: v } = avatar;
  // As far as it might go before it can stop; the autopilot plans a little further.
  lookAround(avatar, world, (v * v) / (2 * PLAY.car.yield) + (aims ? 14 : 5));
  let limit: number = world.ground.onStreet(avatar) ? Infinity : PLAY.car.offStreet;
  if (letOut()) limit = PLAY.car.creep;
  ahead.way = 0;
  for (let i = 0; i < parts; i++) {
    if (aims) byAim(avatar, memory, steer, limit, part);
    else byWheel(avatar, memory, steer, limit, part);
    stepCar(avatar, memory, part);
  }
}

// ---------------------------------------------------------------------------------------------
// A place to be

/** Whether they stand free of walls and water, inside the city. A bird always does. */
export function isFree(avatar: Avatar, { ground, bounds }: PlayWorld): boolean {
  if (avatar.kind === 'bird') return true;
  const { x, y } = avatar;
  const { x0, y0, x1, y1 } = bounds;
  return x >= x0 && x <= x1 && y >= y0 && y <= y1 && !ground.blocked(shape(avatar, here));
}

/** Free, and with nobody there; `here` is their body then. */
const hasRoom = (avatar: Avatar, world: PlayWorld) =>
  isFree(avatar, world) &&
  !world.neighbors.some(({ body }) => bodiesOverlap(here, body, PLAY.car.touch));

/** Whether there is a way on from here, and not only a gap between houses. */
function isOpen(avatar: Avatar, { ground }: PlayWorld): boolean {
  shape(avatar, here);
  for (let i = 0; i < 8; i++) {
    const x = Math.cos((i * Math.PI) / 4),
      y = Math.sin((i * Math.PI) / 4);
    if (freeWay(ground, here, { x: here.x + x * 5, y: here.y + y * 5 })) return true;
  }
  return false;
}

/** Put them on the nearest open ground around them; false when there is none. */
function toOpenGround(avatar: Avatar, world: PlayWorld): boolean {
  const { x, y, hx, hy } = avatar;
  // A person is as wide whichever way they face.
  const headings = avatar.kind === 'car' ? 4 : 1;
  let fallback: { x: number; y: number; hx: number; hy: number } | undefined;
  for (let away = 0; away <= PLAY.settleM; away += Math.max(0.5, away * 0.12)) {
    const around = away ? clamp(Math.ceil(away * 4), 8, 32) : 1;
    for (let i = 0; i < around; i++) {
      const angle = (i / around) * 2 * Math.PI;
      avatar.x = x + Math.cos(angle) * away;
      avatar.y = y + Math.sin(angle) * away;
      avatar.hx = hx;
      avatar.hy = hy;
      for (let turn = 0; turn < headings; turn++) {
        if (turn) turnBy(avatar, Math.PI / headings);
        if (!hasRoom(avatar, world)) continue;
        if (isOpen(avatar, world)) return true;
        fallback ??= { x: avatar.x, y: avatar.y, hx: avatar.hx, hy: avatar.hy };
      }
    }
  }
  Object.assign(avatar, fallback ?? { x, y, hx, hy });
  return fallback !== undefined;
}

/** Put a car in the nearest lane that has room for it; false when there is none. */
function toLane(avatar: Avatar, world: PlayWorld): boolean {
  const { x, y, hx, hy } = avatar;
  // Someone may stand in the nearest one: then the lanes near places around it.
  for (const away of [0, 7, 14, 28])
    for (let i = 0; i < (away ? 8 : 1); i++) {
      const at = {
        x: x + Math.cos((i * Math.PI) / 4) * away,
        y: y + Math.sin((i * Math.PI) / 4) * away,
      };
      const lane = world.ground.nearestLane(at, PLAY.settleM);
      if (!lane) continue;
      Object.assign(avatar, { x: lane.x, y: lane.y, hx: lane.hx, hy: lane.hy });
      if (hasRoom(avatar, world)) return true;
    }
  Object.assign(avatar, { x, y, hx, hy });
  return false;
}

/**
 * Put someone where they can be: a person on the nearest open ground, a car in the nearest lane and
 * facing along it, or else on open ground. A person who already stands in the open stays there. So
 * does everyone when there is no such place: they can still walk or drive out.
 */
export function settle(avatar: Avatar, world: PlayWorld): void {
  const { kind } = avatar;
  if (kind === 'bird') return;
  const { x0, y0, x1, y1 } = world.bounds;
  avatar.x = clamp(avatar.x, x0, x1);
  avatar.y = clamp(avatar.y, y0, y1);
  avatar.speed = avatar.wheel = 0;
  avatar.braking = false;
  memories.delete(avatar);
  if (kind === 'person' || !toLane(avatar, world)) toOpenGround(avatar, world);
}
