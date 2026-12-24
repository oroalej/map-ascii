/**
 * The traffic enforcers who come when a junction's lights have no power (SPEC.md §4 "Traffic
 * enforcers"): one walks up from the curb, stands where nobody drives, has everybody stop, and waves
 * through one street after the other until the lights are back. In traffic they are someone on foot
 * like any other, whom drivers brake for; so where they stand goes by the ways of the vehicles they
 * let go, and they step aside for one that takes another (life/enforcer-spot.ts). Without dark lights
 * nothing here runs, and nobody's day is any different. Places are in meters of the tile.
 */
import { lngLatToTile } from '../raster/tile-space';
import { SIGNAL } from './config';
import { isUrgent } from './emergency';
import { gapTo, hullGap, SPOT, spotIn, Ways } from './enforcer-spot';
import { metricFrame } from './frames';
import type { Body, Point } from './occupancy';
import type { Call, Outings, OutingState, OutingStop } from './outings';
import type { LngLatBounds } from './procession';
import { sample } from './random';
import type { Voices } from './say';
import type { DarkLight, Light } from './signal-taps';
import { signalIdentity, type Directed } from './signals';
import type { LifeEnv, Mover, TileLife } from './simulate';
import type { StreetWork } from './street-works';

export const ENFORCER = {
  /** So many at once at most, those nearest to the view first; one so much further off, m, makes room. */
  most: 4,
  further: 150,
  /** They set out after so long in the dark, s, once so many vehicles wait, and in any case after longer. */
  sets: [5, 10],
  queue: 2,
  /** How long finding out who is at home may take, s, and until another comes for one who got lost. */
  asks: 3,
  again: [3, 20],
  tries: 4,
  /** From how far they come, m from the middle: out of a door, or from the curb where there is none. */
  doors: { from: 9, to: 28, best: 15, reach: 24 },
  curb: [14, 18],
  /** How fast they come, step in and go again, m/s; and how long getting there may take, s. */
  pace: { comes: 2, enters: 1.9, goes: 1.4 },
  patience: 45,
  /** Whoever isn't in the junction yet after so long, s, and by how far it is, directs from there. */
  held: [1.5, 1.3],
  /** They stop everybody from the edge of the street, so far outside the junction at most, m, for so long, s. */
  edge: 6,
  /** Room for their arms, which are drawn larger than life, beside a stall or a parked vehicle, m. */
  arms: 0.8,
  halts: 1.5,
  /** Vehicles count as those of a street from so far before its line, m, and as waiting within `wants`. */
  sees: 40,
  wants: 30,
  /** Slower than this one stands, m/s. */
  standing: 0.3,
  /**
   * How long a street has its turn, s: at least and at most, and by how many are in line for it. If
   * nobody wants the other it goes on for `more`, and for `yet` while none of them could go so far,
   * as people cross or the street ahead is full; and after `people` those on foot get theirs.
   */
  turn: { least: 8, most: 20, first: 5, each: 2.1, abreast: 12, more: 8, yet: 4, people: 24 },
  /** After the amber all stand for so long at least, s, and until the junction is empty, or so long. */
  clear: [1, 6],
  /** How often they look whom they are in the way of, s, and how far those are off at most, m. */
  looks: 0.25,
  aside: 18,
  /** They keep so far from a hull with every step, m, and look so many s ahead for one that comes. */
  keeps: 0.6,
  ahead: 1.6,
  /** So far, m, they side-step; for more than that they turn and walk, with their hands down. */
  sidestep: 0.8,
  /** They wave for so long at least, s, and stand easy once nobody comes from so near, m. */
  waves: 5,
  easy: 25,
  /** So long between two bubbles, s, and how likely a word is with each change; and a driver's thanks. */
  words: { apart: 12, stop: 0.12, go: 0.35 },
  thanks: { apart: 30, chance: 0.35, after: 2.5 },
  /** Once the lights are back they say so, s, and leave before anyone has a green. */
  restored: 0.8,
  leaves: 4.5,
  /** They wait so long for a tile that is away, s; and after so long another takes over. */
  away: 8,
  duty: 900,
  /** They have a lit wand while the sun is lower than this, degrees. */
  wand: 0,
} as const;
/** Keeps their chances apart from whatever else is made of the same seed. */
const [FROM, WORDS, THANKS] = [0x656e6601, 0x656e6602, 0x656e6603];

/** What an enforcer asks of the world. */
export type EnforcerWorld = {
  clock(): number;
  tiles(): Iterable<TileLife>;
  owns(life: TileLife, at: { x: number; y: number }): boolean;
  /** Whether a vehicle is there to be seen. */
  shown(life: TileLife, m: Mover): boolean;
  /** The lights without power, and what an enforcer has their streets do. */
  dark(): readonly DarkLight[];
  direct(light: Light, directed: Directed | undefined): void;
  /** Whether someone could stand there (life/on-foot.ts `FootWorld`). */
  open(life: TileLife, at: Point, side?: number, street?: boolean): boolean;
  /** Parked vehicles and stalls, m. */
  fixed(life: TileLife): Body[];
  outings: Pick<
    Outings,
    'callOut' | 'send' | 'onward' | 'settle' | 'recall' | 'follow' | 'act' | 'dismiss'
  >;
  voices: Pick<Voices, 'says' | 'feels' | 'drives'>;
};

type Street = 'a' | 'b';
type Heading = { hx: number; hy: number };
/** A vehicle near a junction, m in the tile of whoever directs it. */
type Passer = {
  life: TileLife;
  m: Mover;
  body: Body;
  /** m/s. */
  v: number;
  /** The street it comes by and how far it is before its line, m, until it is past it. */
  street?: Street;
  ahead: number;
  /** It is past it, and still in the junction. */
  inside: boolean;
};
type Post = {
  light: DarkLight;
  life: TileLife;
  seed: number;
  /** The middle of the junction, how far it reaches, m, and the stripes people cross it by. */
  middle: Point;
  box: number;
  stripes: Body[];
  /** Which way its streets run. */
  runs: Record<Street, Heading>;
  /**
   * They are `called`, one `comes` to the edge of the street and `halts` everybody, `enters` the
   * junction, and by turns it `clears` and a street is on its way (`waves`); once the lights are back
   * the enforcer `leaves` it, and `goes`.
   */
  phase: 'called' | 'comes' | 'halts' | 'enters' | 'clears' | 'waves' | 'leaves' | 'goes';
  /** For how long, s, and since when they are at this, on the clock; and in what time they are there, s. */
  since: number;
  began: number;
  within: number;
  /** Not before then another one sets out; and how many have. */
  waits: number;
  tries: number;
  /** The corners of the junction, and who could come out near two of them. */
  corners: Point[];
  calls: Call[];
  /** The place in the junction that they go to. */
  inside: OutingStop;
  how?: OutingState | undefined;
  /** Whose turn it is or was and who waited for it, since and until when; and who is next, and where they stand for that. */
  turn?: Street | undefined;
  waited: readonly Mover[];
  opened: number;
  until: number;
  next?: Street | undefined;
  spot?: Point | undefined;
  work?: StreetWork | undefined;
  heading?: Heading | undefined;
  moves: boolean;
  /** The ways of either street, and where those who came last came from. */
  ways: Record<Street, Ways>;
  came: Partial<Record<Street, Heading>>;
  /** When they last looked round, spoke and were thanked, on the clock; and how often they could have. */
  looked: number;
  spoke: number;
  thanked: number;
  words: number;
  away: number;
};

const other = (street: Street): Street => (street === 'a' ? 'b' : 'a');
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value));
/** A street's axis from its bearing, degrees; one the lights don't know runs across the first. */
const runOf = (bearing: number, first: number): Heading => {
  const angle = ((bearing < 0 ? first + 90 : bearing) * Math.PI) / 180;
  return { hx: Math.sin(angle), hy: -Math.cos(angle) };
};
const back = ({ hx, hy }: Heading): Heading => ({ hx: -hx, hy: -hy });
/** Whoever faces that way has those who drive this way come from their right. */
const beside = ({ hx, hy }: Heading): Heading => ({ hx: -hy, hy: hx });
const same = (a: Heading, b: Heading) => a.hx * b.hx + a.hy * b.hy > 0;
const headingTo = (from: Point, to: Point): Heading | undefined => {
  const far = dist(from, to);
  return far > 0.01 ? { hx: (to.x - from.x) / far, hy: (to.y - from.y) / far } : undefined;
};

export class Enforcers {
  private readonly posts = new Map<string, Post>();
  private looked = -Infinity;
  private wand = false;

  constructor(private readonly world: EnforcerWorld) {}

  step(dt: number, { sunAltitude = 90 }: Pick<LifeEnv, 'sunAltitude'>, bounds?: LngLatBounds) {
    const { world, posts } = this;
    const dark = world.dark();
    if (!dark.length && !posts.size) return;
    this.wand = sunAltitude < ENFORCER.wand;
    const out = new Set(dark.map(({ seed, midBlock }) => signalIdentity(seed, midBlock)));
    this.hire(dark, bounds);
    for (const [key, post] of posts) {
      if (this.goesOn(post, dt, out.has(key))) continue;
      this.release(post);
      posts.delete(key);
    }
  }
  clear() {
    for (const post of this.posts.values()) this.release(post);
    this.posts.clear();
    this.looked = -Infinity;
  }
  /** Nobody directs it any more, and whoever did goes home. */
  private release({ light, how }: Post) {
    this.world.direct(light, undefined);
    if (how) this.world.outings.recall(how);
  }

  /** The tile a light is in, and the light there. */
  private find({ seed, midBlock }: Light) {
    for (const life of this.world.tiles()) {
      const at = life.signals.find(seed, midBlock);
      if (at && this.world.owns(life, at)) return { life, at };
    }
  }
  /** One for each junction in the dark, the nearest to the view first. */
  private hire(dark: readonly DarkLight[], bounds?: LngLatBounds) {
    const { posts, world } = this,
      clock = world.clock();
    if (clock - this.looked < 0.5) return;
    this.looked = clock;
    const far = ({ life, middle }: Pick<Post, 'life' | 'middle'>) => {
      if (!bounds) return 0;
      const [west, south, east, north] = bounds;
      const { x, y } = lngLatToTile(life.tile, (west + east) / 2, (south + north) / 2);
      return dist(middle, { x: x / life.perMeter, y: y / life.perMeter });
    };
    const due = dark
      // One in mid-block has no other street that would have to wait.
      .filter((light) => !light.midBlock && !posts.has(signalIdentity(light.seed, false)))
      .flatMap((light) => {
        const found = this.find(light);
        if (!found) return [];
        const { life, at } = found;
        const middle = { x: at.x / life.perMeter, y: at.y / life.perMeter };
        return [{ light, life, at, middle, away: far({ life, middle }) }];
      })
      .sort((a, b) => a.away - b.away || a.light.seed - b.light.seed);
    for (const { light, life, middle, away, at } of due) {
      if (posts.size >= ENFORCER.most) {
        const [last] = [...posts].sort((a, b) => far(b[1]) - far(a[1]));
        if (far(last![1]) < away + ENFORCER.further) return;
        this.release(last![1]);
        posts.delete(last![0]);
      }
      const { seed } = light;
      posts.set(signalIdentity(seed, false), {
        ...{ light, life, seed, middle, box: at.radius, stripes: stripesNear(life, middle) },
        runs: { a: runOf(at.a, 0), b: runOf(at.b, at.a) },
        ...{ phase: 'called', since: 0, began: clock, within: 0, waits: 0, tries: 0 },
        ...{ corners: [], calls: [], inside: { to: middle, pace: ENFORCER.pace.enters, stay: Infinity } }, // prettier-ignore
        ...{ waited: [], opened: clock, until: clock, moves: false, away: 0 },
        ...{ ways: { a: new Ways(), b: new Ways() }, came: {} },
        ...{ looked: -Infinity, spoke: -Infinity, thanked: -Infinity, words: 0 },
      });
    }
  }

  /** How far one is by now, `dt` seconds later; false once nobody directs the junction any more. */
  private goesOn(post: Post, dt: number, dark: boolean): boolean {
    const { world } = this,
      { outings } = world;
    const found = this.find(post.light);
    if (!found) {
      post.away += dt;
      return post.away < ENFORCER.away;
    }
    post.away = 0;
    if (found.life !== post.life) this.moveTo(post, found.life);
    post.since += dt;
    const clock = world.clock();
    if (!dark && !this.over(post)) return false;
    if (post.phase === 'clears' && clock - post.began > ENFORCER.duty) {
      post.began = clock;
      return this.again(post);
    }
    let seen: Passer[] | undefined;
    const passers = () => (seen ??= this.passers(post));
    // Whoever comes is reckoned with before anyone directs them.
    if (post.phase !== 'goes' && clock - post.looked >= ENFORCER.looks) {
      post.looked = clock;
      this.look(post, passers());
    }
    const { how } = post;
    if (how?.state === 'lost') return this.again(post);
    switch (post.phase) {
      case 'called':
        this.calls(post, passers());
        break;
      case 'comes':
        if (how!.state === 'there') this.halts(post, passers());
        else if (post.since > ENFORCER.patience) return this.again(post);
        break;
      case 'halts':
        if (post.since < ENFORCER.halts) break;
        post.next = this.choose(post, passers());
        post.inside.to = post.spot = this.spotFor(post, post.next, passers());
        post.work = undefined;
        {
          const [more, times] = ENFORCER.held;
          post.within = more + (times * dist(how!, post.spot)) / ENFORCER.pace.enters;
        }
        outings.onward(how!);
        this.becomes(post, 'enters');
        break;
      case 'enters':
        // One whom the visitor holds has to do it from the curb.
        if (how!.state === 'there' && (how!.stop || how!.held)) this.becomes(post, 'clears');
        else if (how!.stop && post.since > post.within) {
          // A vehicle stands in their way that won't move on before they direct it.
          outings.settle(how!);
          post.spot = undefined;
          this.becomes(post, 'clears');
        }
        break;
      case 'clears':
        this.clears(post, dt, passers());
        break;
      case 'waves':
        this.waves(post, dt, passers);
        break;
      case 'leaves':
        // The power was back only for a moment.
        if (dark) {
          this.halt(post);
          this.becomes(post, 'clears');
          break;
        }
        if (post.since >= ENFORCER.restored && post.since - dt < ENFORCER.restored)
          world.voices.says(how!, { profile: 'junction', act: 'restored' }, 'happy');
        if (post.since < ENFORCER.leaves) break;
        outings.recall(how!);
        world.voices.feels(how!, sample(post.seed, post.words, WORDS) < 0.5 ? 'wave' : 'thumbs');
        this.becomes(post, 'goes');
        break;
      case 'goes':
        // If it goes dark again meanwhile, another one comes.
        if (!how!.out || (dark && post.since > 2)) return false;
    }
    if (post.how) {
      const { work, heading } = post;
      outings.act(post.how, { work, heading, wand: this.wand }, dt);
    }
    return true;
  }
  /** Another tile has the place now, as the map is seen from closer or further away: they are there, too. */
  private moveTo(post: Post, life: TileLife) {
    const { x, y, scale } = metricFrame(post.life, life);
    const there = (p: Point): Point => ({ x: x + p.x * scale, y: y + p.y * scale });
    const { how, phase } = post;
    post.middle = there(post.middle);
    Object.assign(post, { life, stripes: stripesNear(life, post.middle), corners: [], calls: [] });
    post.ways = { a: new Ways(), b: new Ways() };
    post.spot = undefined;
    if (!how) return;
    this.world.outings.dismiss(how);
    if (phase === 'goes') return;
    if (phase === 'comes') {
      post.how = undefined;
      this.becomes(post, 'called');
      return;
    }
    const to = there(how);
    this.send(post, to, [{ to, pace: ENFORCER.pace.enters, stay: Infinity }]);
    if (phase === 'halts' || phase === 'enters') this.becomes(post, 'clears');
  }
  private becomes(post: Post, phase: Post['phase']) {
    post.phase = phase;
    post.since = 0;
  }
  /** The lights have power again: whoever stands there says so; false if nobody has come yet. */
  private over(post: Post): boolean {
    const { phase, how } = post;
    if (phase === 'leaves' || phase === 'goes') return true;
    if (!how) return false;
    if (how.state !== 'there') {
      this.world.outings.recall(how);
      this.becomes(post, 'goes');
      return true;
    }
    // Everybody has amber and then red now.
    this.stops(post);
    this.becomes(post, 'leaves');
    return true;
  }
  /** Whoever was to come is lost: someone else will. */
  private again(post: Post): boolean {
    this.release(post);
    const [soon, later] = ENFORCER.again;
    post.waits = this.world.clock() + (++post.tries % ENFORCER.tries ? soon : later);
    post.how = post.spot = post.work = post.heading = undefined;
    this.becomes(post, 'called');
    return true;
  }

  /** The vehicles near a junction. */
  private passers({ light, life: here, middle, box }: Post): Passer[] {
    const { world } = this,
      found: Passer[] = [];
    const near = ENFORCER.sees + 2 * box + 10;
    for (const life of world.tiles()) {
      const { perMeter } = life;
      const { x: dx, y: dy, scale } = metricFrame(life, here);
      const [x, y] = [((middle.x - dx) / scale) * perMeter, ((middle.y - dy) / scale) * perMeter];
      for (const m of life.movers) {
        if (m.kind !== 'vehicle' || !m.vehicle) continue;
        if (Math.abs(m.x - x) > near * perMeter || Math.abs(m.y - y) > near * perMeter) continue;
        if (!world.shown(life, m)) continue;
        const [hull] = life.groundBodies(m);
        const body = { ...hull!, x: dx + hull!.x * scale, y: dy + hull!.y * scale };
        const at = life.signals.approach(m, light.seed, light.midBlock);
        const v = (m.v ?? m.speed) / perMeter;
        const inside = !at && hullGap(middle, body) < box;
        found.push({
          ...{ life, m, body, v, ahead: at?.ahead ?? 0, inside },
          ...(at && { street: at.group }),
        });
      }
    }
    return found;
  }
  /** The hulls of a vehicle all along its way through the junction, as far as that is settled. */
  private wayOf({ life: here, middle, box }: Post, { life, m, body, ahead }: Passer): Body[] {
    const { x: dx, y: dy, scale } = metricFrame(life, here);
    const { length, width } = body;
    const way: Body[] = [];
    for (const one of life.wayAhead(m, Math.max(0, ahead) + length + 2 * box + 4))
      for (let t = 0; t < one.length; t++) {
        const [x, y] = [dx + (one.x + one.hx * t) * scale, dy + (one.y + one.hy * t) * scale];
        if (Math.hypot(x - middle.x, y - middle.y) < box + ENFORCER.edge + length / 2)
          way.push({ x, y, hx: one.hx, hy: one.hy, length, width });
      }
    return way;
  }
  /** Notes who comes by which way. */
  private look(post: Post, passers: readonly Passer[]) {
    for (const passer of passers) {
      const { street, ahead, m } = passer;
      if (!street || ahead > ENFORCER.wants) continue;
      post.came[street] = { hx: m.hx, hy: m.hy };
      const exit = m.routing?.plan?.exit ?? m.junctionRoute?.exits[0] ?? m.next;
      const lane = Math.round(2 * passer.life.offsetOf(m));
      post.ways[street].note(
        `${m.line}/${m.dir}/${exit}/${lane}/${m.vehicle}`,
        this.wayOf(post, passer),
      );
    }
  }
  /** Where to stand while a street has its turn. */
  private spotFor(post: Post, street: Street, passers: readonly Passer[]): Point {
    const { how, middle, box, stripes } = post;
    const from = how ? { x: how.x, y: how.y } : middle;
    const stand = passers.filter(({ v }) => v < ENFORCER.standing).map(({ body }) => body),
      free = this.freeNear(post);
    return spotIn(
      { middle, from, reach: box + 2.5 },
      [...post.ways[street].bodies()],
      stand,
      (at) => !stripes.some((body) => hullGap(at, body) < 0.5) && free(at, SPOT.least, true),
    );
  }
  /** Tells where near a junction someone could stand, beside its stalls and parked vehicles. */
  private freeNear({ life, middle, box }: Post) {
    const [, curb] = ENFORCER.curb;
    const near = this.world
      .fixed(life)
      .filter((body) => dist(body, middle) < box + curb + body.length);
    return (at: Point, side: number, street?: boolean) => {
      const room = side / 2 + ENFORCER.arms;
      return this.world.open(life, at, side, street) && gapTo(at, near, room) > room;
    };
  }

  /** Someone sets out, as soon as anyone waits for them. */
  private calls(post: Post, passers: readonly Passer[]) {
    const { light, life, middle, box, seed } = post,
      { world } = this,
      { outings } = world;
    const clock = world.clock(),
      since = clock - light.since;
    const [soon, late] = ENFORCER.sets,
      { doors } = ENFORCER;
    if (!post.corners.length) {
      const free = this.freeNear(post);
      post.corners = cornersOf(middle, box, (at) => free(at, 1));
      const first = Math.floor(sample(seed, 0, FROM) * post.corners.length);
      const sides = [first, first + Math.floor(post.corners.length / 2)];
      post.calls = sides.flatMap((i) => {
        const at = post.corners[i % post.corners.length];
        return at ? [outings.callOut(life, at, doors.reach)] : [];
      });
      // No corner is free: they come by the street.
      if (!post.corners.length) post.corners = [middle];
    }
    const waiting = passers.filter(({ street, v }) => street && v < ENFORCER.standing).length;
    if (clock < post.waits || since < (waiting >= ENFORCER.queue ? soon : late)) return;
    if (!post.calls.every((call) => call.doors) && since < late + ENFORCER.asks) return;

    const roll = (i: number) => 4 * sample(seed, 8 * post.tries + i, FROM);
    const from =
      post.calls
        .flatMap((call) => call.doors ?? [])
        .map((at, i) => ({ at, far: dist(at, middle), roll: roll(i) }))
        .filter(({ far }) => far >= doors.from && far <= doors.to)
        .sort(
          (a, b) => Math.abs(a.far - doors.best) + a.roll - Math.abs(b.far - doors.best) - b.roll,
        )
        .at(0)?.at ?? this.curbNear(post);
    const edge = post.corners.reduce((a, b) =>
      dist(from, a) + dist(a, middle) <= dist(from, b) + dist(b, middle) ? a : b,
    );
    this.send(post, from, [{ to: edge, pace: ENFORCER.pace.comes, stay: Infinity }, post.inside]);
    this.becomes(post, 'comes');
  }
  private send(post: Post, { x, y }: Point, stops: OutingStop[]) {
    post.how = this.world.outings.send({
      ...{ life: post.life, seed: (post.seed + 7919 * post.tries) >>> 0, from: { x, y }, stops },
      ...{ pace: ENFORCER.pace.goes, who: 'crew', slim: true },
      looks: [{ figure: 'adult', kind: 'enforcer' }],
      label: 'Traffic enforcer (simulated)',
    });
  }
  /** Where nobody notices that someone turns up: by the side of one of the streets, some way off. */
  private curbNear(post: Post): Point {
    const { middle, corners, seed, tries } = post,
      free = this.freeNear(post);
    const [near, far] = ENFORCER.curb;
    const first = 24 * sample(seed, tries, FROM);
    for (let r = far; r >= near; r -= 2)
      for (let i = 0; i < 24; i++) {
        const turn = ((first + i) * Math.PI) / 12;
        const at = (more: number) => ({
          x: middle.x + (r + more) * Math.cos(turn),
          y: middle.y + (r + more) * Math.sin(turn),
        });
        if (free(at(0), 1) && free(at(-3), 1, true)) return at(0);
      }
    return corners[0]!;
  }

  /** Nobody goes from now on. */
  private halt({ light }: Post) {
    const now = this.world.clock();
    this.world.direct(light, { since: now, until: now });
  }
  /** Has everybody stop, from the edge of the street. */
  private halts(post: Post, passers: readonly Passer[]) {
    this.halt(post);
    post.turn = post.next = this.choose(post, passers);
    this.stops(post, passers);
    post.turn = undefined;
    post.until = this.world.clock() - SIGNAL.amber;
    this.says(post, 'stop', 1);
    this.becomes(post, 'halts');
  }
  /** They turn to the street whose turn it was, with the palm of their hand up. */
  private stops(post: Post, passers: readonly Passer[] = []) {
    const { turn, how } = post;
    const [first] = passers
      .filter(({ street }) => street === turn)
      .sort((a, b) => a.ahead - b.ahead || a.m.rank - b.m.rank);
    const came = turn && (first ? { hx: first.m.hx, hy: first.m.hy } : post.came[turn]);
    post.work = 'halt';
    // Those on their way come from where they are to be seen from the curb.
    if (first && !how!.stop) post.heading = headingTo(how!, first.body);
    else if (came) post.heading = back(came);
  }

  /** Whether anybody comes by a street. */
  private wants(passers: readonly Passer[], of: Street) {
    return passers.some(({ street, ahead }) => street === of && ahead < ENFORCER.wants);
  }
  /** How many are in line for a street, on the longer of its two sides. */
  private line({ runs }: Post, passers: readonly Passer[], of: Street) {
    const sides = [0, 0];
    for (const { street, m, life } of passers)
      if (street === of)
        sides[+same(m, runs[of])]! += (life.geo.widths[m.line] || 0) < ENFORCER.turn.abreast ? 1 : 0.5; // prettier-ignore
    return Math.max(...sides);
  }
  /** Whose turn is next: at first where most of them wait, and then by turns. */
  private choose(post: Post, passers: readonly Passer[]): Street {
    const urgent = (of: Street) => passers.some(({ street, m }) => street === of && isUrgent(m));
    if (urgent('a') !== urgent('b')) return urgent('a') ? 'a' : 'b';
    const { turn } = post;
    if (turn) return other(turn);
    return this.line(post, passers, 'a') >= this.line(post, passers, 'b') ? 'a' : 'b';
  }

  /** Everybody stands: they go to where they stand for the next street, and let it go. */
  private clears(post: Post, dt: number, passers: readonly Passer[]) {
    const { how, until } = post;
    const [least, most] = ENFORCER.clear;
    const red = this.world.clock() - until - SIGNAL.amber;
    if (how!.state !== 'there' || red < 0) return;
    post.next ??= this.choose(post, passers);
    post.spot ??= this.spotFor(post, post.next, passers);
    const there = this.goesTo(post, dt, passers);
    const empty = !passers.some(({ inside }) => inside);
    if ((there && empty && red >= least) || red >= most) this.opens(post, passers);
  }
  private opens(post: Post, passers: readonly Passer[]) {
    const { light, next, runs, came } = post,
      { turn } = ENFORCER,
      clock = this.world.clock();
    const street = next!;
    const { first, each, least, most } = turn;
    const lasts = clamp(first + each * this.line(post, passers, street), least, most);
    post.turn = street;
    post.next = post.spot = undefined;
    post.opened = clock;
    post.until = clock + lasts;
    this.world.direct(light, { go: street, since: clock, until: post.until });
    const heads = passers.filter((one) => one.street === street).map(({ m }) => m);
    post.waited = heads;
    const along = heads[0] ?? came[street] ?? runs[street];
    const both = heads.some((one) => !same(one, along));
    const heading = beside({ hx: along.hx, hy: along.hy });
    // Whoever waves both ways may as well face the other side.
    post.heading = both && post.heading && !same(heading, post.heading) ? back(heading) : heading;
    post.work = heads.length ? (both ? 'beckon-both' : 'beckon') : undefined;
    if (heads.length) this.says(post, 'go', ENFORCER.words.go);
    this.becomes(post, 'waves');
  }
  /** One street has its turn. */
  private waves(post: Post, dt: number, seen: () => readonly Passer[]) {
    const { world } = this,
      clock = world.clock(),
      { turn: of, how, light } = post;
    const turn = of!;
    if (how!.state !== 'there') return;
    // Before the step in which it would be over.
    if (clock + 0.15 >= post.until) {
      const passers = seen();
      const on = clock - post.opened > ENFORCER.turn.people && this.peopleWait(post);
      const stuck = how!.held && !this.fitsIn(post, other(turn));
      const { more, yet, most } = ENFORCER.turn;
      const still = passers.filter(({ street, m }) => street === turn && post.waited.includes(m));
      const none = still.length > 0 && still.length === post.waited.length;
      const later = none && clock - post.opened + yet <= most;
      if (stuck || later || (!on && !this.wants(passers, other(turn)))) {
        post.until += later ? yet : more;
        world.direct(light, { go: turn, since: post.opened, until: post.until });
        return;
      }
      this.stops(post, passers);
      this.says(post, 'stop', ENFORCER.words.stop);
      post.spot = undefined;
      this.becomes(post, 'clears');
      return;
    }
    if (post.looked === clock) {
      const passers = seen();
      const { after, apart, chance } = ENFORCER.thanks;
      if (
        post.since >= ENFORCER.waves &&
        !passers.some(({ street, ahead }) => street === turn && ahead < ENFORCER.easy)
      )
        post.work = undefined;
      if (this.inTheWay(post, passers)) post.spot = this.spotFor(post, turn, passers);
      if (post.since >= after && clock - post.thanked >= apart) {
        const [one] = passers
          .filter(({ inside, v }) => inside && v > 1)
          .sort((a, b) => hullGap(how!, a.body) - hullGap(how!, b.body));
        if (one) {
          const roll = sample(post.seed, post.words++, THANKS);
          post.thanked = clock;
          if (roll < chance)
            world.voices.drives(one.life, one.m, roll < chance / 2 ? 'thumbs' : 'happy');
        }
      }
    }
    if (post.spot && this.goesTo(post, dt, seen())) post.spot = undefined;
  }
  /** Whether someone on foot waits to cross the street that has its turn. */
  private peopleWait({ life, middle, box }: Post) {
    const near = (box + 10) * life.perMeter;
    const [x, y] = [middle.x * life.perMeter, middle.y * life.perMeter];
    return life.movers.some(
      (m) => m.crossingWait?.waiting && Math.abs(m.x - x) < near && Math.abs(m.y - y) < near,
    );
  }
  /** Whether they stand clear of every way of a street. */
  private fitsIn({ how, ways }: Post, street: Street) {
    return gapTo(how!, ways[street].bodies(), SPOT.least) > SPOT.least;
  }
  /** Whether anyone who goes now would have to stop for them. */
  private inTheWay(post: Post, passers: readonly Passer[]) {
    return passers.some(
      (one) =>
        (one.inside || (one.street === post.turn && one.ahead < ENFORCER.aside)) &&
        gapTo(post.how!, this.wayOf(post, one), ENFORCER.keeps) <= ENFORCER.keeps,
    );
  }

  /** They walk to where they are to stand, past nobody who is about to drive there; true at the end. */
  private goesTo(post: Post, dt: number, passers: readonly Passer[]): boolean {
    const { outings } = this.world;
    const how = post.how!,
      to = post.spot!;
    if (how.held) return true;
    const far = dist(how, to),
      { hx, hy } = post.heading ?? how;
    const rests = () => {
      if (post.moves) outings.follow(how, { x: how.x, y: how.y, hx, hy }, dt);
      post.moves = false;
    };
    if (far < 0.05) {
      rests();
      return true;
    }
    if (!this.mayStep(post, headingTo(how, to)!, Math.min(far, 0.4), passers)) {
      rests();
      return far < 0.3;
    }
    if (far > ENFORCER.sidestep) {
      post.work = undefined;
      post.heading = headingTo(how, to);
    }
    outings.follow(how, { ...to, ...(post.heading ?? { hx, hy }) }, dt);
    post.moves = true;
    return far < 0.3;
  }
  private mayStep(post: Post, { hx, hy }: Heading, far: number, passers: readonly Passer[]) {
    const { keeps, ahead, standing } = ENFORCER;
    const how = post.how!,
      to = { x: how.x + hx * far, y: how.y + hy * far };
    return passers.every((one) => {
      const { body, v } = one;
      const reach = v * ahead + body.length;
      if (hullGap(to, body) > reach) return true;
      const hulls = v < standing ? [body] : [body, ...this.wayOf(post, one).filter((b) => dist(b, body) < reach)]; // prettier-ignore
      const gap = gapTo(to, hulls);
      // Whoever stands too close already may get out of their way.
      return gap >= keeps || gap > gapTo(how, hulls);
    });
  }

  /** A word from them, if it isn't too soon after the last. */
  private says(post: Post, act: 'stop' | 'go', chance: number) {
    const clock = this.world.clock();
    if (clock - post.spoke < ENFORCER.words.apart) return;
    if (sample(post.seed, post.words++, WORDS) >= chance) return;
    post.spoke = clock;
    this.world.voices.says(
      post.how!,
      { profile: 'junction', act },
      act === 'stop' ? 'halt' : 'thumbs',
    );
  }
}

/** The stripes round the middle of a junction. */
function stripesNear({ pedestrianCrossings }: TileLife, middle: Point): Body[] {
  const { controlledAssociations, uncontrolledAssociations } = pedestrianCrossings;
  const near = new Set<Body>();
  for (const lines of [controlledAssociations, uncontrolledAssociations])
    for (const crossings of lines.values())
      for (const { body } of crossings) if (dist(body, middle) < 30) near.add(body);
  return [...near];
}
/** Where one gets from the walks into the street, all round a junction. */
function cornersOf(middle: Point, box: number, free: (at: Point) => boolean): Point[] {
  const corners: Point[] = [];
  for (let i = 0; i < 16; i++) {
    const [x, y] = [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)];
    for (let r = Math.max(3, box - 2); r <= box + ENFORCER.edge; r++) {
      const at = { x: middle.x + x * r, y: middle.y + y * r };
      if (!free(at)) continue;
      corners.push(at);
      break;
    }
  }
  return corners;
}
