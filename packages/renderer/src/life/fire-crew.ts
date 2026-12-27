/**
 * Whoever comes to a house on fire (SPEC.md §4 "House fires"): neighbors run out, some with buckets,
 * fire trucks race in with their sirens on and stop near it, and their crews put it out. The main
 * thread keeps the fire itself (fire/fires.ts) and sends for them; they tell it how much water they
 * bring. Without a call nothing here runs, and nobody's day is any different. Places are in meters of
 * the tile the house is in.
 */
import type { EmojiMood } from '@atlas/shared';
import { between, dist } from '../math';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { FireCall, FireReceipt } from './fire-call';
import { inTile } from './geometry';
import type { Point } from './occupancy';
import type { FootWorld } from './on-foot';
import type { Call, Outing, Outings, OutingState, OutingStop } from './outings';
import { hashString, sample } from './random';
import type { Voices } from './say';
import type { ServiceBody, ServiceRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { TileLife } from './simulate';
import { Paint } from './vehicles';

type LngLat = readonly [number, number];
type Range = readonly [number, number];

/** Seconds and meters, and m/s for a pace. */
export const CREW = {
  /**
   * So far from the middle of the house a truck may stop, and so much ground round it has to be in
   * one tile, as nobody walks from one to another.
   */
  off: [4, 40],
  margin: 24,
  /** Without a word from the main thread for so long they all go home. */
  silence: 0.5,

  /** How far neighbors come from, by way of the street too. */
  reach: 34,
  /**
   * When each of those who only look on comes out, and of those with a bucket; and if no truck
   * comes, so many more, so long after one another.
   */
  watch: [0, 0.7, 1.6, 9, 13],
  carry: [2.2, 3.4],
  more: 4,
  apart: 1.1,
  /** They stand so far from its walls, and this far from each other at least. */
  bow: [12, 20],
  elbow: 1.7,
  hurry: 2.6,
  home: 1.3,
  /** The first of them calls out so far from the door, for so long. */
  calls: { off: 2.5, stay: 1.8 },
  /** Buckets are filled so far from its walls, thrown so near to them, and that takes so long. */
  fills: [9, 14],
  throws: [2.6, 3.8],
  bucket: { pace: 2.4, fills: 0.9, throws: 1.5, rounds: 24 },
  /**
   * What each of them brings, as long as they go on: so much water while trucks may still come, and so
   * much if none does, and no more than so much in all. `FIRES.holds` (fire/fires.ts) would keep the
   * fire as it is: the first only slow it down, and the others put it out.
   */
  splash: { each: 0.08, most: 0.16, lasts: 11 },
  alone: { each: 0.11, most: 0.5, after: 75 },
  /** Water gets more, and less, by so much a second. */
  swells: 0.35,

  /**
   * The second truck sets out so long after the first, once that one knows where to stop, and stops
   * so far behind it, or so near to there; it is called off where it isn't there so long after the
   * other.
   */
  second: { after: 2, behind: 13.5, within: 6, waits: 50 },
  /** Two get down, so long after the truck stopped. */
  down: [0.6, 1.7],
  /**
   * How far from its walls they stand with the hose, best not nearer than so far, and how fast they
   * get there with it.
   */
  nozzle: [4.4, 9.5],
  near: 6.2,
  pull: 1.9,
  /** So near to their place, m, the other one stays where somebody is in the way. */
  mate: 6,
  /** It takes so long until there is water, and they hold on so long once it is out. */
  opens: 1.3,
  after: 3,
  /** So far, m, a hose reaches from whoever holds it to the middle of another house that burns. */
  spans: 32,
  /**
   * The hose lies in about so many bends, each at least so long, and so far to either side of the
   * way they went.
   */
  hose: { bends: 5, least: 1.7, loose: 0.55 },
  /**
   * How fast its water goes over the roof, across and along the jet, rad/s, and how much of the
   * roof it gets to.
   */
  sweep: { across: 0.5, along: 0.21, wide: 0.58, deep: 0.38 },

  /**
   * So many s apart one of those who look on shows what they feel, and one with a bucket; and
   * passers-by, so many of them this far off.
   */
  feels: [5, 9],
  heaves: [6, 10],
  passers: { every: 13, reach: 30, most: 3 },
  /**
   * They cheer for so long before the first of them goes home, and the others one after another.
   */
  cheers: 5.5,
  leaves: 1.2,
} as const;

/** What a fire asks of the world. */
export type FireWorld = Pick<FootWorld, 'open' | 'state'> & {
  tiles(): Iterable<TileLife>;
  /** Whether a place, in tile units, is in that tile, and drawn there. */
  owns(life: TileLife, at: Point): boolean;
  service: Pick<
    ServiceVehicles,
    'couldStop' | 'send' | 'cancel' | 'remove' | 'askAgain' | 'bodyOf' | 'goalOf'
  >;
  outings: Pick<Outings, 'callOut' | 'send' | 'recall' | 'whoIs' | 'room'>;
  voices: Pick<Voices, 'says' | 'feels' | 'hush'>;
  /** Shows these moods over those who happen to be there. */
  passers(at: LngLat, reach: number, most: number, moods: readonly EmojiMood[]): void;
};

/** The house, and where the street is from there. */
type Site = { life: TileLife; mid: Point; ring: readonly Point[]; radius: number };
type Neighbor = {
  /** Comes out so many s after the call. */
  due: number;
  carries: boolean;
  how?: OutingState;
  stops: OutingStop[];
  /** The last stop where they threw a bucket, and how long ago that was, s. */
  threw: number;
  ago: number;
};
type Truck = {
  id: string;
  run: ServiceRun;
  /** Who has got down from it: the first has the hose. */
  mates: OutingState[];
  nozzle?: Point;
  /** Which house its water is for, by where that is among those that burn; and where they stand and look. */
  aims: number;
  posts: OutingStop[];
  /** Where the hose comes out of it, and where it lies from there. */
  outlet: Point;
  laid: Point[];
  bend: number;
  /** For how long whoever has the hose stands there, s, and how much of its water runs, 0-1. */
  stands: number;
  flow: number;
  /** They have tried it once already; and it is called off. */
  again?: true;
  off?: true;
  /** It stands, and the other knows. */
  leads?: true;
};

const toward = (a: Point, b: Point, by: number): Point => {
  const far = dist(a, b) || 1;
  return { x: a.x + ((b.x - a.x) * by) / far, y: a.y + ((b.y - a.y) * by) / far };
};
const active = ({ state }: OutingState) => state === 'going' || state === 'there';
const ended = ({ state }: OutingState) => state === 'over' || state === 'lost';
const isIn = (how: OutingState) => ended(how) && !how.out;
const inside = ({ x, y }: Point, body: ServiceBody, room: number) => {
  const [dx, dy] = [x - body.x, y - body.y];
  return (
    Math.abs(dx * body.hx + dy * body.hy) < body.length / 2 + room &&
    Math.abs(dy * body.hx - dx * body.hy) < body.width / 2 + room
  );
};

/** The nearest place on a house's walls. */
function wallBy(ring: readonly Point[], p: Point): Point {
  let best = ring[0]!,
    least = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const share = Math.min(1, Math.max(0, along));
    const at = { x: a.x + dx * share, y: a.y + dy * share };
    const far = dist(at, p);
    if (far < least) [best, least] = [at, far];
  });
  return best;
}
/** Whether a place is within its walls. */
function within(ring: readonly Point[], { x, y }: Point): boolean {
  let odd = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) odd = !odd;
  });
  return odd;
}
/**
 * Whether the straight way from one place to another leads through the house, or right along it.
 */
function through({ ring }: Site, a: Point, b: Point, room = 0.8): boolean {
  const steps = Math.ceil(dist(a, b));
  for (let i = 1; i < steps; i++) {
    const p = toward(a, b, i);
    if (within(ring, p) || dist(wallBy(ring, p), p) < room) return true;
  }
  return false;
}

type Spot = { at: Point; wall: Point; cost: number };
/** Places so far from the walls of a house, the ones that cost the least first. */
function around(
  { mid, ring, radius }: Site,
  [near, far]: Range,
  costs: (at: Point, i: number, wall: Point) => number,
): Spot[] {
  const spots: Spot[] = [];
  for (let turn = 0, i = 0; turn < 48; turn++)
    for (let r = near; r <= radius + far; r += 1, i++) {
      const angle = (turn * Math.PI) / 24;
      const at = { x: mid.x + r * Math.cos(angle), y: mid.y + r * Math.sin(angle) };
      const wall = wallBy(ring, at),
        off = dist(wall, at);
      if (off < near || off > far || within(ring, at)) continue;
      const cost = costs(at, i, wall);
      if (cost < Infinity) spots.push({ at, wall, cost });
    }
  return spots.sort((a, b) => a.cost - b.cost);
}

/**
 * The best of them, by what it costs more than that: which is only asked of those that could be.
 */
function cheapest(spots: readonly Spot[], more: (spot: Spot) => number): Spot | undefined {
  let best: Spot | undefined;
  for (const spot of spots) {
    if (best && spot.cost >= best.cost) break;
    const cost = spot.cost + more(spot);
    if (cost < (best?.cost ?? Infinity)) best = { ...spot, cost };
  }
  return best;
}

/** A house as a tile has it. */
function siteIn(life: TileLife, { at, ring }: Pick<FireCall, 'at' | 'ring'>): Site {
  const { tile, perMeter } = life;
  const place = ([lng, lat]: LngLat): Point => {
    const { x, y } = lngLatToTile(tile, lng, lat);
    return { x: x / perMeter, y: y / perMeter };
  };
  const [mid, walls] = [place(at), ring.map(place)];
  return { life, mid, ring: walls, radius: Math.max(...walls.map((p) => dist(p, mid))) };
}
/** That of the first tile that has all the ground round it. */
function siteOf(world: FireWorld, call: FireCall, margin: number): Site | undefined {
  for (const life of world.tiles()) {
    const { perMeter } = life;
    const site = siteIn(life, call),
      { mid } = site;
    const has = (dx: number, dy: number) => {
      const p = { x: (mid.x + dx * margin) * perMeter, y: (mid.y + dy * margin) * perMeter };
      return inTile(p) && world.owns(life, p);
    };
    if ([-1, 0, 1].every((dx) => [-1, 0, 1].every((dy) => has(dx, dy)))) return site;
  }
}
const kerbOf = ({ at }: FireCall): Omit<ServiceStop, 'seconds'> => ({
  at,
  off: { of: at, from: CREW.off[0], to: CREW.off[1] },
});

/** All who come to one house. */
class Scene {
  /** On each of the houses. */
  water: readonly number[] = [0];
  private site: Site | undefined;
  /** Those that caught it from there. */
  private others: Site[] = [];
  /** Who could come, and where from there anybody could go; and which way the street is. */
  private homes: Call | undefined;
  private front: Point = { x: 1, y: 0 };
  private people: Neighbor[] = [];
  private readonly trucks: Truck[] = [];
  /** Where somebody already stands, or will. */
  private taken: Point[] = [];
  /** Since the call, s, since it was last heard, and since they began to pack up. */
  private age = 0;
  private unheard = 0;
  private over: number | undefined;
  /** It is out. */
  private won = false;
  /** For so many houses somebody has called for help, and they have cheered. */
  private called = 0;
  private glad = false;
  private readonly seed: number;
  /** When one of each kind shows something next, and how often they have. */
  private readonly due = { watch: 3, carry: 6, passer: 1.2 };
  private turn = 0;

  constructor(
    private readonly world: FireWorld,
    public call: FireCall,
    private readonly nth: number,
  ) {
    this.seed = hashString(`fire/${call.at.join()}`);
  }

  get packs() {
    return this.over !== undefined;
  }
  get done() {
    const { people, trucks } = this;
    return (
      this.packs &&
      people.every(({ how }) => !how || isIn(how)) &&
      trucks.every(({ run, mates }) => run.over && mates.every(isIn))
    );
  }
  get state(): FireReceipt['state'] {
    const runs = this.trucks.map(({ run }) => run);
    if (this.packs) return this.done ? 'gone' : 'leaving';
    if (runs.some(({ standing }) => standing !== undefined)) return 'there';
    return runs.some(({ mover }) => mover) ? 'coming' : 'called';
  }

  /** The main thread still has it. */
  heard(call: FireCall) {
    this.unheard = 0;
    this.call = call;
  }
  /** It is out, or nobody looks any more: they go home. */
  end(won: boolean) {
    if (this.packs) return;
    this.over = 0;
    this.won = won;
    for (const truck of this.trucks) if (truck.run.standing === undefined) this.leave(truck);
    this.stepBack();
  }
  clear() {
    for (const { id, mates } of this.trucks) {
      mates.forEach((mate) => this.world.outings.recall(mate));
      this.world.service.remove(id);
    }
    for (const { how } of this.people) if (how) this.world.outings.recall(how);
  }

  step(dt: number) {
    this.age += dt;
    this.unheard += dt;
    if (this.unheard > CREW.silence) this.end(false);
    if (this.over !== undefined) this.over += dt;
    this.settle();
    this.sendTrucks();
    const { site, world } = this;
    if (site && world.state(site.life) === 'here') {
      for (const truck of this.trucks) this.work(truck, site, dt);
      this.neighbors(site, dt);
      this.talk();
    } else for (const truck of this.trucks) truck.flow = 0;
    // A truck leaves nobody behind.
    if (this.packs) for (const truck of this.trucks) if (truck.mates.every(isIn)) this.leave(truck);
    this.pour(dt);
  }

  private chance(n: number, tag: number) {
    return sample(this.seed, n, tag);
  }
  private get jets() {
    return this.trucks.some(({ flow }) => flow > 0);
  }
  /** Whether no truck helps them: none can come, or it takes too long. */
  private get alone() {
    if (this.trucks.some(({ mates }) => mates[0] && active(mates[0]))) return false;
    return (
      this.age > CREW.alone.after || (this.age > 5 && this.trucks.every(({ run }) => run.over))
    );
  }

  /** All the water that comes down on each of them by now. */
  private pour(dt: number) {
    const { each, most } = CREW[this.alone ? 'alone' : 'splash'];
    let buckets = 0;
    for (const { ago } of this.people) if (ago < CREW.splash.lasts) buckets += each;
    const jets = this.jets;
    const by = CREW.swells * dt;
    this.water = [this.call, ...(this.call.more ?? [])].map((_, i) => {
      const hosed = this.trucks.reduce(
        (sum, { flow, aims }) => sum + (aims === i ? flow / 2 : 0),
        0,
      );
      const thrown = i || (this.packs && !jets) ? 0 : Math.min(most, buckets);
      const was = this.water[i] ?? 0;
      return was + Math.min(by, Math.max(-by, Math.min(1, hosed + thrown) - was));
    });
  }

  /** Which tile has the house by now: with another one they all come out anew. */
  private settle() {
    const { site, world } = this;
    if (site && world.state(site.life) !== 'gone') return;
    if (site) {
      this.homes = undefined;
      this.others = [];
      this.taken = [];
      this.people = [];
      for (const truck of this.trucks) truck.mates = [];
    }
    this.site = this.packs ? undefined : siteOf(world, this.call, 0);
    if (!this.site) return;
    const { life } = this.site;
    // From somewhere in the street they get to every door, and to the house.
    const spots = around(this.site, [3, 16], (p, i, wall) => (i % 3 ? Infinity : dist(p, wall)));
    const start = cheapest(spots, ({ at }) => {
      if (!world.open(life, at, 0.85, true)) return Infinity;
      return world.open(life, at, 0.85) ? 8 : 0;
    });
    if (!start) return;
    this.front = toward({ x: 0, y: 0 }, { x: start.at.x - this.site.mid.x, y: start.at.y - this.site.mid.y }, 1); // prettier-ignore
    this.homes = world.outings.callOut(life, start.at, CREW.reach, true);
    const { age } = this;
    const { watch, carry } = CREW;
    this.people = [
      ...watch.map((due) => neighbor(age + due, false)),
      ...carry.map((due) => neighbor(age + due, true)),
    ].sort((a, b) => a.due - b.due);
  }
  /** How far a place is from being before the house, 0-2. */
  private aside({ x, y }: Point) {
    const { mid } = this.site!;
    const far = Math.hypot(x - mid.x, y - mid.y) || 1;
    return 1 - ((x - mid.x) * this.front.x + (y - mid.y) * this.front.y) / far;
  }
  /** Whether nobody stands there. */
  private apart(p: Point, room: number = CREW.elbow) {
    return this.taken.every((other) => dist(p, other) >= room);
  }

  /** Whether something stands between a place and the wall it looks at. */
  private shut(at: Point, wall: Point) {
    const leads = this.homes!.leadsTo!;
    for (let by = 1; by < dist(at, wall) - 1.2; by++) if (!leads(toward(at, wall, by))) return true;
    return false;
  }

  /** Whether one could walk straight from one place to another. */
  private straight(a: Point, b: Point) {
    const leads = this.homes!.leadsTo!;
    for (let by = 0.5; by < dist(a, b); by += 0.7) if (!leads(toward(a, b, by))) return false;
    return true;
  }

  // The neighbors ------------------------------------------------------------------------------

  private neighbors(site: Site, dt: number) {
    const { people, homes, world, age, over } = this;
    if (homes?.doors && over === undefined) {
      const { more, apart } = CREW;
      // Nobody else puts it out: whoever can gets a bucket.
      if (this.alone && people.length < CREW.watch.length + CREW.carry.length + more)
        for (let k = 0; k < more; k++) people.push(neighbor(age + k * apart, true));
      people.forEach((one, k) => {
        if (!one.how && age >= one.due) this.comeOut(one, k, site);
      });
    }
    people.forEach((one, k) => {
      const { how, stops } = one;
      one.ago += dt;
      if (!how) return;
      if (how.state === 'there' && stops[how.stop]?.work === 'bucket' && one.threw !== how.stop) {
        one.threw = how.stop;
        one.ago = 0;
      }
      if (over === undefined || !active(how)) return;
      const waits = this.won ? CREW.cheers + CREW.leaves * (k + this.chance(k, 40)) : 0.3 * k;
      if (over >= waits) world.outings.recall(how);
    });
  }
  /** Out of the nearest doors; of the burning house's own only the first, who lives there and gets out. */
  private comeOut(one: Neighbor, k: number, site: Site) {
    const { outings } = this.world;
    const own = (p: Point) => dist(p, wallBy(site.ring, p)) <= 2;
    const doors = this.homes!.doors!.filter((p) => !own(p));
    const door = (!k && this.homes!.doors!.find(own)) || doors[k % Math.min(doors.length, 6)];
    // Not after a truck has come, nor where everybody is out already.
    if (!door || !outings.room || (one.carries && this.jets)) return void (one.due = Infinity);
    one.stops = one.carries ? this.buckets(site, door, k) : this.looksOn(site, door, k);
    if (!one.stops.length) return void (one.due = Infinity);
    one.how = outings.send({
      ...{ life: site.life, seed: (this.seed + 7919 * k) >>> 0, from: door, stops: one.stops },
      ...{ pace: CREW.home, who: 'crew', looks: [{}], busy: true },
      label: `Neighbor ${one.carries ? 'with a bucket of water' : 'at a house on fire'} (simulated)`,
    });
    if (!one.carries) this.world.voices.feels(one.how, 'scared', 0.8);
  }
  /** Where somebody could stand who comes from there and only looks on. */
  private bow(from: Point, k: number): Point | undefined {
    const { site, homes, world } = this;
    const spots = around(site!, CREW.bow, (p, i) =>
      this.apart(p) && homes?.leadsTo?.(p)
        ? 0.25 * dist(p, from) + 3 * this.aside(p) + 5 * this.chance(1000 * k + i, 41)
        : Infinity,
    );
    // Not in the way of the trucks, and where they see something.
    const best = cheapest(spots, ({ at, wall }) => {
      const inStreet = !world.open(site!.life, at, 0.9);
      return (inStreet ? 14 : 0) + (this.shut(at, wall) ? 5 : 0);
    });
    if (best) this.taken.push(best.at);
    return best?.at;
  }
  private looksOn(site: Site, door: Point, k: number): OutingStop[] {
    const to = this.bow(door, k);
    if (!to) return [];
    const { hurry: pace, calls } = CREW;
    const facing = site.mid;
    const last: OutingStop = { to, facing, pace, stay: Infinity, pose: k % 2 ? 'attentive' : 'gesture' }; // prettier-ignore
    const step = toward(door, to, calls.off);
    // The first one stops before the door and calls the others.
    return k || !this.homes!.leadsTo!(step)
      ? [last]
      : [{ to: step, facing, pace, stay: calls.stay, pose: 'gesture' }, last];
  }
  /** Back and forth between where they fill their bucket and the house. */
  private buckets(site: Site, door: Point, k: number): OutingStop[] {
    const { world } = this,
      leads = this.homes!.leadsTo!;
    const { pace, fills, throws, rounds } = CREW.bucket;
    const spots = around(site, CREW.throws, (p, i) =>
      leads(p) && this.apart(p, 2.4)
        ? 0.15 * dist(p, door) + 2 * this.aside(p) + 4 * this.chance(1000 * k + i, 42)
        : Infinity,
    );
    let best: { at: Point; from: Point; wall: Point; cost: number } | undefined;
    for (const [i, { at, wall }] of spots.slice(0, 40).entries()) {
      const far = between(CREW.fills, this.chance(1000 * k + i, 43));
      const turn = 0.9 * (this.chance(1000 * k + i, 44) - 0.5);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [x, y] = [(at.x - wall.x) * c - (at.y - wall.y) * s, (at.x - wall.x) * s + (at.y - wall.y) * c]; // prettier-ignore
      const from = toward(wall, { x: wall.x + x, y: wall.y + y }, far);
      if (!leads(from) || !this.apart(from) || !this.straight(at, from)) continue;
      // Better not across the street, where the trucks come.
      const cost = [0, 0.5, 1].filter((share) => !world.open(site.life, toward(at, from, share * dist(at, from)), 0.9)).length; // prettier-ignore
      if (cost < (best?.cost ?? Infinity)) best = { at, from, wall, cost };
      if (!cost) break;
    }
    if (!best) return [];
    const { at, from, wall } = best;
    this.taken.push(at, from);
    const near = (p: Point, n: number) => {
      const turn = 2 * Math.PI * this.chance(100 * k + n, 45);
      const by = { x: p.x + 0.45 * Math.cos(turn), y: p.y + 0.45 * Math.sin(turn) };
      return leads(by) ? by : p;
    };
    // They bring the first one from home, and have nothing in their hands once it is thrown.
    return Array.from({ length: 2 * rounds }, (_, n): OutingStop =>
      n % 2 === 0
        ? { to: near(at, n), facing: wall, pace, stay: throws, work: 'bucket', underway: 'bucket' }
        : { to: near(from, n), facing: toward(wall, from, 30), pace, stay: fills },
    );
  }
  /** Those with a bucket have done what they could: after this one they only look on. */
  private stepBack() {
    const { site, people } = this;
    if (!site) return;
    people.forEach(({ carries, how, stops }, k) => {
      if (!carries || !how || !active(how)) return;
      stops.length = how.stop + 1;
      const to = this.bow(how, 60 + k) ?? stops[0]!.to;
      stops.push({ to, facing: site.mid, pace: CREW.home, stay: Infinity, pose: 'attentive' });
    });
  }

  // The trucks ---------------------------------------------------------------------------------

  private sendTrucks() {
    const { trucks, age } = this;
    const { second } = CREW;
    const { service } = this.world;
    const [first] = trucks;
    const ready = !first || (age >= second.after && (service.goalOf(first.run) || first.run.over));
    if (!this.packs && trucks.length < 2 && ready) {
      const id = `fire/${this.nth}/${trucks.length}`;
      const truck: Omit<Truck, 'run'> = {
        ...{
          id,
          mates: [],
          outlet: { x: 0, y: 0 },
          laid: [],
          bend: 2,
          stands: 0,
          flow: 0,
          aims: 0,
          posts: [],
        },
      };
      const run = service.send({
        ...{ id, craft: 'firetruck', paint: Paint.red, seed: hashString(id), siren: true },
        party: `fire/${this.nth}`,
        next: () => this.stopFor(truck),
      });
      trucks.push(Object.assign(truck, { run }));
    }
    const lead = trucks.find(({ run }) => run.standing !== undefined);
    if (!lead) return;
    for (const truck of trucks) {
      if (truck.run.standing !== undefined) continue;
      if (lead.run.standing! > second.waits) this.leave(truck);
      // Now it is known where that one really stands.
      if (!lead.leads && !this.fallsIn(truck, lead)) service.askAgain(truck.run);
    }
    lead.leads = true;
  }
  /** Whether one goes to where it should be behind the other already. */
  private fallsIn(truck: Truck, lead: Truck): boolean {
    const [a, b] = [truck, lead].map(({ run }) => this.world.service.goalOf(run));
    if (!a || !b || a.life !== b.life) return false;
    const { behind, within } = CREW.second;
    const back = (b.x - a.x) * b.hx + (b.y - a.y) * b.hy;
    return a.hx * b.hx + a.hy * b.hy > 0 && Math.abs(back - behind) <= within;
  }
  /**
   * The first one goes to the house, and the other right behind it: that is whichever stands first.
   */
  private stopFor(truck: Omit<Truck, 'run'>): ServiceStop | 'on' | 'done' {
    if (this.packs || truck.off) return 'done';
    const { service } = this.world;
    const other = this.trucks.find(({ id, run }) => id !== truck.id && !run.over);
    const goal =
      other &&
      (other.run.standing !== undefined || other === this.trucks[0]) &&
      service.goalOf(other.run);
    if (!goal) return { ...kerbOf(this.call), seconds: Infinity };
    const { x, y, hx, hy, life } = goal,
      { behind, within } = CREW.second,
      { tile, perMeter } = life;
    const at = { x: (x - hx * behind) * perMeter, y: (y - hy * behind) * perMeter };
    const stop = { at: tileToLngLat(tile, at), heading: [hx, hy] as const, within };
    // At a corner there is no room behind it, so any other place by the house does.
    return {
      ...(service.couldStop(stop, 'firetruck', truck) ? stop : kerbOf(this.call)),
      seconds: Infinity,
    };
  }
  /** Off it goes, or it needn't come any more. */
  private leave(truck: Truck) {
    if (truck.off) return;
    truck.off = true;
    this.world.service.cancel(truck.id);
  }

  /** The house, and those that caught it from there. */
  private sites(): Site[] {
    const { others, call } = this,
      site = this.site!;
    for (const one of (call.more ?? []).slice(others.length)) others.push(siteIn(site.life, one));
    return [site, ...others];
  }
  /** Each house that burns gets a hose before any has two, and nobody holds one on a house that is out while another burns. */
  private aim(truck: Truck, from: Point) {
    const { call } = this,
      sites = this.sites();
    const heats = [call.heat, ...(call.more ?? []).map(({ heat }) => heat)];
    const burns = (i: number) => heats[i]! > (i && 0.1) && dist(from, sites[i]!.mid) < CREW.spans;
    const hoses = (i: number) =>
      this.trucks.filter(
        (one) => one !== truck && one.aims === i && one.mates[0] && active(one.mates[0]),
      ).length;
    const [best] = heats
      .flatMap((heat, i) => (burns(i) ? [{ i, heat, has: hoses(i) }] : []))
      .sort((a, b) => a.has - b.has || b.heat - a.heat);
    if (!best || (burns(truck.aims) && hoses(truck.aims) <= best.has)) return;
    truck.aims = best.i;
    for (const post of truck.posts) post.facing = sites[best.i]!.mid;
  }

  /** What those do who came with a truck. */
  private work(truck: Truck, site: Site, dt: number) {
    const { run, mates } = truck;
    const { outings, service } = this.world;
    const body = run.standing !== undefined && run.life === site.life && service.bodyOf(run);
    if (this.packs ? this.over! >= (truck.flow ? CREW.after : 0) + 0.2 : run.over) {
      for (const mate of mates) if (active(mate)) outings.recall(mate);
    } else if (body && this.homes?.leadsTo) {
      if (mates.length === 2 && mates.every(isIn) && !truck.again) {
        // Something was in their way.
        truck.again = true;
        mates.length = 0;
      }
      if (mates.length < 2 && run.standing! > CREW.down[mates.length]!)
        this.getDown(truck, body, site);
    }
    const [holder] = mates;
    if (holder) this.hold(truck, holder, site, dt);
  }
  /** The one with the hose, and then the other, who stays right behind. */
  private getDown(truck: Truck, body: ServiceBody, site: Site) {
    const { mates } = truck;
    if (!mates.length) {
      truck.posts = [];
      this.aim(truck, body);
    }
    const target = this.sites()[truck.aims]!;
    const { mid } = target;
    const side = Math.sign((mid.y - body.y) * body.hx - (mid.x - body.x) * body.hy) || 1;
    const beside = (along: number, off: number): Point => ({
      x: body.x + body.hx * along - body.hy * side * (body.width / 2 + off),
      y: body.y + body.hy * along + body.hx * side * (body.width / 2 + off),
    });
    let to: Point | undefined;
    if (!mates.length) {
      truck.outlet = beside(-1, 0);
      to = truck.nozzle = this.nozzleFor(truck, target) ?? this.nozzleFor(truck, site);
      if (to)
        truck.bend = Math.max(CREW.hose.least, (1.25 * dist(truck.outlet, to)) / CREW.hose.bends);
    } else if (truck.nozzle) {
      // Behind whoever has the hose, a step to one side of it.
      const bodies = this.bodies();
      const back = toward(mid, truck.nozzle, dist(mid, truck.nozzle) + 1.5);
      const [dx, dy] = [(back.x - truck.nozzle.x) / 1.5, (back.y - truck.nozzle.y) / 1.5];
      const spots = [0.7, -0.7, 0, 1.3, -1.3].map((by) => ({ x: back.x - dy * by, y: back.y + dx * by })); // prettier-ignore
      to =
        spots.find((p) => this.homes!.leadsTo!(p) && !bodies.some((one) => inside(p, one, 0.8))) ??
        back;
    }
    if (!to) return;
    const first = !mates.length;
    const post: OutingStop = {
      ...{ to, facing: mid, pace: CREW.pull, stay: Infinity },
      ...(first ? { work: 'hose', underway: 'hose' } : { pose: 'attentive', near: CREW.mate }),
    };
    truck.posts.push(post);
    const outing: Outing = {
      ...{ life: site.life, seed: hashString(`${truck.id}/${mates.length}`) >>> 0 },
      ...{
        from: beside(first ? -1 : 2.6, 0.7),
        pace: 1.6,
        who: 'crew',
        busy: true,
        retraces: true,
      },
      looks: [{ figure: 'adult', kind: 'firefighter', paint: Paint.yellow }],
      label: 'Firefighter (simulated)',
      stops: [post],
    };
    mates.push(this.world.outings.send(outing));
  }
  /** The trucks that stand or drive about there, to keep clear of. */
  private bodies(): ServiceBody[] {
    return this.trucks.flatMap(({ run }) => {
      const body = run.life === this.site!.life && this.world.service.bodyOf(run);
      return body ? [body] : [];
    });
  }
  /**
   * The best place for a hose: near the truck, off the street, and not where there is one already.
   */
  private nozzleFor(truck: Truck, site: Site): Point | undefined {
    const leads = this.homes!.leadsTo!;
    const others = this.trucks.flatMap((one) => (one !== truck && one.nozzle ? [one.nozzle] : []));
    const { mid } = site,
      { outlet } = truck,
      bodies = this.bodies();
    const rest = this.sites().filter((one) => one.mid !== mid);
    const spots = around(site, CREW.nozzle, (p, _, wall) => {
      if (!leads(p) || bodies.some((body) => inside(p, body, 0.8))) return Infinity;
      // Not right beside the other one that burns.
      if (rest.some((one) => dist(p, wallBy(one.ring, p)) < CREW.nozzle[0])) return Infinity;
      let cost = dist(p, outlet) + 3 * Math.max(0, CREW.near - dist(p, wall));
      for (const other of others) {
        const far = dist(p, mid) * dist(other, mid);
        const same = ((p.x - mid.x) * (other.x - mid.x) + (p.y - mid.y) * (other.y - mid.y)) / far;
        cost += 9 * Math.max(0, same) + (dist(p, other) < 4 ? 20 : 0);
      }
      return cost;
    });
    /** Whether the hose would have to go round the house, or a truck. */
    const round = (p: Point) => {
      for (let by = 1.5; by < dist(p, outlet); by++)
        if (bodies.some((body) => inside(toward(outlet, p, by), body, 0.2))) return true;
      return this.sites().some((one) => through(one, outlet, p));
    };
    return cheapest(spots, ({ at, wall }) => {
      const inStreet = !this.world.open(site.life, at, 0.9);
      return (inStreet ? 6 : 0) + (this.shut(at, wall) ? 8 : 0) + (round(at) ? 12 : 0);
    })?.at;
  }

  /** The hose goes along with whoever holds it, and gets longer and shorter with their way. */
  private hold(truck: Truck, holder: OutingState, site: Site, dt: number) {
    const { voices, outings } = this.world;
    const here = holder.state === 'there';
    truck.stands = here ? truck.stands + dt : 0;
    const on = this.over === undefined || (this.won && this.over < CREW.after);
    if (here && this.over === undefined) this.aim(truck, holder);
    const opens = here && truck.stands > CREW.opens && on;
    const first = opens && !this.jets;
    if (opens && !truck.flow) {
      if (first) voices.says(holder, { profile: 'fire', act: 'water' }, 'working');
      else voices.feels(holder, 'working');
    }
    truck.flow = opens ? Math.min(1, truck.flow + dt / 1.2) : 0;
    if (first) this.stepBack();
    const person = outings.whoIs(holder)?.person;
    if (!person?.sent) return;
    const { laid, outlet, bend } = truck;
    if (active(holder)) {
      // At every corner of a house it lies round, and now and then on the way.
      const from = laid.at(-1) ?? outlet,
        far = dist(from, holder);
      const cut = (by: number): boolean =>
        by < far &&
        (!this.world.open(site.life, toward(from, holder, by), 0.3, true) || cut(by + 0.7));
      if (far > bend || (far > CREW.hose.least && cut(0.7)))
        laid.push({ x: holder.x, y: holder.y });
    } else {
      const left = dist(holder, outlet);
      // Taken up again, as far as they have come back.
      while (laid.length && (dist(holder, laid.at(-2) ?? outlet) <= dist(laid.at(-1)!, laid.at(-2) ?? outlet) || left < bend * (laid.length - 1))) laid.pop(); // prettier-ignore
      if (left < 1.2 && !laid.length) return void delete person.sent.hose;
    }
    const { tile, perMeter } = site.life;
    const place = ({ x, y }: Point) => tileToLngLat(tile, { x: x * perMeter, y: y * perMeter });
    const way = [outlet, ...laid.map((_, i) => this.loose(truck, i, holder, site)), holder];
    person.sent.hose = {
      way: way.map(place),
      ...(truck.flow > 0 && { to: place(this.lands(truck, holder, this.sites()[truck.aims]!)) }),
    };
  }
  /** Where a hose lies that nobody pulls straight: a little to one side of where they went. */
  private loose(
    { laid, outlet, bend, id }: Truck,
    i: number,
    holder: Point,
    { ring }: Site,
  ): Point {
    const at = laid[i]!,
      before = laid[i - 1] ?? outlet,
      after = laid[i + 1] ?? holder;
    const far = dist(before, after) || 1;
    const side = (i % 2 ? 1 : -1) * (0.5 + 0.5 * sample(hashString(id), i, 46));
    const by = CREW.hose.loose * side * Math.min(1, dist(at, holder) / bend);
    const off = { x: at.x - ((after.y - before.y) / far) * by, y: at.y + ((after.x - before.x) / far) * by }; // prettier-ignore
    return within(ring, off) || !this.homes?.leadsTo?.(off) ? at : off;
  }
  /** Where its water comes down: slowly to and fro over the roof. */
  private lands({ id }: Truck, holder: Point, { mid, ring }: Site): Point {
    const far = dist(holder, mid) || 1;
    const [ux, uy] = [(mid.x - holder.x) / far, (mid.y - holder.y) / far];
    let [wide, deep] = [0, 0];
    for (const p of ring) {
      const [x, y] = [p.x - mid.x, p.y - mid.y];
      wide = Math.max(wide, Math.abs(x * uy - y * ux));
      deep = Math.max(deep, Math.abs(x * ux + y * uy));
    }
    const { sweep } = CREW;
    const phase = 2 * Math.PI * sample(hashString(id), 0, 47);
    const across = wide * sweep.wide * Math.sin(sweep.across * this.age + phase);
    const along = deep * sweep.deep * Math.sin(sweep.along * this.age + 2 * phase);
    const at = { x: mid.x + ux * along - uy * across, y: mid.y + uy * along + ux * across };
    // Not beyond its walls, where a roof is narrower to one side.
    return within(ring, at) ? at : toward(wallBy(ring, at), mid, 0.2);
  }

  // What they say ------------------------------------------------------------------------------

  private talk() {
    const { world, people, due, age, call } = this;
    const { voices } = world;
    const there = (carries: boolean) =>
      people.flatMap(({ how, carries: one }) =>
        how?.state === 'there' && one === carries ? [how] : [],
      );
    if (this.packs) return this.won ? this.cheer() : undefined;
    const pick = <T>(all: readonly T[], tag: number): T | undefined =>
      all[Math.floor(this.chance(this.turn++, tag) * all.length)];
    const caller = people[0]?.how;
    const burn = 1 + (call.more?.length ?? 0);
    if (caller?.state === 'there' && this.called < burn) {
      this.called = burn;
      voices.says(caller, { profile: 'fire', act: 'call' }, 'scared');
      due.watch = age + 3;
    }
    if (age >= due.passer) {
      const { every, reach, most } = CREW.passers;
      due.passer = age + every;
      world.passers(call.at, reach, most, ['scared', 'gossip']);
    }
    if (age >= due.watch) {
      due.watch = age + between(CREW.feels, this.chance(this.turn, 48));
      const one = pick(there(false), 49);
      if (one) voices.feels(one, pick(['scared', 'gossip', 'pray'] as const, 50)!);
    }
    if (age >= due.carry && !this.jets) {
      due.carry = age + between(CREW.heaves, this.chance(this.turn, 48));
      const one = pick(there(true), 49);
      if (!one) due.carry = age + 0.7;
      else if (this.turn % 3) voices.says(one, { profile: 'fire', act: 'water' }, 'working');
      else voices.feels(one, 'tired');
    }
  }
  /** It is out. */
  private cheer() {
    const { voices } = this.world;
    if (this.glad) return;
    this.glad = true;
    const out = this.people.flatMap(({ how }) => (how && active(how) ? [how] : []));
    const speaker = out.find(({ state }) => state === 'there');
    const moods = ['happy', 'thumbs', 'pray'] as const;
    out.forEach((how, i) => {
      voices.hush(how);
      if (how === speaker) voices.says(how, { profile: 'rescue', act: 'thanks' }, 'happy');
      else voices.feels(how, moods[i % 3]!, 0.4 + 0.7 * i);
    });
    for (const { mates } of this.trucks) if (mates[0]) voices.feels(mates[0], 'thumbs', 1.6);
  }
}
const neighbor = (due: number, carries: boolean): Neighbor => ({
  ...{ due, carries, stops: [], threw: -1, ago: Infinity },
});

const NOBODY: readonly FireReceipt[] = [];

export class FireCrew {
  /** What they make of each call, by its id. */
  receipts = NOBODY;
  private scouted: FireReceipt | undefined;
  /** Those that burn, and those where they still pack up. */
  private scenes: Scene[] = [];
  private count = 0;

  constructor(private readonly world: FireWorld) {}

  /** Whether anybody is out because of one. */
  get busy() {
    return this.scenes.length > 0;
  }

  /** The fires there are just now, if any. */
  answer(calls: readonly FireCall[] | undefined) {
    if (!calls?.length) return void (this.receipts = NOBODY);
    const burning = calls.filter(({ scout }) => !scout);
    // Another house burns there now: whoever is still at the last one goes home.
    if (burning.length)
      for (const scene of this.scenes)
        if (!burning.some(({ id }) => id === scene.call.id)) scene.end(false);
    this.receipts = calls.map((call) => this.receiptOf(call));
  }
  private receiptOf(call: FireCall): FireReceipt {
    const { id } = call;
    if (call.scout) {
      if (this.scouted?.id !== id) this.scouted = { id, state: this.scout(call), water: [0] };
      return this.scouted;
    }
    let scene = this.scenes.find((one) => one.call.id === id && (call.out || !one.packs));
    if (!scene && !call.out) this.scenes.push((scene = new Scene(this.world, call, ++this.count)));
    scene?.heard(call);
    if (call.out) scene?.end(true);
    return { id, state: scene?.state ?? 'gone', water: scene?.water ?? [0] };
  }
  /** Whether a truck could stop near a house, for all that is known, and its crew get to it. */
  private scout(call: FireCall): 'able' | 'refused' {
    const { service } = this.world;
    return siteOf(this.world, call, CREW.margin) && service.couldStop(kerbOf(call), 'firetruck')
      ? 'able'
      : 'refused';
  }

  step(dt: number) {
    if (!this.scenes.length) return;
    for (const scene of this.scenes) scene.step(dt);
    this.scenes = this.scenes.filter((scene) => !scene.done);
  }
  clear() {
    for (const scene of this.scenes) scene.clear();
    this.scenes = [];
    this.receipts = NOBODY;
    this.scouted = undefined;
  }
}
