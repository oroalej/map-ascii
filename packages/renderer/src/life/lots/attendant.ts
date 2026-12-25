/**
 * Who waves the cars about at the lot of a mall (SPEC.md §4 "Parking lots"): in a bright vest and a
 * cap by the busiest aisle, over to a car that turns in or backs out, beside its tail and never in its
 * way, and back again. The city says when, if at all.
 */
import { DEFAULT_ROAD_WIDTH_M } from '../config';
import type { Point } from '../occupancy';
import { walkFlap, type PersonPose } from '../people';
import { takesIt } from '../pokes';
import { drawSeedOf, hashString, random } from '../random';
import type { VisibleAgent } from '../simulate';
import type { TapReply } from '../tap';
import { Paint } from '../vehicles';
import { endangers, fits, lengthOf, Stroll, touches, type About } from './afoot';
import type { LotBubbles } from './bubbles';
import type { Bay, Lot, LotDeed, TileLife } from './types';
import { bayOf, Ground, type LotGround } from './ways';

export const ATTENDANT = {
  /** A lot with fewer bays than this needs nobody. */
  bays: 8,
  /** From how far they come to a car, m, and by how long a way; how near they go, and what they
   * keep from its body. */
  comes: 25,
  way: 34,
  near: 6,
  keeps: 2,
  /** How far along the aisle from the car's bay they may stand, m. */
  spots: [3.4, 4.4, 5.6, 7],
  /** Closer to it along the aisle than this they are in its way, m. */
  before: 2.6,
  /** Within the edge of the aisle, m, where cars that pass have room; and off it. */
  inside: 0.2,
  off: 0.6,
  /** Rather so many m from the middle of the aisle than right before a bay. */
  clear: 14,
  /** How fast they go over and back, m/s, and how long they stay after, s. */
  pace: { over: 2.2, back: 1.2 },
  stays: 1.4,
  /** They look again for where to stand after so long, s. */
  again: 0.8,
  /** How often they say so while there is no room, s, and to cars no farther off than this, m. */
  full: [24, 55],
  heard: 45,
  /** In how many of the cars that back up they call out. */
  calls: 0.5,
  /** The arm stays up for so long as they step aside, s. */
  waved: 0.3,
  waves: 2.5,
} as const;

export const ATTENDANT_LABEL = 'Parking attendant (simulated)';

/** What a step tells them. */
export type Shift = {
  full: boolean;
  minutes: number | undefined;
  clock: number;
  bubbles: LotBubbles;
};
type Job = {
  car: object;
  at: Point;
  bay?: Bay | undefined;
  deed: LotDeed;
  seen: number;
  called?: true;
};

export class Attendant {
  private time = 0;
  private job?: Job | undefined;
  private next = 0;
  /** Cars that are near, but too far to walk to: behind the next row. */
  private readonly beyond = new WeakSet<object>();
  private leaves = false;
  private pose: PersonPose = 'attentive';
  private guides = false;
  /** Until when the arm stays up, though a step aside comes in between. */
  private waved = -Infinity;
  private readonly rng: () => number;
  private tells: number;
  private tapped?: { until: number; cue: NonNullable<VisibleAgent['emoji']> };
  private taps = 0;

  private constructor(
    readonly life: TileLife,
    readonly lot: Lot,
    private readonly ground: LotGround,
    /** Where they stand while nothing happens, and where they come from, m. */
    private readonly post: Point & { hx: number; hy: number },
    private readonly door: Point | undefined,
    readonly walk: Stroll,
    private readonly seed: number,
  ) {
    this.rng = random(seed);
    this.tells = this.later();
  }

  /** Someone for a lot, by its busiest aisle or on the way there from the door; if there is room. */
  static at(
    life: TileLife,
    lot: Lot,
    ground: LotGround,
    door: Point | undefined,
    arrives = false,
  ): Attendant | undefined {
    const post = postAt(life, lot, ground);
    if (!post) return;
    const way = arrives && door ? ground.route(door, post) : undefined;
    const walk = new Stroll(way?.[0] ?? post, post.hx, post.hy);
    if (way) walk.goes(way);
    return new Attendant(life, lot, ground, post, door, walk, hashString(`attendant/${lot.key}`));
  }

  private later() {
    const [soon, late] = ATTENDANT.full;
    return this.time + soon + this.rng() * (late - soon);
  }

  /** A car does something at a bay, at a place in m. */
  sees(car: object, at: Point, deed: LotDeed, bay?: Bay) {
    if (this.leaves || (deed !== 'turns' && deed !== 'backs') || this.beyond.has(car)) return;
    const { job } = this;
    if (job && job.car !== car && this.time - job.seen < ATTENDANT.stays) return;
    if (Math.hypot(at.x - this.walk.x, at.y - this.walk.y) > ATTENDANT.comes) return;
    if (job?.car === car) Object.assign(job, { at, deed, seen: this.time });
    else {
      this.job = { car, at, bay, deed, seen: this.time };
      this.next = this.time;
    }
  }

  /** Off duty: back to where they came from. */
  goesHome() {
    if (this.leaves) return;
    this.leaves = true;
    this.job = undefined;
    const way = this.door && this.ground.route(this.walk, this.door);
    this.walk.goes(way ?? []);
  }

  /** One step on, in what is `about` them then; false once they are gone. */
  step(dt: number, about: () => About, { full, minutes, clock, bubbles }: Shift): boolean {
    this.time += dt;
    const { walk, job, time } = this;
    this.pose = 'attentive';
    this.guides = false;
    if (this.leaves) {
      this.walks(dt, ATTENDANT.pace.back, about());
      return !walk.there;
    }
    // They hear of a car at every step that it is at it.
    const busy = !!job && time - job.seen <= 1.5 * dt + 1e-6;
    if (job && time - job.seen > ATTENDANT.stays) {
      this.job = undefined;
      this.toPost();
    }
    if (job || !walk.there || walk.moves) {
      const now = about();
      if (job && busy) this.goesOver(job, now);
      this.walks(dt, ATTENDANT.pace[busy ? 'over' : 'back'], now);
    }
    if (walk.moves) {
      if (busy && time < this.waved) this.pose = 'hail';
      return true;
    }
    if (job && this.job) {
      walk.faces(job.at.x - walk.x, job.at.y - walk.y, dt);
      if (busy && Math.hypot(job.at.x - walk.x, job.at.y - walk.y) < 2 * ATTENDANT.near) {
        this.pose = 'hail';
        this.waved = time + ATTENDANT.waved;
        this.guides = true;
        if (job.deed === 'backs' && !job.called) {
          job.called = true;
          if (this.rng() < ATTENDANT.calls) bubbles.says(this, 'parking-guide', clock, minutes);
        }
      }
      return true;
    }
    walk.faces(this.post.hx, this.post.hy, dt);
    if (!full) this.tells = Math.max(this.tells, time + ATTENDANT.full[0] / 4);
    else if (time >= this.tells) {
      this.tells = this.later();
      const heard = about().cars.some(
        ({ x, y }) => Math.hypot(x - walk.x, y - walk.y) < ATTENDANT.heard,
      );
      if (heard && !bubbles.says(this, 'parking-full', clock, minutes))
        bubbles.feels(this, 'sorry', clock, 'person');
    }
    return true;
  }

  private walks(dt: number, pace: number, about: About) {
    const { walk } = this;
    walk.step(dt, pace, about);
    const to = walk.ahead.at(-1);
    if (to) walk.goesRound(about, to);
  }

  /** On to a car that is at it, unless they are there. */
  private goesOver(job: Job, about: About) {
    const { walk, time } = this;
    const far = Math.hypot(job.at.x - walk.x, job.at.y - walk.y);
    const clear =
      !about.cars.some((car) => touches(car, walk, ATTENDANT.keeps) || endangers(car, walk)) &&
      !this.before(job, walk);
    if (far < ATTENDANT.near && clear) walk.goes([]);
    else if (time >= this.next) {
      this.next = time + ATTENDANT.again;
      const spots = this.spotsBy(job, about);
      if (!spots.length) return;
      const way = this.wayTo(spots);
      if (way) walk.goes(way);
      else {
        this.beyond.add(job.car);
        this.job = undefined;
        this.toPost();
      }
    }
  }

  /** Whether a place is right before the bay a car goes into or comes out of. */
  private before({ bay }: Job, { x, y }: Point): boolean {
    if (!bay) return false;
    const { perMeter } = this.life;
    return (
      Math.abs((y - bay.y / perMeter) * bay.hx - (x - bay.x / perMeter) * bay.hy) < ATTENDANT.before
    );
  }

  private toPost() {
    const { walk, post } = this;
    if (Math.hypot(post.x - walk.x, post.y - walk.y) < 0.4) return;
    const way = this.ground.route(walk, post);
    if (way) walk.goes(way);
  }

  /** From where they see the tail of a car, on the edge of the aisle and out of its way; best first. */
  private spotsBy({ at, bay: its }: Job, about: About): Point[] {
    const { life, lot, walk } = this;
    const { perMeter } = life;
    const bay = its ?? bayOf(lot, { x: at.x * perMeter, y: at.y * perMeter });
    if (!bay) return [];
    const half = (life.geo.widths[bay.line] || DEFAULT_ROAD_WIDTH_M) / 2 - ATTENDANT.inside;
    const spots: { p: Point; cost: number }[] = [];
    for (const on of ATTENDANT.spots)
      for (const way of [1, -1])
        for (const side of [bay.side, -bay.side]) {
          const p = placeBy(life, bay.line, bay.along + way * on * perMeter, side * half);
          if (!p || !fits(about, p)) continue;
          if (about.cars.some((car) => touches(car, p, ATTENDANT.keeps) || endangers(car, p)))
            continue;
          const cost = Math.hypot(p.x - walk.x, p.y - walk.y) + on + (side === bay.side ? 0 : 1.5);
          spots.push({ p, cost });
        }
    return spots.sort((a, b) => a.cost - b.cost).map(({ p }) => p);
  }
  /** A way to one of a few places close to each other: if one is too far to walk to, all are. */
  private wayTo(spots: readonly Point[]): Point[] | undefined {
    for (const p of spots.slice(0, 3)) {
      const way = this.ground.route(this.walk, p);
      if (way) return lengthOf(way) < ATTENDANT.way ? way : undefined;
    }
    return;
  }

  /** Whoever clicks them gets a wave. */
  waves(clock: number, temper: number): TapReply {
    const reply = takesIt('adult', temper);
    const id = `lot/attendant/${this.seed}/${++this.taps}`;
    const cue = { id, subject: 'person', mood: reply.mood, poke: true } as const;
    this.tapped = { until: clock + ATTENDANT.waves, cue };
    return reply;
  }

  look(clock: number): Partial<VisibleAgent> {
    const { walk, seed, tapped, guides } = this;
    const waving = tapped && clock < tapped.until;
    const flap = walk.moves ? walkFlap(walk.walked, 0.6) : 0;
    return {
      flap,
      people: [
        {
          ...{ figure: 'adult', paint: Paint.yellow, kind: 'worker', lateral: 0, back: 0, flap },
          ...((!walk.moves || this.pose === 'hail') && { pose: waving ? 'hail' : this.pose }),
        },
      ],
      fieldLabel: ATTENDANT_LABEL,
      drawSeed: drawSeedOf(seed, 0),
      ...(guides && { parking: 'guides' }),
      ...(waving && { emoji: tapped.cue }),
    };
  }
}

/** The place beside a street, so many units along it and so many m to its right, in m. */
function placeBy(life: TileLife, line: number, along: number, right: number): Point | undefined {
  if (along < 0 || along > life.lineLength(line)) return;
  const { x, y, hx, hy } = life.pointAt(line, along);
  return { x: x / life.perMeter - hy * right, y: y / life.perMeter + hx * right };
}

/** By the aisle with the most bays, as near its middle as there is a place that is no bay's. */
function postAt(life: TileLife, lot: Lot, ground: LotGround) {
  const { perMeter } = life;
  const baysOf = ({ line, from, to }: Lot['aisles'][number]) =>
    lot.bays.filter((bay) => bay.line === line && bay.along >= from && bay.along <= to);
  let best: { x: number; y: number; hx: number; hy: number } | undefined,
    least = Infinity;
  const aisles = lot.aisles
    .map((aisle) => ({ aisle, bays: baysOf(aisle) }))
    .sort((a, b) => b.bays.length - a.bays.length);
  for (const { aisle, bays } of aisles) {
    if (!bays.length) break;
    const half = (life.geo.widths[aisle.line] || DEFAULT_ROAD_WIDTH_M) / 2;
    const middle = bays.reduce((sum, bay) => sum + bay.along, 0) / bays.length;
    for (let along = aisle.from; along <= aisle.to; along += perMeter)
      for (const side of [1, -1])
        for (const right of [half + ATTENDANT.off, half - ATTENDANT.inside]) {
          const p = placeBy(life, aisle.line, along, side * right);
          if (!p || ground.at(p) !== Ground.open) continue;
          // Right before a bay, cars drive over it.
          const before = bays.some(
            (bay) => bay.side === side && Math.abs(bay.along - along) < 1.9 * perMeter,
          );
          if (before && right > half) continue;
          const cost = Math.abs(along - middle) / perMeter + (before ? ATTENDANT.clear : 0);
          if (cost >= least) continue;
          const { hx, hy } = life.pointAt(aisle.line, along);
          best = { ...p, hx: hy * side, hy: -hx * side };
          least = cost;
        }
    if (best) return best;
  }
  return;
}
