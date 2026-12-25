/**
 * Fishing from small boats (SPEC.md §4 "Wildlife"): on the rivers, off the banks, someone throws a
 * round net that opens on the water like a flower; and at night a lamp glows at the bow, with fish
 * round its light. Which places have a boat is always the same (wildlife/fishing-spots.ts), and what
 * goes on in one is in wildlife/fisher-boat.ts.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { project } from '../camera';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import {
  launch,
  poked,
  step,
  THROW,
  toss,
  type Berth,
  type Moment,
  type Plan,
} from './fisher-boat';
import { aboard, crewOf, light, round, type Boat } from './fisher-look';
import { tossedBy, type Place } from './fisher-pose';
import { bankWay, fits, SPOTS, spotIn, type Spot } from './fishing-spots';
import { Underfoot, type Ground } from './frog-sites';
import { SWELLS } from './hyacinth-swell';
import { NET } from './net';
import { inside } from './plane';
import { Rivers } from './river';
import {
  hourTurned,
  type LngLat,
  type Troop,
  type Wild,
  type WildCue,
  type WildScene,
} from './scene';
import { Shore } from './shore';
import { SITES, WallowSites } from './wallow-sites';

export const FISHERS = {
  /** How many are in the view at most, and how far apart they are at least, m. */
  most: 3,
  apart: 90,
  /**
   * Where a character covers more ground than this, m, there are none: from zoom 18 on. The light of
   * a lamp shrinks over the last so many m of it.
   */
  far: 2,
  shrinks: 0.25,
  /** So far outside the view, m, a boat is already there, and is still there. */
  comes: 20,
  stays: 45,
  /** The share of them that are still out between midnight and this minute of the day. */
  late: 0.5,
  dawn: 4.5 * 60,
  /**
   * How close an event on the river may be, m, and other boats and where animals bathe to its place:
   * whoever goes by down the middle keeps nobody away.
   */
  event: 300,
  room: 7,
  /** How often it is looked round for places and for whoever is on the river, s, and after what way, m. */
  looks: 1,
  moves: 8,
  /** How many cells of the lattice are looked at in a frame. */
  cells: 2,
  /** So far outside the view, m, a boat's net and light still reach into it. */
  reach: 20,
} as const;
/**
 * They throw the net while the sun is higher than this, degrees, and light the lamp below that; each
 * is a little further on the way back, so nobody dithers. Hard rain, 0-1, they sit out likewise.
 */
const SKY = { casts: [-0.5, 0.5], lamp: [-2.5, -4], rain: [0.4, 0.6] } as const;
/** A clock that jumps this far, s, or a sun, degrees, starts it all afresh. Steps are so many s. */
const STEP = 0.05,
  GAP = 5,
  SETS = 5;
/** How far from the net's rim everyone else has to be, m, and from a boat that paddles. */
const CLEAR = 3.5,
  WAY = 5;

/** What a net can't come down on; what `none` is may be the line of a boundary down the river. */
const DRY: ReadonlySet<Ground> = new Set(['field', 'soft', 'paved', 'street']);
const NOTHING: Wild = {};

export class Fishers implements Troop {
  readonly today = true;
  readonly afloat = true;
  private readonly rivers = new Rivers();
  private readonly shore = new Shore();
  private readonly baths = new WallowSites();
  /** What is known of the lattice; the places in view that have had their turn; and the boats. */
  private cells = new Map<number, Spot | null | undefined>();
  private decided = new Map<number, Spot>();
  private boats: Boat[] = [];
  private clock = -Infinity;
  private sun: number | undefined;
  private minutes: number | undefined;
  private asked: LngLat | undefined;
  /** Where it was last looked round from, when, and whether there was all to be seen there. */
  private looked: LngLatBounds | undefined;
  private lookedAt = -Infinity;
  private settled = false;
  /** The view when all of it was last known, and the tiles it was known by. */
  private shown: LngLatBounds | undefined;
  private readonly before = new Shore();
  private casts = false;
  private dark = false;
  private wet = false;
  /** Who else is on the river, and the event there, if there is one. */
  private hulls: LngLat[] = [];
  private events: LngLat[] = [];

  update(scene: WildScene): Wild {
    const { clock, wide, tall, sunAltitude: sun, minutes } = scene;
    const gone = clock - this.clock;
    const { asked } = this;
    const turned = hourTurned(this.minutes, minutes);
    this.clock = clock;
    this.minutes = minutes;
    this.asked = undefined;
    if (wide > FISHERS.far) {
      this.forget();
      return NOTHING;
    }
    if (gone < 0 || gone > GAP || turned || Math.abs(sun - (this.sun ?? sun)) > SETS) this.forget();
    const plan = this.planBy(scene);
    this.lookRound(scene, plan);
    if (!this.boats.length) return NOTHING;

    const cues: WildCue[] = [];
    const steps = gone > 0 && gone <= GAP ? Math.ceil(gone / STEP) : 0;
    for (const boat of this.boats) {
      toss(boat, tossedBy(boat, scene.heaves), clock);
      const now = this.momentOf(boat, scene, plan, (kind, at, asked) => {
        const [lng, lat] = boat.from(at);
        if (inside(scene.bounds, [lng, lat], 0))
          cues.push({ kind, id: boat.spot.key, lng, lat, ...(asked && { asked }) });
      });
      if (asked) poked(boat, boat.to(asked), now);
      now.dt = gone / steps;
      for (let i = 1; i <= steps; i++) {
        now.clock = clock - gone + i * now.dt;
        step(boat, now);
      }
    }
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    let fastest = 0;
    const shines = Math.min(1, (FISHERS.far - wide) / FISHERS.shrinks);
    for (const boat of this.boats) {
      added.push(...aboard(boat, clock, this.dark, shines));
      if (!inside(scene.bounds, boat.from(boat), FISHERS.reach)) continue;
      touches.push(...round(boat, clock, wide, tall), ...light(boat, clock, wide, shines));
      if (inside(scene.bounds, boat.from(boat), THROW.asked[1] + NET.radius))
        fastest = Math.max(
          fastest,
          boat.does === 'flies' ? 7 : boat.shoal?.scared ? 3 : 0,
          SWELLS.pace * boat.tossed.size,
        );
    }
    return { added, touches, ...(cues.length && { cues }), ...(fastest && { fastest }) };
  }

  /** What they do at this time of the day and in this weather. */
  private planBy({ sunAltitude: sun, rain, rush = 0 }: WildScene): Plan {
    const first = this.sun === undefined;
    const past = (on: boolean, [low, high]: readonly [number, number], at: number) =>
      at > (first ? (low + high) / 2 : on ? low : high);
    this.casts = past(this.casts, SKY.casts, sun);
    // The other way round: the lamp stays lit until it is lighter than it was when it was lit.
    const [out, lights] = SKY.lamp;
    this.dark = sun < (first ? lights : this.dark ? out : lights);
    // Nobody fishes in the brown water that comes down from the mountain, either.
    this.wet = past(this.wet, SKY.rain, Math.max(rain, rush));
    this.sun = sun;
    const { wet } = this;
    return {
      for: wet ? 'rest' : this.casts ? 'net' : this.dark ? 'lamp' : 'rest',
      wet,
      leaves: false,
    };
  }

  private near(all: readonly LngLat[], at: LngLat, far: number): LngLat | undefined {
    if (!all.length) return undefined;
    const { to } = localMetricProjection([...at]);
    return all.find((other) => Math.hypot(...to([...other])) < far);
  }

  private momentOf(boat: Berth, scene: WildScene, plan: Plan, heard: Moment['heard']): Moment {
    const { rivers, shore } = this;
    const { read, cursor } = scene;
    const event = this.near(this.events, boat.from(boat), FISHERS.event);
    const from = event && boat.to(event);
    const { way, side } = boat.spot;
    const others = (at: LngLat, far: number) =>
      !!this.near(this.hulls, at, far) ||
      this.boats.some((other) => other !== boat && !!this.near([other.from(other)], at, far));
    return {
      ...{ clock: scene.clock, dt: 0, plan: { ...plan, leaves: !!event }, crowd: scene.crowd },
      ...{ cursor: cursor && boat.to(cursor), heard },
      away:
        from && (from.x - boat.x) * Math.cos(way) + (from.y - boat.y) * Math.sin(way) > 0 ? -1 : 1,
      free: (place) => {
        const at = boat.from(place);
        const spare = NET.radius + CLEAR;
        if (!fits(at, NET.radius + THROW.spare, shore) || others(at, spare)) return false;
        return !read || !onLand(new Underfoot(read, at), NET.radius);
      },
      wet: (at) => shore.wet(boat.from(at)),
      blocked: (at) => others(boat.from(at), WAY),
      along: (at, sense, meters) =>
        bankWay(boat.from(at), side, sense, meters, rivers, shore).map(boat.to),
    };
  }

  /** Lets boats go that are out of sight, and finds others where the view has come to. */
  private lookRound(scene: WildScene, plan: Plan) {
    const { bounds, time, agents, tiles, river } = scene;
    if (this.shore.update(tiles, river)) {
      this.rivers.update(tiles);
      this.baths.update(tiles, river);
      // Where there was none before there may be a river now.
      for (const [key, spot] of this.cells) if (!spot) this.cells.delete(key);
      this.settled = false;
      // Everyone looks at new tiles at once: the rest has time until the next frame.
      return;
    }
    const moved =
      !this.looked ||
      bounds.some(
        (side, i) => Math.abs(side - this.looked![i]!) > FISHERS.moves / METERS_PER_DEGREE,
      );
    if (this.settled && !moved && Math.abs(time - this.lookedAt) < FISHERS.looks) return;
    this.looked = [...bounds];
    this.lookedAt = time;
    this.hulls = [];
    this.events = [];
    for (const { kind, known: as, event, line, lng, lat } of agents) {
      const boat = kind === 'boat';
      if (boat || as === 'bathers') this.hulls.push([lng, lat]);
      if (event && (boat || line)) this.events.push([lng, lat]);
    }
    this.boats = this.boats.filter((boat) => inside(bounds, boat.from(boat), FISHERS.stays));
    for (const [key, { at }] of this.decided)
      if (!inside(bounds, at, FISHERS.stays)) this.decided.delete(key);
    this.settled = this.survey(bounds) && this.settle(scene, plan);
  }
  /** Looks at a few more cells of the lattice: true once all of them in the view are known. */
  private survey([west, south, east, north]: LngLatBounds): boolean {
    const [x0, y0] = project(west, north, SPOTS.zoom),
      [x1, y1] = project(east, south, SPOTS.zoom);
    if (this.cells.size > 400) this.cells.clear();
    let left: number = FISHERS.cells;
    for (let row = Math.floor(y0 - 0.2); row < y1 + 0.2; row++)
      for (let col = Math.floor(x0 - 0.2); col < x1 + 0.2; col++) {
        const key = row * 2 ** 20 + col;
        if (this.cells.has(key)) continue;
        if (!left--) return false;
        this.cells.set(key, spotIn(col, row, this.rivers, this.shore));
      }
    return true;
  }
  /**
   * Each place that comes into view has its turn once: nobody turns up later where one looks. One boat
   * in a frame, as it takes a while: true once all have had theirs.
   */
  private settle(scene: WildScene, plan: Plan): boolean {
    const { bounds, crowd, minutes, read, tiles } = scene;
    const fresh = [...this.cells.values()].filter(
      (spot): spot is Spot =>
        !!spot && !this.decided.has(spot.key) && inside(bounds, spot.at, FISHERS.comes),
    );
    const most = Math.max(1, Math.round(FISHERS.most * Math.min(1, crowd)));
    const rank = ({ seed }: Spot) => sample(seed, 0, 702);
    for (const spot of fresh.sort((a, b) => rank(a) - rank(b))) {
      const bath = this.baths.isBy(spot.at, FISHERS.room, SITES.atOnce[0]);
      if (bath === undefined) return false;
      this.decided.set(spot.key, spot);
      // Where animals bathe nobody fishes, at whatever hour: they may come later.
      if (bath || this.boats.length >= most) continue;
      // It may only be known by now what has been in view for long.
      if (this.shown && inside(this.shown, spot.at, 0) && this.before.knows(spot.at)) continue;
      if (minutes < FISHERS.dawn && sample(spot.seed, 1, 702) >= FISHERS.late) continue;
      if (this.near(this.events, spot.at, FISHERS.event)) continue;
      if (this.near(this.hulls, spot.at, FISHERS.room)) continue;
      const others = this.boats.flatMap((boat) => [boat.spot.at, boat.from(boat)]);
      if (this.near(others, spot.at, FISHERS.apart)) continue;
      if (read && onLand(new Underfoot(read, spot.at), 1)) continue;
      const metric = localMetricProjection([...spot.at]);
      const to = (at: LngLat): Place => {
        const [x, y] = metric.to([...at]);
        return { x, y };
      };
      const from = ({ x, y }: Place) => metric.from([x, y]);
      const berth: Berth = { spot, to, from, x: 0, y: 0 };
      const now = this.momentOf(berth, scene, plan, undefined);
      this.boats.push({ ...launch(berth, now), crew: crewOf(spot.seed) });
      return false;
    }
    this.shown = [...bounds];
    this.before.update(tiles);
    return true;
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  private forget() {
    this.boats = [];
    this.decided.clear();
    this.looked = this.shown = this.sun = undefined;
    this.settled = false;
  }
  clear() {
    this.forget();
    this.clock = -Infinity;
    this.cells.clear();
    this.asked = this.minutes = undefined;
    this.shore.update([]);
  }
}

/** Whether what is on screen there is land, in the middle or so far round it, m. */
const onLand = (under: Underfoot, far: number) => {
  const ground = under.at(0, 0);
  const dry = (at: Ground) => DRY.has(at);
  return (ground !== undefined && dry(ground)) || under.near(0, 0, far, dry);
};
