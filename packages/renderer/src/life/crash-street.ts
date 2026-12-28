/**
 * The piece of street where two vehicles bump (life/crash.ts), and how whoever takes part in it moves
 * there. Places are counted along the way the two drove, m from the middle of what is fenced off, and
 * to the right of the center line, so that they stay the same whichever tiles come and go.
 */
import { tileToLngLat } from '../raster/tile-space';
import { bendAt } from './lane-clearance';
import type { Point } from './occupancy';
import type { Mover, TileLife } from './simulate';
import type { CraftType } from './vehicles';

/** A place there; and with `turn`, radians clockwise from the way of the street, how something stands. */
export type Spot = { along: number; right: number };
export type Stand = Spot & { turn: number };

/** Its line in a tile, the way they drive, and how far along that way its middle is, m. */
export type StreetPlace = { life: TileLife; line: number; dir: 1 | -1; at: number };

/** How far it is known before and after its middle, m, and over how much of it its corners are rounded. */
const KNOWN = { before: 60, after: 70, rounds: 3 } as const;

export class CrashStreet {
  /** Points on the center line 1 m apart, m east and south of the middle. */
  private readonly points: Point[] = [];
  private readonly origin: readonly [number, number];
  private readonly degrees: readonly [lng: number, lat: number];

  constructor(public place: StreetPlace) {
    const { life } = place,
      { tile, perMeter } = life;
    const raw = (along: number) => this.onLine(along);
    const middle = raw(0),
      at = [middle.x, middle.y] as const;
    for (let i = -KNOWN.before; i <= KNOWN.after; i++) {
      let x = 0,
        y = 0;
      for (let by = -KNOWN.rounds; by <= KNOWN.rounds; by++) {
        const p = raw(i + by);
        x += p.x - at[0];
        y += p.y - at[1];
      }
      const count = (2 * KNOWN.rounds + 1) * perMeter;
      this.points.push({ x: x / count, y: y / count });
    }
    this.origin = tileToLngLat(tile, middle);
    const [east] = tileToLngLat(tile, { x: middle.x + perMeter, y: middle.y }),
      [, south] = tileToLngLat(tile, { x: middle.x, y: middle.y + perMeter });
    this.degrees = [east - this.origin[0], south - this.origin[1]];
  }
  /** A point of its line in tile units, straight on past either end. */
  private onLine(along: number) {
    const { life, line, dir, at } = this.place,
      { perMeter } = life;
    const length = life.lineLength(line),
      there = (at + along) * perMeter,
      on = Math.max(0, Math.min(length, there)),
      p = life.pointAt(line, dir === 1 ? on : length - on),
      over = (there - on) * dir;
    return { x: p.x + p.hx * over, y: p.y + p.hy * over };
  }

  /** The middle of the street there, m from its own middle, and the way it goes. */
  private center(along: number): Point & { hx: number; hy: number } {
    const last = this.points.length - 2,
      s = along + KNOWN.before,
      i = Math.max(0, Math.min(last, Math.floor(s))),
      [a, b] = [this.points[i]!, this.points[i + 1]!],
      [dx, dy] = [b.x - a.x, b.y - a.y],
      long = Math.hypot(dx, dy) || 1;
    // The way it goes changes from one to the next bit by bit, or whoever drives along would twitch.
    const [before, after] = [this.points[Math.max(0, i - 1)]!, this.points[Math.min(last + 1, i + 2)]!]; // prettier-ignore
    const u = s - i,
      hx = (b.x - before.x) * (1 - u) + (after.x - a.x) * u,
      hy = (b.y - before.y) * (1 - u) + (after.y - a.y) * u,
      way = Math.hypot(hx, hy) || 1;
    return {
      x: a.x + (dx / long) * u,
      y: a.y + (dy / long) * u,
      hx: hx / way,
      hy: hy / way,
    };
  }
  /** A place on the map, [lng, lat]. */
  at({ along, right }: Spot): [number, number] {
    const { x, y, hx, hy } = this.center(along);
    return this.lngLat(x - hy * right, y + hx * right);
  }
  private lngLat(x: number, y: number): [number, number] {
    return [this.origin[0] + x * this.degrees[0], this.origin[1] + y * this.degrees[1]];
  }
  /** Where something stands on the map, with a point 1 m ahead of it and one to its right. */
  pose({ along, right, turn }: Stand) {
    const { x, y, hx, hy } = this.center(along),
      [c, s] = [Math.cos(turn), Math.sin(turn)],
      [ax, ay] = [hx * c - hy * s, hy * c + hx * s],
      [px, py] = [x - hy * right, y + hx * right];
    const [lng, lat] = this.lngLat(px, py);
    return { lng, lat, ahead: this.lngLat(px + ax, py + ay), side: this.lngLat(px - ay, py + ax) };
  }
  /** The same place in the tile it was found in, m. */
  inTile(spot: Spot): Point {
    const { life } = this.place,
      { x, y, hx, hy } = this.center(spot.along),
      middle = this.onLine(0);
    return {
      x: middle.x / life.perMeter + x - hy * spot.right,
      y: middle.y / life.perMeter + y + hx * spot.right,
    };
  }
  /** Where the end is that goes ahead, of one that is so `long` and stands there, in that tile, m. */
  bumper({ along, right, turn }: Stand, long: number, way: 1 | -1 = 1): Point {
    const by = (way * long) / 2;
    return this.inTile({ along: along + by * Math.cos(turn), right: right + by * Math.sin(turn) });
  }
  /** Where on it a point in that tile is, in its units, and how a way there is turned. */
  of(p: Point & { hx: number; hy: number }): Stand {
    const { life } = this.place,
      middle = this.onLine(0);
    const [x, y] = [(p.x - middle.x) / life.perMeter, (p.y - middle.y) / life.perMeter];
    const { hx, hy } = this.center(0);
    let along = x * hx + y * hy;
    for (let i = 0; i < 3; i++) {
      const c = this.center(along);
      along += (x - c.x) * c.hx + (y - c.y) * c.hy;
    }
    const c = this.center(along);
    return {
      along,
      right: (y - c.y) * c.hx - (x - c.x) * c.hy,
      turn: Math.atan2(c.hx * p.hy - c.hy * p.hx, c.hx * p.hx + c.hy * p.hy),
    };
  }

  /** The street that way, as an exit (`Street.code`). */
  code(way: 1 | -1 = 1): number {
    const { line, dir } = this.place;
    return line * 2 + (dir * way === 1 ? 0 : 1);
  }
  /** Whether one drives along it the same way as they did, or against it, and how far on it is by its cursor, m. */
  along(m: Mover, way: 1 | -1 = 1): number | undefined {
    const { life, line, dir, at } = this.place;
    if (m.line !== line || m.dir !== dir * way) return;
    const along = life.alongLine(m);
    return (dir === 1 ? along : life.lineLength(line) - along) / life.perMeter - at;
  }
  /** How far right of the center line the lane of a kind of vehicle is there, round what stands in it with `round`. */
  lane(vehicle: CraftType, along: number, round = false, way: 1 | -1 = 1): number {
    const { life, line, dir: own, at } = this.place,
      dir = way === 1 ? own : own === 1 ? -1 : 1,
      there = way === 1 ? at + along : life.lineLength(line) / life.perMeter - at - along;
    const { lane, bend: under } = life.laneOn(vehicle, line, dir, 0.5);
    const bend = round && life.narrows ? life.narrows.bend(vehicle, line, dir, 0.5, under) : under;
    return way * (lane.base + (bend ? bendAt(bend, there) : 0));
  }
}

/**
 * How a vehicle gets from one place to another: its rear wheels go along a curve, and it faces the way
 * that curve does, forward as backward, or the other way round if it came from there.
 */
export type Path = { from: number; to: number; right(along: number): number };

/** How far ahead of its rear axle the middle of a vehicle is, by its length. */
const AXLE = 0.3;
const axleOf = (length: number) => length * AXLE;
export const rearOf = ({ along, right, turn }: Stand, length: number): Stand => ({
  along: along - Math.cos(turn) * axleOf(length),
  right: right - Math.sin(turn) * axleOf(length),
  turn,
});
const middleOf = ({ along, right, turn }: Stand, length: number): Stand => ({
  along: along + Math.cos(turn) * axleOf(length),
  right: right + Math.sin(turn) * axleOf(length),
  turn,
});

/** The curve from one place to another that begins and ends the way they face; both are of the rear axle. */
export function curve(a: Stand, b: Stand): Path {
  const long = b.along - a.along || 1e-6,
    [m, n] = [Math.tan(a.turn) * long, Math.tan(b.turn) * long];
  return {
    from: a.along,
    to: b.along,
    right(along) {
      const u = (along - a.along) / long,
        [u2, u3] = [u * u, u * u * u];
      // Straight on beyond both ends: whoever is there faces the way it does.
      if (u < 0) return a.right + Math.tan(a.turn) * (along - a.along);
      if (u > 1) return b.right + Math.tan(b.turn) * (along - b.along);
      return (
        (2 * u3 - 3 * u2 + 1) * a.right +
        (u3 - 2 * u2 + u) * m +
        (3 * u2 - 2 * u3) * b.right +
        (u3 - u2) * n
      );
    },
  };
}

export type Pace = {
  /** How fast at most, how fast it picks up and slows down, and how fast it still is at the end. */
  most: number;
  picksUp: number;
  slows: number;
  ends?: number;
  /** From there on, m, it goes no faster than that: round a tight bend. */
  bend?: { from: number; most: number };
};

/** One on its way along a path: call `step` until it is there. */
export class Drive {
  private at: number;
  private readonly way: 1 | -1;
  constructor(
    private readonly path: Path,
    private readonly pace: Pace,
    public speed = 0,
    /** Whether it faces against the way of the street. */
    private readonly against = false,
  ) {
    this.at = path.from;
    this.way = path.to >= path.from ? 1 : -1;
  }
  get left() {
    return Math.abs(this.path.to - this.at);
  }
  /** Whether it goes the way it faces. */
  get ahead(): 1 | -1 {
    return this.against ? (this.way === 1 ? -1 : 1) : this.way;
  }
  /** Goes on for `dt` s, but no farther than `room` m. Whether it is there. */
  step(dt: number, room = Infinity): boolean {
    const { most, picksUp, slows, ends = 0, bend } = this.pace;
    const stops = (left: number, end: number) =>
      Math.sqrt(end * end + 2 * slows * Math.max(0, left));
    this.speed = Math.min(
      this.speed + picksUp * dt,
      Math.max(most, this.speed - slows * dt),
      stops(this.left, ends),
      bend ? stops((bend.from - this.at) * this.way, bend.most) : Infinity,
      stops(room, 0),
    );
    const by = Math.min(this.left, Math.max(0, room), this.speed * dt);
    this.at += by * this.way;
    // The last bit would take forever.
    if (this.left > 0.01) return false;
    this.at = this.path.to;
    return true;
  }
  /** Where its middle is by now, for a vehicle so long, or once it has gone on for `more` m. */
  stand(length: number, more = 0): Stand {
    const { path } = this,
      at = this.at + more * this.way,
      by = 0.05;
    const slope = Math.atan2(path.right(at + by) - path.right(at - by), 2 * by),
      turn = slope + (this.against ? Math.PI : 0);
    return middleOf({ along: at, right: path.right(at), turn }, length);
  }
}

/** Of the two that bump, as seen from the side: where their ends are that will meet, m, and how fast, m/s. */
export type Pair = { front: number; rear: number; frontSpeed: number; rearSpeed: number };
export const BUMP = {
  /** How hard they brake, m/s²: the first in front of something, and the one behind it, as hard as it can. */
  brakes: 6.5,
  skids: 7.5,
  /** How fast the one behind still is, next to the one ahead, when they touch, m/s. */
  hits: 2.6,
  /** So much of that they part with again. */
  springs: 0.15,
  /** How late the driver behind may notice, s. */
  notices: [0.25, 2.6],
  /** In so small steps it is worked out, s. */
  fine: 1 / 240,
} as const;

/** What becomes of the pair over a moment, if the one behind has braked since `notices`, s. */
export class Bump {
  time = 0;
  /** When they touched, and how fast the one behind came, m/s. */
  touched?: number;
  hit = 0;
  /** Since when, and over how much of the street the one behind leaves its marks, m. */
  skidFrom?: number;
  constructor(
    readonly pair: Pair,
    readonly notices: number,
  ) {}
  /** Both stand by now. */
  get over() {
    const { frontSpeed, rearSpeed } = this.pair;
    return frontSpeed <= 0 && rearSpeed <= 0;
  }
  get skids() {
    return this.time >= this.notices && this.pair.rearSpeed > 0.3;
  }
  step(dt: number) {
    const { pair } = this,
      { brakes, skids, springs, fine } = BUMP;
    for (let left = dt; left > 1e-9; left -= fine) {
      const by = Math.min(left, fine);
      this.time += by;
      // Nobody has the brakes on in no time at all.
      const front = brakes * Math.min(1, this.time / 0.2),
        rear = this.time < this.notices ? 0 : skids * Math.min(1, (this.time - this.notices) / 0.1);
      pair.frontSpeed = Math.max(0, pair.frontSpeed - front * by);
      pair.rearSpeed = Math.max(0, pair.rearSpeed - rear * by);
      pair.front += pair.frontSpeed * by;
      pair.rear += pair.rearSpeed * by;
      if (this.skids) this.skidFrom ??= pair.rear;
      if (this.touched !== undefined || pair.rear < pair.front) continue;
      this.touched = this.time;
      this.hit = pair.rearSpeed - pair.frontSpeed;
      // They are about as heavy, and go on nearly as one.
      const both = (pair.rearSpeed + pair.frontSpeed) / 2;
      pair.frontSpeed = both + (springs * this.hit) / 2;
      pair.rearSpeed = both - (springs * this.hit) / 2;
      pair.rear = pair.front;
    }
  }
}

/** How late the driver behind has to notice for it to be just such a bump, and where they end up; if at all. */
export function bumpFor(pair: Pair): { notices: number; ends: number } | undefined {
  const { hits, notices } = BUMP;
  const tried = (late: number) => {
    const bump = new Bump({ ...pair }, late);
    while (!bump.over && bump.time < 12) bump.step(0.1);
    return bump;
  };
  let [low, high] = notices as readonly [number, number];
  if (tried(low).hit > hits + 1 || tried(high).hit < hits - 0.6) return;
  for (let i = 0; i < 9; i++) {
    const middle = (low + high) / 2;
    if (tried(middle).hit < hits) low = middle;
    else high = middle;
  }
  const { pair: after, touched } = tried(high);
  return touched === undefined ? undefined : { notices: high, ends: after.front };
}
