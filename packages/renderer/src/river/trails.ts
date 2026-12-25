/**
 * Where each boat has been in the last minute or so (river/swell.ts), and how far the banks were from
 * there: that is all its waves go by. Whoever comes into the view under way has been going for a
 * while, so its trail is laid back up the river from where it is. Meters here are east and south.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { WAKE } from '../life/config';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import type { Heave, LngLat, WildScene } from '../wildlife/scene';
import type { Shore } from '../wildlife/shore';
import { SWELL, swellAt, swellSize, type Trains } from './swell';

export const TRAILS = {
  /** How often a boat leaves a mark, m, and how often on a trail that is laid back from it. */
  step: 1.5,
  back: 3,
  /** How far such a one goes back at most, m. */
  known: 150,
  /** How far off the banks are looked for, m: from further than that no wave gets there. */
  far: 60,
  /** How many times a frame may look for them. */
  looks: 14,
  /** One that has gone so far at once is another boat, m; and one that has gone no further lies still. */
  leap: 14,
  still: 0.02,
  /** How soon a boat's own speed is known, 0-1 a mark, and from how far off it the waves follow it. */
  learns: 0.35,
  holds: 0.18,
  /** As many boats leave waves, the ones with the highest first. */
  most: 24,
  /** How far what floats is moved by the highest waves, m, and the lowest that move it, 0-1. */
  heave: 0.55,
  lifts: 0.05,
} as const;

/** How high the waves of each are for its speed: a long narrow hull makes little of them. */
const HULLS: Readonly<Record<string, number>> = {
  rowboat: 0.8,
  baroto: 0.75,
  voyador: 0.7,
  sailboat: 0.8,
};

/** Where a boat was: how fast, which way it went, a step of one meter, and the banks to its left and right. */
export type Mark = {
  x: number;
  y: number;
  /** `WildScene.clock` then. */
  at: number;
  speed: number;
  east: number;
  south: number;
  room: [left: number, right: number];
  /** Whether its waves have reached them. */
  landed: [boolean, boolean];
};
export type Trail = {
  key: number;
  /** The oldest first; the last one is the boat itself. */
  marks: Mark[];
  /** How high its waves are for its speed, and from how far aside they start, m. */
  high: number;
  beam: number;
  /** How fast it goes, and how fast its waves say so. */
  pace: number;
  held: number;
  /** Until its trail has been laid back: how far that has got, m; undefined once it is. */
  behind: number | undefined;
  seen: number;
  /** When its waves were last heard at each bank. */
  heard: [number, number];
};
/** Its waves have come to a bank there, so high, 0-1. */
export type Landing = { key: number; x: number; y: number; size: number };

const boatsIn = (agents: readonly VisibleAgent[]) =>
  agents.filter(
    // The ropes and poles of a procession are boats too, and so are carabaos that bathe.
    ({ kind, line, vehicle, ahead, bathes }) =>
      kind === 'boat' && !line && vehicle && ahead && bathes === undefined,
  );

export class Trails {
  private readonly trails = new Map<number, Trail>();
  private origin: LngLat | undefined;
  private wide = 1;
  private clock: number | undefined;
  private looks = 0;
  /** What reached the banks in the last `update`. */
  landings: Landing[] = [];

  constructor(private readonly shore: Shore) {}

  get all(): Iterable<Trail> {
    return this.trails.values();
  }
  get size(): number {
    return this.trails.size;
  }
  clear() {
    this.trails.clear();
    this.landings = [];
    this.clock = undefined;
  }

  to([lng, lat]: LngLat): { x: number; y: number } {
    const { origin = [lng, lat], wide } = this;
    return { x: (lng - origin[0]) * wide, y: (origin[1] - lat) * METERS_PER_DEGREE };
  }
  from({ x, y }: { x: number; y: number }): LngLat {
    const { origin = [0, 0], wide } = this;
    return [origin[0] + x / wide, origin[1] - y / METERS_PER_DEGREE];
  }

  update({ clock, agents }: Pick<WildScene, 'clock' | 'agents'>) {
    this.landings = [];
    // Held for a while, or turned back: what was on the water then is gone.
    if (this.clock !== undefined && (clock < this.clock || clock - this.clock > 5)) this.clear();
    this.clock = clock;
    this.looks = TRAILS.looks;
    const again = new Map<number, number>();
    for (const boat of boatsIn(agents)) {
      const id = boat.inspectionId ?? boat.drawSeed;
      if (id === undefined) continue;
      if (!this.origin) {
        this.origin = [boat.lng, boat.lat];
        this.wide = METERS_PER_DEGREE * Math.cos((boat.lat * Math.PI) / 180);
      }
      // The boats that a procession's team rows share one, always in the same order.
      const nth = again.get(id) ?? 0;
      again.set(id, nth + 1);
      this.follow(id * 32 + nth, boat, clock);
    }
    for (const [key, trail] of this.trails) {
      if (trail.behind !== undefined) this.layBack(trail, clock);
      const { marks } = trail;
      let gone = 0;
      while (gone < marks.length && clock - marks[gone]!.at > SWELL.lasts) gone++;
      if (gone) marks.splice(0, gone);
      if (trail.seen !== clock && marks.length < 2) this.trails.delete(key);
      else this.land(trail, clock);
    }
    if (this.trails.size > TRAILS.most) {
      const least = [...this.trails.values()].sort((a, b) => a.held - b.held);
      for (const { key } of least.slice(0, this.trails.size - TRAILS.most)) this.trails.delete(key);
    }
  }

  private follow(key: number, boat: VisibleAgent, clock: number) {
    const { x, y } = this.to([boat.lng, boat.lat]);
    const next = this.to(boat.ahead!);
    const long = Math.hypot(next.x - x, next.y - y) || 1;
    let trail = this.trails.get(key);
    const last = trail?.marks.at(-1);
    if (last && Math.hypot(x - last.x, y - last.y) > TRAILS.leap) trail = undefined;
    // One that has lain still for so long that the water has forgotten it starts anew.
    if (!trail?.marks.length) {
      const { width } = VEHICLES[boat.vehicle!];
      // A wake says no more than that it is fast; a motorboat is faster still (life/vehicles.ts).
      const pace = (boat.wake ?? 0) * WAKE.fullSpeed;
      const under = pace > SWELL.slowest;
      trail = {
        key,
        marks: [],
        high: HULLS[boat.vehicle!] ?? 1,
        beam: width / 2,
        pace,
        held: pace,
        behind: under ? 0 : undefined,
        seen: clock,
        heard: [-Infinity, -Infinity],
      };
      const [east, south] = [(next.x - x) / long, (next.y - y) / long];
      const room = this.roomAt(x, y, east, south) ?? [TRAILS.far, TRAILS.far];
      trail.marks.push({ x, y, at: clock, speed: trail.held, east, south, room, landed: [false, false] }); // prettier-ignore
      this.trails.set(key, trail);
      return;
    }
    trail.seen = clock;
    const { marks } = trail;
    let head = marks.at(-1)!;
    // One that lies still leaves the water to what it has made of it.
    if (Math.hypot(x - head.x, y - head.y) < TRAILS.still) return;
    if (clock - head.at > 0.5) {
      // Under way again: nothing says how fast, but the wake it has.
      trail.pace = (boat.wake ?? 0) * WAKE.fullSpeed;
      trail.held = trail.pace;
      marks.push((head = { ...head, at: clock, speed: trail.held, landed: [false, false] }));
    }
    const before = marks.length > 1 ? marks.at(-2)! : undefined;
    const step = before ? Math.hypot(x - before.x, y - before.y) : 0;
    const starts = !before || before.at === head.at || clock - before.at > 10;
    if (starts || step >= TRAILS.step) {
      if (!starts) this.learn(trail, step / (clock - before.at));
      marks.push({ ...head, landed: [false, false] });
    }
    const now = marks.at(-1)!;
    const fresh = now !== head;
    now.x = x;
    now.y = y;
    now.at = clock;
    now.speed = trail.held;
    now.east = (next.x - x) / long;
    now.south = (next.y - y) / long;
    if (fresh) now.room = this.roomAt(x, y, now.east, now.south) ?? head.room;
  }
  /** Its own speed, once it is known; its waves go by that when it is another, not at every stroke. */
  private learn(trail: Trail, speed: number) {
    const first = !trail.pace;
    trail.pace += (speed - trail.pace) * (first ? 1 : TRAILS.learns);
    if (Math.abs(trail.pace - trail.held) <= TRAILS.holds * trail.held) return;
    trail.held = trail.pace;
    if (first) for (const mark of trail.marks) mark.speed ||= speed;
  }

  /** How far the water goes to the left and right of whoever goes that way: undefined ashore. */
  private roomAt(x: number, y: number, east: number, south: number): [number, number] | undefined {
    this.looks--;
    // To the right of the way: south of the east.
    const reach = this.shore.reach(this.from({ x, y }), [-south, -east], TRAILS.far);
    return reach && [-reach[0], reach[1]];
  }

  /** Where it came from, as far as that is on the river: between the banks as it is now. */
  private layBack(trail: Trail, clock: number) {
    const long = Math.min(TRAILS.known, trail.held * SWELL.lasts * 0.7);
    while (this.looks > 0) {
      const next = trail.marks[0]!;
      const { room, east, south } = next;
      const wide = room[0] + room[1];
      if (trail.behind! >= long || wide <= 0) return (trail.behind = undefined);
      const step = TRAILS.back;
      let [x, y] = [next.x - east * step, next.y - south * step];
      const there = this.roomAt(x, y, east, south);
      if (!there) return (trail.behind = undefined);
      const share = room[0] / wide;
      // As far between the banks there, which may be a little to its right.
      const right = Math.max(-1, Math.min(1, share * (there[0] + there[1]) - there[0]));
      x -= south * right;
      y += east * right;
      const [dx, dy] = [next.x - x, next.y - y];
      const went = Math.hypot(dx, dy);
      trail.behind! += went;
      trail.marks.unshift({
        x,
        y,
        at: next.at - went / trail.held,
        speed: trail.held,
        east: dx / went,
        south: dy / went,
        room: [there[0] + right, there[1] - right],
        // They got there before the visitor came.
        landed: [true, true],
      });
      if (clock - trail.marks[0]!.at > SWELL.lasts) return (trail.behind = undefined);
    }
    return undefined;
  }

  private land(trail: Trail, clock: number) {
    for (const mark of trail.marks) {
      const front = SWELL.cusp * mark.speed * (clock - mark.at);
      for (const side of [0, 1] as const) {
        if (mark.landed[side] || front < mark.room[side] - trail.beam) continue;
        mark.landed[side] = true;
        if (mark.room[side] >= TRAILS.far) continue;
        const { out } = swellAt({ aside: mark.room[side], room: mark.room[side], since: clock - mark.at, speed: mark.speed, length: 4 }, TRAINS); // prettier-ignore
        const right = side ? mark.room[1] : -mark.room[0];
        this.landings.push({
          key: trail.key * 2 + side,
          x: mark.x - mark.south * right,
          y: mark.y + mark.east * right,
          size: out * swellSize(mark.speed) * trail.high,
        });
      }
    }
  }

  /** What the waves do to whatever floats there, `apart` m from crest to crest as they are drawn. */
  heaveAt(at: LngLat, apart: (speed: number) => number): Heave | undefined {
    const { clock } = this;
    if (clock === undefined || !this.trails.size) return undefined;
    const { x, y } = this.to(at);
    let [east, south, size] = [0, 0, 0];
    for (const { marks, high, beam } of this.trails.values()) {
      let nearest = Infinity,
        found = -1,
        share = 0;
      for (let i = 0; i + 1 < marks.length; i++) {
        const [a, b] = [marks[i]!, marks[i + 1]!];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const long = dx * dx + dy * dy;
        if (!long) continue;
        const t = ((x - a.x) * dx + (y - a.y) * dy) / long;
        // Ahead of a boat its waves have not been yet.
        if (t < 0 ? i > 0 || t < -1 : t > 1) continue;
        const away = Math.abs((x - a.x) * dy - (y - a.y) * dx) / Math.sqrt(long);
        if (away >= nearest) continue;
        [nearest, found, share] = [away, i, Math.max(0, t)];
      }
      if (found < 0 || nearest > TRAILS.far) continue;
      const [a, b] = [marks[found]!, marks[found + 1]!];
      const mix = (from: number, to: number) => from + (to - from) * share;
      const right = (x - a.x) * -a.south + (y - a.y) * a.east;
      const side = right > 0 ? 1 : 0;
      const speed = mix(a.speed, b.speed);
      const room = mix(a.room[side], b.room[side]);
      const { out, outTurn, back, backTurn } = swellAt(
        {
          aside: Math.max(0, nearest - beam),
          room: Math.max(nearest, room) - beam,
          since: clock - mix(a.at, b.at),
          speed,
          length: apart(speed),
        },
        TRAINS,
      );
      const tall = high * swellSize(speed);
      size = Math.max(size, tall * out, tall * back);
      const sway = (height: number, turn: number, way: number) => {
        const by = TRAILS.heave * tall * height * Math.sin(2 * Math.PI * turn);
        const aside = way * (side ? 1 : -1) * SWELL.aside;
        east += by * (a.east * SWELL.along - a.south * aside);
        south += by * (a.south * SWELL.along + a.east * aside);
      };
      sway(out, outTurn, 1);
      sway(back, backTurn, -1);
    }
    return size > TRAILS.lifts ? { east, south, size: Math.min(1, size) } : undefined;
  }
}
const TRAINS: Trains = { out: 0, outTurn: 0, back: 0, backTurn: 0 };
