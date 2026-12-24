/**
 * The house fires (SPEC.md §4 "House fires"): now and then a small house in view begins to smoke,
 * bursts into flames, and burns until the fire trucks (life/fire-crew.ts) have put it out. Which house
 * and when is hashed, never drawn at random. Its flames, smoke and water are drawn by fire/sight.ts.
 */
import { localMetricProjection } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { FireCall, FireReceipt } from '../life/fire-call';
import type { LngLatBounds } from '../life/procession';
import { between } from '../touch/ink';
import type { Blaze, FireLight, House, LngLat } from './blaze';

/** Seconds are Life's own: they stand still while nobody watches. */
export const FIRES = {
  /** From this zoom on one begins by itself, and on the visitor's word; it shows from farther out. */
  zoom: 16.5,
  asked: 15.5,
  /** How long the visitor has looked at a place before the first one there, and until the next. */
  first: [150, 260],
  next: [480, 840],
  /** The view has to be at rest for so long, or nobody would see where it began. */
  still: 3,
  /** Where there is no house for it, it looks again later. */
  again: 20,
  /** How much of the view at each edge is left out, as there may be a menu over it. */
  edge: 0.24,
  /** How many houses it asks about, and how long the simulation has to say so, s. */
  tries: 8,
  asks: 3,
  /** It only smokes for so long, and then takes so long to its worst if nobody does anything. */
  smokes: 7,
  grows: 24,
  /** All the water there can be puts out the worst of it in so many s; and the rain counts so much. */
  dies: 26,
  rain: 0.3,
  /** Less water than that only keeps it from growing. */
  holds: 0.25,
  /** By itself it eats up the whole roof in so many s, at its worst, and then goes out in so many. */
  eats: 120,
  starves: 20,
  /** How fast it gets wet, and dry again once it is out, s. */
  wets: 5,
  dries: 16,
  /** The neighbors see it after so many s. */
  noticed: 3,
  /** Whoever came has so long to go home, s, once it is out. */
  leaves: 90,
  /** How long the burnt roof stays, s, and how long it takes to fade from sight. */
  stays: 420,
  fades: 30,
  /** Out of view for so long, it is as if nothing had been. */
  away: 60,
  /** How far its light falls, m: a little for the first flames, and at its worst. */
  shines: [9, 30],
} as const;

/** What the map is like now, for whether and how one burns. */
export type FireScene = {
  /** Life's clock, s. */
  time: number;
  camera: { lng: number; lat: number; zoom: number };
  bounds: LngLatBounds;
  /** Life goes on, in today's city; it is watched, and not in flight; and nothing else is on. */
  lively: boolean;
  open: boolean;
  quiet: boolean;
  /** How hard it rains, 0-1. */
  rain: number;
  receipt?: FireReceipt | undefined;
};
/** What it needs of the map. */
export type FireGrid = {
  seed: number;
  /** The houses within some bounds that could burn. */
  houses: (bounds: LngLatBounds) => readonly House[];
  /** One began or was put out, for whoever listens. */
  report: (burning: boolean) => void;
};

type Plan = {
  houses: House[];
  any?: House;
  asked?: { house: House; id: number; since: number };
};

export class Fires {
  /** What the simulation is told, if anything. */
  call: FireCall | undefined;
  blaze: Blaze | undefined;
  private plan: Plan | undefined;
  /** The visitor wants one, near there. */
  private wish: LngLat | undefined;
  private asks = 0;
  private count = 0;
  private over: { camera: FireScene['camera']; since: number } | undefined;
  private last: FireScene['camera'] | undefined;
  private rests = 0;
  private notBefore = -Infinity;
  private clock: number | undefined;
  private seen = 0;
  /** When it went out, and whether they have all gone home since. */
  private ended: number | undefined;
  private home = false;

  constructor(private readonly grid: FireGrid) {}

  /** Whether something burns now. */
  get burning() {
    return !!this.blaze && this.blaze.out === undefined;
  }
  /** What it shines on. */
  get light(): FireLight | undefined {
    const { blaze } = this;
    if (!blaze || blaze.heat < 0.04) return undefined;
    const strength = Math.min(1, 0.35 + 0.75 * blaze.heat);
    return { at: blaze.house.at, reach: between(FIRES.shines, blaze.heat), strength };
  }

  /** The visitor wants to see one, near the middle of the view. Whether there can be one now. */
  start({ camera, lively }: Pick<FireScene, 'camera' | 'lively'>): boolean {
    if (!lively || this.burning || this.plan || camera.zoom < FIRES.asked) return false;
    this.end();
    this.wish = [camera.lng, camera.lat];
    return true;
  }

  /** On to this moment. */
  step(scene: FireScene) {
    const { time } = scene;
    const dt = Math.min(1, Math.max(0, time - (this.clock ?? time)));
    this.clock = time;
    if (!scene.lively) return this.clear();
    if (this.blaze) this.burn(this.blaze, dt, scene);
    else if (this.due(scene)) this.scout(scene);
    else this.call = this.plan = undefined;
  }

  private chance(tag: number) {
    return sample(this.grid.seed, this.count, tag);
  }

  private due({ time, camera, bounds, open, quiet, rain }: FireScene): boolean {
    if (this.wish) return true;
    if (!open || !quiet || camera.zoom < FIRES.zoom || rain > 0) {
      this.over = undefined;
      return false;
    }
    const { last } = this;
    if (last?.lng !== camera.lng || last.lat !== camera.lat || last.zoom !== camera.zoom)
      this.rests = time;
    this.last = camera;
    const was = this.over?.camera;
    if (
      !was ||
      Math.abs(was.lng - camera.lng) > (bounds[2] - bounds[0]) / 2 ||
      Math.abs(was.lat - camera.lat) > (bounds[3] - bounds[1]) / 2 ||
      Math.abs(was.zoom - camera.zoom) > 1
    )
      this.over = { camera, since: time };
    return (
      time >= this.notBefore &&
      time - this.rests >= FIRES.still &&
      time - this.over!.since >= between(FIRES.first, this.chance(1))
    );
  }

  /** Asks about one house after the other whether a truck could get near, and lights the first where one could. */
  private scout({ time, bounds, receipt }: FireScene) {
    const plan = (this.plan ??= { houses: this.housesIn(bounds) });
    const { asked, houses } = plan;
    if (asked) {
      const state = receipt?.id === asked.id ? receipt.state : undefined;
      if (!state && time - asked.since < FIRES.asks) return;
      if (state !== 'refused') return this.light_(asked.house, time);
    }
    const house = houses.shift();
    if (house) {
      plan.any ??= house;
      const id = --this.asks;
      plan.asked = { house, id, since: time };
      this.call = { id, ...placed(house), scout: true, age: 0, heat: 0 };
    } else if (plan.any && this.wish) this.light_(plan.any, time);
    else {
      this.call = this.plan = this.wish = undefined;
      this.notBefore = time + FIRES.again;
    }
  }

  /** Those well in view: for the visitor the nearest to where they look, and else any. */
  private housesIn([west, south, east, north]: LngLatBounds): House[] {
    const [x, y] = [FIRES.edge * (east - west), FIRES.edge * (north - south)];
    const houses = this.grid.houses([west + x, south + y, east - x, north - y]);
    const { wish } = this;
    const order = new Map(
      houses.map((house, i) => [
        house,
        wish
          ? Math.hypot(...localMetricProjection(wish).to(house.at))
          : sample(this.grid.seed + this.count, i, 5),
      ]),
    );
    return [...houses].sort((a, b) => order.get(a)! - order.get(b)!).slice(0, FIRES.tries);
  }

  private light_(house: House, time: number) {
    this.call = this.plan = this.wish = undefined;
    this.count++;
    const seed = Math.floor(2 ** 31 * this.chance(2));
    this.blaze = {
      id: this.count,
      house,
      seed,
      seat: seatOf(house, seed),
      ...{ age: 0, heat: 0, wet: 0, burnt: 0, faded: 0 },
    };
    this.seen = time;
    this.ended = undefined;
    this.home = false;
    this.grid.report(true);
  }

  private burn(blaze: Blaze, dt: number, { time, bounds, rain, receipt }: FireScene) {
    const { at } = blaze.house;
    const [west, south, east, north] = bounds;
    const inView = at[0] >= west && at[0] <= east && at[1] >= south && at[1] <= north;
    if (inView) this.seen = time;
    else if (time - this.seen > FIRES.away) return this.rest(time);
    const answer = receipt?.id === blaze.id ? receipt : undefined;
    blaze.age += dt;
    if (blaze.out === undefined) {
      const water = Math.min(1, (answer?.water ?? 0) + FIRES.rain * rain);
      const starved = blaze.burnt >= 1;
      if (blaze.age > FIRES.smokes) {
        const grows = starved
          ? -1 / FIRES.starves
          : water < FIRES.holds
            ? (1 - water / FIRES.holds) / FIRES.grows
            : -(water - FIRES.holds) / (1 - FIRES.holds) / FIRES.dies;
        blaze.heat = Math.min(1, Math.max(0, blaze.heat + dt * grows));
        blaze.burnt = Math.min(1, blaze.burnt + (dt * blaze.heat) / FIRES.eats);
        // The first flame takes hold of something.
        blaze.burnt = Math.max(blaze.burnt, Math.min(0.12, 0.01 * (blaze.age - FIRES.smokes)));
      }
      blaze.wet += (water - blaze.wet) * Math.min(1, dt / FIRES.wets);
      if (blaze.heat <= 0 && blaze.age > FIRES.smokes + 4) {
        blaze.out = 0;
        this.ended = time;
        this.grid.report(false);
      }
    } else {
      blaze.out += dt;
      blaze.wet *= Math.exp(-dt / FIRES.dries);
      blaze.faded = Math.min(1, Math.max(0, (blaze.out - FIRES.stays) / FIRES.fades));
    }
    this.home ||= blaze.out !== undefined && (answer?.state === 'gone' || blaze.out > FIRES.leaves);
    if (blaze.faded >= 1) return this.rest(time);
    this.call =
      this.home || blaze.age < FIRES.noticed
        ? undefined
        : {
            id: blaze.id,
            ...placed(blaze.house),
            age: blaze.age,
            heat: blaze.heat,
            ...(blaze.out !== undefined && { out: true }),
          };
  }

  /** It is over, or nobody looks: nothing more burns for a while. */
  private rest(time: number) {
    this.end();
    this.notBefore = time + between(FIRES.next, this.chance(8));
  }
  private end() {
    if (this.burning) this.grid.report(false);
    this.call = this.plan = this.blaze = this.wish = this.over = this.ended = undefined;
  }
  /** The map is elsewhere or shows another time. */
  clear() {
    if (this.blaze || this.plan || this.wish) this.end();
  }
}

/** Where a house is, as the simulation is told. */
function placed({ at, ring }: House): Pick<FireCall, 'at' | 'ring'> {
  const { from } = localMetricProjection(at);
  return { at, ring: ring.map(([east, south]) => from([east, -south])) };
}
/** Somewhere inside, nearer to its middle than to its walls. */
function seatOf({ ring }: House, seed: number): Blaze['seat'] {
  const [x, y] = ring[Math.floor(ring.length * sample(seed, 0, 11))]!;
  const share = 0.45 * sample(seed, 0, 12);
  return [x * share, y * share];
}
