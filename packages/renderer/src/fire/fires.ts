/**
 * The house fires (SPEC.md §4 "House fires"): now and then a small house in view begins to smoke,
 * bursts into flames, and burns until the fire trucks (life/fire-crew.ts) have put it out. The wind
 * fans it and may carry it to the next house (fire/spread.ts), and rain helps against it. Which house
 * and when is hashed, never drawn at random. Its flames, smoke and water are drawn by fire/sight.ts.
 */
import { localMetricProjection } from '@atlas/shared';
import { sample } from '../life/exhaust';
import { type Cloudburst, fallsAt } from '../life/cloudburst';
import type { FireCall, FireReceipt } from '../life/fire-call';
import type { LngLatBounds } from '../life/procession';
import { reachOf, SEEN, SOURCES } from '../life/light-sources';
import { RAINS } from '../life/showers';
import type { Meters } from '../life/sky';
import { raisedOf } from '../tilt';
import { between } from '../touch/ink';
import type { Touch } from '../touch/touches';
import type { Blaze, Break, FireLight, House, LngLat } from './blaze';
import { fanOf, nextTo, SPREADS, warms, type Gale, type Next } from './spread';

/** Seconds are Life's own: they stand still while nobody watches. */
export const FIRES = {
  /** From this zoom on one begins by itself; it shows from farther out. */
  zoom: 16.5,
  /** How long the visitor has looked at a place before the first one there, and until the next. */
  first: [150, 260],
  next: [480, 840],
  /** The view has to be at rest for so long, or nobody would see where it began. */
  still: 3,
  /** None begins by itself in steady rain, or a harder one; a drizzle is no matter. */
  wet: RAINS.steady.rain[0],
  /** Where there is no house for it, it looks again later. */
  again: 20,
  /** How much of the view at each edge is left out, as there may be a menu over it. */
  edge: 0.24,
  /** How many houses it asks about, as many have no street a truck gets into, and how long the simulation has to say so, s. */
  tries: 24,
  asks: 3,
  /** It only smokes for so long, and a house that catches it from another so long; and then it takes so long to its worst in still air if nobody does anything. */
  smokes: 7,
  catches: 3,
  grows: 30,
  /** In still air it grows and eats as it does, and in a hard wind so many times faster. */
  fans: [1, 1.7],
  /** All the water there can be puts out the worst of it in so many s. */
  dies: 26,
  /**
   * A downpour slows it down by so much, and counts as so much water. But it only gets at the flames
   * that stand out over the roof, so hot, until so much of that is gone, or the hoses are at it.
   */
  damps: 0.4,
  rain: 0.4,
  /** That of a visitor's cloud right over it, all of which gets in: it puts a fire out in half a minute. */
  cloud: 0.85,
  stands: [0.35, 0.65],
  opens: [0.15, 0.4],
  /** Less water than that only keeps it from growing. */
  holds: 0.25,
  /** By itself it eats up the whole roof in so many s, at its worst, and then goes out in so many. */
  eats: 150,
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
  /** The sign over it: from how hard it burns, how long it shows, and how long until it shows again, s. */
  sign: { heat: 0.08, shows: 5, again: [9, 16] },
  /** What breaks, one after the other, once it burns so hard and so much of the roof is gone; and at least so many s apart. */
  breaks: [
    ['bursts', 0.3, 0],
    ['cracks', 0.4, 0.2],
    ['bursts', 0.65, 0.2],
    ['cracks', 0.4, 0.4],
    ['cracks', 0.2, 0.6],
    ['cracks', 0.2, 0.85],
  ] as readonly (readonly [did: Break, heat: number, burnt: number])[],
  apart: 5,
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
  /** How hard it rains, 0-1, and how it blows. */
  rain: number;
  /** Where a visitor's clouds rain besides (touch/cloud.ts). */
  bursts?: readonly Cloudburst[] | undefined;
  wind?: Gale | undefined;
  receipt?: FireReceipt | undefined;
};
/** What it needs of the map. */
export type FireGrid = {
  seed: number;
  /** The houses within some bounds that could burn. */
  houses: (bounds: LngLatBounds) => readonly House[];
  /** What shows over the map, as a click's answer does. */
  stir: (touch: Touch) => void;
  /** Something in it broke, for whoever listens. */
  broke: (did: Break, at: LngLat) => void;
};

/** The ids of the fires at another place begin so much later. */
const APART = 100_000;

type Plan = {
  houses: House[];
  asked?: { house: House; id: number; since: number };
};

export class Fires {
  /** What the simulation is told, if anything. */
  call: FireCall | undefined;
  /** The house where it began, and those that caught it from there. */
  blazes: Blaze[] = [];
  /** Those round each of them that could be next. */
  private readonly nexts = new Map<Blaze, Next[]>();
  private plan: Plan | undefined;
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
  /** When its sign shows next. */
  private signs = 0;

  /** `nth`: which of the places it is at that may burn at a time (all.ts); only at the first one begins by itself. */
  constructor(
    private readonly grid: FireGrid,
    private readonly nth = 0,
    /** Whether a house already burns at one of the other places, or has. */
    private readonly taken: (id: string) => boolean = () => false,
  ) {}

  /** Whether that is what the simulation says of this one. */
  hears(id: number) {
    return id < 0 ? !this.nth : Math.floor(id / APART) === this.nth;
  }
  /** Whether another house may burn along with it. */
  get room() {
    return this.burning && this.blazes.length < SPREADS.most;
  }
  /** How long it is out, s: for ever where nothing has burned. */
  get rested() {
    return this.blaze ? Math.min(...this.blazes.map(({ out = 0 }) => out)) : Infinity;
  }

  /** Whether a house burns here, or has. */
  has(id: string) {
    return this.blazes.some(({ house }) => house.id === id);
  }
  /** The house where it began. */
  get blaze(): Blaze | undefined {
    return this.blazes[0];
  }
  /** Whether something burns now. */
  get burning() {
    return this.blazes.some(({ out }) => out === undefined);
  }
  /** What it shines on: one light for all of them. */
  get light(): FireLight | undefined {
    const hot = this.blazes.filter(({ heat }) => heat >= 0.02);
    if (!hot.length) return undefined;
    const heat = Math.max(...hot.map((blaze) => blaze.heat));
    const strength = Math.min(1, 4 * heat, 0.35 + 0.75 * heat);
    let { at } = hot[0]!.house;
    let wide = 0;
    if (hot.length > 1) {
      const { to, from } = localMetricProjection(at);
      const all = hot.reduce((sum, blaze) => sum + blaze.heat, 0);
      const places = hot.map(({ house }) => to(house.at));
      const mid = [0, 1].map((axis) => places.reduce((sum, place, i) => sum + (place[axis]! * hot[i]!.heat) / all, 0)); // prettier-ignore
      wide = Math.max(...places.map(([x, y]) => Math.hypot(x - mid[0]!, y - mid[1]!)));
      at = from([mid[0]!, mid[1]!]);
    }
    const { high, candela } = SOURCES.house;
    return {
      at,
      reach: reachOf({ high, candela: candela * strength }, SEEN.from) + wide,
      strength,
    };
  }

  /** Someone sets a house on fire, from there on; it smokes for only a moment. */
  ignite(house: House, seat: Meters, { time, wind }: Pick<FireScene, 'time' | 'wind'>) {
    this.end();
    this.begin(house, time, wind, { seat, age: FIRES.smokes - FIRES.catches });
  }
  /** The same with one beside those that burn. Whether it does now. */
  join(house: House, seat: Meters, wind: Gale | undefined): boolean {
    if (!this.room || this.has(house.id) || this.taken(house.id)) return false;
    this.add(house, wind, seat);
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
    return sample(this.grid.seed + 7919 * this.nth, this.count, tag);
  }

  private due({ time, camera, bounds, open, quiet, rain }: FireScene): boolean {
    if (this.nth) return false;
    if (!open || !quiet || camera.zoom < FIRES.zoom || rain >= FIRES.wet) {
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
  private scout({ time, bounds, receipt, wind }: FireScene) {
    const plan = (this.plan ??= { houses: this.housesIn(bounds) });
    const { asked, houses } = plan;
    if (asked) {
      const state = receipt?.id === asked.id ? receipt.state : undefined;
      if (!state && time - asked.since < FIRES.asks) return;
      if (state !== 'refused') return this.begin(asked.house, time, wind);
    }
    const house = houses.shift();
    if (house) {
      const id = --this.asks;
      plan.asked = { house, id, since: time };
      this.call = { id, ...placed(house), scout: true, age: 0, heat: 0 };
    } else {
      this.call = this.plan = undefined;
      this.notBefore = time + FIRES.again;
    }
  }

  /** Those well in view, in any order. */
  private housesIn([west, south, east, north]: LngLatBounds): House[] {
    const [x, y] = [FIRES.edge * (east - west), FIRES.edge * (north - south)];
    const houses = this.grid.houses([west + x, south + y, east - x, north - y]);
    const order = new Map(
      houses.map((house, i) => [house, sample(this.grid.seed + this.count, i, 5)]),
    );
    return [...houses].sort((a, b) => order.get(a)! - order.get(b)!).slice(0, FIRES.tries);
  }

  private begin(
    house: House,
    time: number,
    wind: Gale | undefined,
    at?: Pick<Blaze, 'seat' | 'age'>,
  ) {
    this.call = this.plan = undefined;
    this.count++;
    const seed = Math.floor(2 ** 31 * this.chance(2));
    const id = APART * this.nth + this.count;
    this.catch({ id, house, seed, seat: at?.seat ?? within(house, seed, 11), age: at?.age ?? 0 }, wind); // prettier-ignore
    this.seen = time;
    this.ended = undefined;
    this.home = false;
    this.signs = 0;
  }
  /** One more burns. The wind of that moment decides which way it eats through the roof. */
  private catch(of: Pick<Blaze, 'id' | 'house' | 'seed' | 'seat' | 'age'>, wind: Gale | undefined) {
    const [fan, [x, y]] = [fanOf(wind), wind?.dir ?? [0, 0]];
    const blaze = {
      ...of,
      fanned: [x * fan, y * fan] as const,
      heat: 0,
      wet: 0,
      burnt: 0,
      faded: 0,
    };
    this.blazes.push(blaze);
    const { from } = localMetricProjection(of.house.at);
    const [west, south] = from([-SPREADS.near, -SPREADS.near]);
    const [east, north] = from([SPREADS.near, SPREADS.near]);
    this.nexts.set(blaze, nextTo(of.house, this.grid.houses([west, south, east, north])));
  }

  private burn(first: Blaze, dt: number, scene: FireScene) {
    const { time, bounds, receipt } = scene;
    const { at } = first.house;
    const [west, south, east, north] = bounds;
    const inView = at[0] >= west && at[0] <= east && at[1] >= south && at[1] <= north;
    if (inView) this.seen = time;
    else if (time - this.seen > FIRES.away) return this.rest(time);
    const answer = receipt?.id === first.id ? receipt : undefined;
    this.blazes.forEach((blaze, i) => {
      if (blaze.out === undefined) this.feed(blaze, dt, scene, answer?.water[i] ?? 0);
      else this.cool(blaze, dt);
    });
    this.spread(dt, scene);
    if (this.burning) this.sign(first);
    else if (this.ended === undefined) {
      this.ended = time;
    }
    this.home ||= this.ended !== undefined && (answer?.state === 'gone' || time - this.ended > FIRES.leaves); // prettier-ignore
    if (this.blazes.every(({ faded }) => faded >= 1)) return this.rest(time);
    const more = this.blazes.slice(1).map(({ house, heat }) => ({ ...placed(house), heat }));
    this.call =
      this.home || first.age < FIRES.noticed
        ? undefined
        : {
            id: first.id,
            ...placed(first.house),
            age: first.age,
            heat: first.heat,
            ...(more.length && { more }),
            ...(!this.burning && { out: true }),
          };
  }

  /** One that burns: the wind feeds it, and the water, 0-1, and the rain are against it. */
  private feed(blaze: Blaze, dt: number, { rain, bursts = [], wind }: FireScene, hosed: number) {
    const { smokes, holds, starves, grows, dies, eats, damps, stands, opens, wets } = FIRES;
    const { burnt, heat } = blaze;
    blaze.age += dt;
    const share = ([from, to]: Meters, at: number) => (at - from) / (to - from);
    const bare = hosed > holds ? 1 : Math.max(0, share(stands, heat), share(opens, burnt));
    const cloud = fallsAt(blaze.house.at, bursts, { rain: 0, wet: 0 }).rain;
    const water = Math.min(1, hosed + FIRES.cloud * cloud + FIRES.rain * rain * Math.min(1, bare));
    if (blaze.age > smokes) {
      const fanned = between(FIRES.fans, fanOf(wind));
      const more =
        burnt >= 1
          ? -1 / starves
          : water < holds
            ? ((1 - water / holds) * fanned * (1 - damps * rain)) / grows
            : -(water - holds) / (1 - holds) / dies;
      blaze.heat = Math.min(1, Math.max(0, heat + dt * more));
      const eaten = Math.min(1, burnt + (dt * blaze.heat * fanned) / eats);
      // The first flame takes hold of something.
      blaze.burnt = Math.max(eaten, Math.min(0.12, 0.01 * (blaze.age - smokes)));
    }
    blaze.wet += (water - blaze.wet) * Math.min(1, dt / wets);
    if (blaze.heat <= 0 && blaze.age > smokes + 4) blaze.out = 0;
    else this.breaks(blaze);
  }
  /** One that is out. */
  private cool(blaze: Blaze, dt: number) {
    blaze.out! += dt;
    blaze.wet *= Math.exp(-dt / FIRES.dries);
    blaze.faded = Math.min(1, Math.max(0, (blaze.out! - FIRES.stays) / FIRES.fades));
  }
  /** Whether the next house catches it. */
  private spread(dt: number, { rain, wind }: FireScene) {
    for (const [{ id, heat, wet }, nexts] of [...this.nexts])
      for (const next of nexts) {
        const { house, way } = next;
        if (this.blazes.length >= SPREADS.most) return;
        if (heat <= 0 || this.has(house.id) || this.taken(house.id)) continue;
        const slow = between(SPREADS.uneven, sample(id, house.area, 12));
        next.warm += (dt * (1 - wet) * warms(next, heat, wind, rain)) / slow;
        if (next.warm < 1) continue;
        // It begins at the wall toward the fire.
        this.add(house, wind, inward(house, [-way[0], -way[1]]));
      }
  }
  private add(house: House, wind: Gale | undefined, seat: Meters) {
    const { id } = this.blaze!;
    const seed = Math.floor(2 ** 31 * this.chance(30 + this.blazes.length));
    this.catch({ id, house, seed, seat, age: FIRES.smokes - FIRES.catches }, wind);
  }

  /** Its sign over the roof now and then. */
  private sign({ house, seed, age }: Blaze) {
    const { sign } = FIRES;
    if (age < this.signs || !this.blazes.some(({ heat }) => heat >= sign.heat)) return;
    this.signs = age + sign.shows + between(sign.again, sample(seed, Math.floor(age), 9));
    this.grid.stir({ at: house.at, high: raisedOf(house.high), seconds: sign.shows, layer: 'over', key: `fire/${this.nth}`, bubble: { mood: 'fire', from: 0, to: sign.shows, up: 4, sign: true } }); // prettier-ignore
  }
  /** What breaks in it. */
  private breaks(blaze: Blaze) {
    const { house, seed, age, heat, burnt, broke } = blaze;
    const nth = broke ? broke.nth + 1 : 0;
    const next = FIRES.breaks[nth];
    if (!next || heat < next[1] || burnt < next[2] || age < (broke?.at ?? 0) + FIRES.apart) return;
    const place = within(house, seed, 20 + 2 * nth);
    blaze.broke = { did: next[0], at: age, place, nth };
    this.grid.broke(next[0], localMetricProjection(house.at).from([place[0], -place[1]]));
  }

  /** It is over, or nobody looks: nothing more burns for a while. */
  private rest(time: number) {
    this.end();
    this.notBefore = time + between(FIRES.next, this.chance(8));
  }
  private end() {
    this.call = this.plan = this.over = this.ended = undefined;
    this.blazes = [];
    this.nexts.clear();
  }
  /** The map is elsewhere or shows another time. */
  clear() {
    this.end();
  }
}

/** Where a house is, as the simulation is told. */
function placed({ at, ring }: House): Pick<FireCall, 'at' | 'ring'> {
  const { from } = localMetricProjection(at);
  return { at, ring: ring.map(([east, south]) => from([east, -south])) };
}
/** Somewhere inside, nearer to its middle than to its walls. */
function within({ ring }: House, seed: number, tag: number): Meters {
  const [x, y] = ring[Math.floor(ring.length * sample(seed, 0, tag))]!;
  const share = 0.45 * sample(seed, 0, tag + 1);
  return [x * share, y * share];
}
/** Just inside its walls on the side toward (`x`, `y`), 1 long. */
function inward({ ring }: House, [x, y]: Meters): Meters {
  const out = Math.max(...ring.map(([east, south]) => east * x + south * y));
  return [x * out * 0.7, y * out * 0.7];
}
