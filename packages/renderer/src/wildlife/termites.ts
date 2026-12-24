/**
 * Winged termites (SPEC.md §4 "Wildlife"). On some evenings of the wet months they leave their nests as
 * the light goes and fly to the streetlights, where they whirl in the light until they drop their wings
 * and walk off in pairs. Which evenings, a city's pack says by month (climate.ts). Where each of them
 * is follows from the shared time and a hash; only how they gather, take fright and move to the next
 * lamp when theirs goes out is the visitor's own.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import { LampState } from '../life/lights';
import { ramp } from '../life/sky';
import type { LampFixture } from '../power/lamps';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { SharedTime } from './fliers';
import { smooth } from './roost-trees';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const TERMITES = {
  /** No lamp has any before the first of these zooms; from the second they are all out. */
  zoom: [16.8, 17],
  /** The lamps in view that have some, and the marks on screen for all that fly and all that lies there, at most. */
  lamps: 24,
  marks: { air: 600, ground: 200 },
  /** How many circle one lamp at most, and what share of the characters they are over they take. */
  count: 60,
  room: 0.85,
  /** So many lamps have only so large a share of that, and the others from here to here. */
  few: { lamps: 0.2, share: [0.2, 0.35] },
  size: [0.65, 1],
  /** How far out they circle, m, but from afar so many characters, up to so many m: lamps are some 30 m apart. */
  reach: 4.2,
  least: { characters: 4.2, m: 8 },
  /** They keep off the lamp itself, or nobody would see what they fly to: m, but at least so many characters. */
  clear: [0.8, 2.2, 1.2],
  /** How far out that takes the nearest of them, as a share of it; the more of them, the nearer. */
  near: 0.28,
  crowding: 2.1,
  /** m/s. */
  speed: [2, 3.6],
  /** Changes of its wings a second. */
  beats: [3.4, 5.6],
  /** How long one stays at its lamp, s, how long it takes to come and to go, and how far out from. */
  stays: [18, 42],
  comes: 3,
  dark: 8,
  /** The share of them that fall instead: how long that takes, and how long they lie there, s. */
  falls: { share: 0.35, seconds: 1.3, lies: 2.5 },
  /** How long all of them take to gather, and to leave, s. */
  gather: 8,
  leave: 3,
  /**
   * When their lamp goes out they fly to the next one that burns, if it is this near, m: how long that
   * takes, and how long the last one waits, s. There they are guests: so many swarms at most, and only
   * so large a share of them stays, the others leaving within so many s.
   */
  next: { m: 60, seconds: [1.9, 3.1], waits: 0.8, swarms: 2, stay: 0.4, thins: 12 },
  /** A click this near makes them burst apart, m: how far, and how soon they do and are back, a second. */
  burst: { near: 9, far: [2.5, 7], out: 9, back: 1.5, lasts: 0.35 },
  /** The wings they drop: how far round the lamp, m, how many, what share of the ground, and how soon, s. */
  wings: { ring: [0.8, 6], count: 40, room: 0.2, tall: 1.7, seconds: 240, there: 0.6, gone: 12 },
  /** Those that walk off in pairs: from what size of the characters on, m, how many, where, and m/s. */
  pairs: { wide: 0.6, count: 2, ring: [1.2, 3], speed: 0.14 },
} as const;

/**
 * The two looks of each by how it holds its wings, the thinnest first; none of a window's `"*+`, which
 * shines as golden. From afar only so many of the kinds are thin, or there would be little to see.
 */
const LOOKS = ["'`", ",'", "v'", '^`', 'v^', '^v', 'v^', 'xv'] as const;
const AFAR = { wide: 0.8, from: 2 } as const;
/** From the lamp out into the dark: how far, in reaches, and what color they have there. */
const COLORS = [
  [0, 0xfff0bc],
  [0.5, 0xffdb8c],
  [0.95, 0xdda25a],
  [1.4, 0x966a3d],
  [2.4, 0x4a3524],
] as const;
/** So many steps from one end of that to the other. */
const TONES = 48;
const FARTHEST = COLORS.at(-1)![0];
/** The least bright they get on their way over a dark street to the next lamp. */
const ON_THE_WAY = 0.9;
/** Shed wings, and those that have shed them. */
const WINGS = [0xf4e2b4, 0xdcc48f, 0xb79d6e] as const;
const WALKER = 0xd08a52;

const TAU = 2 * Math.PI;
/** Lamps are no closer than 12 m, but a tile's edge may hold the same one twice, m. */
const SAME = 3;
/** Lamps so far out of view keep theirs, which come and go over its edge, m. */
const SPARE = 9;
const NOTHING: Wild = {};
const NONE: readonly LampSwarm[] = [];

const mixedOf = (a: number, b: number, share: number) =>
  [16, 8, 0].reduce(
    (out, shift) =>
      out * 256 + Math.round(between([(a >> shift) & 255, (b >> shift) & 255], share)),
    0,
  );
const TONE = Array.from({ length: TONES + 1 }, (_, i) => {
  const far = (FARTHEST * i) / TONES;
  const next = Math.max(
    1,
    COLORS.findIndex(([from]) => from >= far),
  );
  const [[from, a], [to, b]] = [COLORS[next - 1]!, COLORS[next]!];
  return mixedOf(a, b, (far - from) / (to - from));
});
/** The color of one so far from the light, in reaches. */
const toneAt = (far: number) => TONE[Math.min(TONES, Math.floor((far / FARTHEST) * TONES))]!;

/** How far out they circle where a character is so wide, m. */
function reachOf(wide: number) {
  const { reach, least } = TERMITES;
  return Math.max(reach, Math.min(least.m, least.characters * wide));
}

/** What says whether they fly this evening. */
export type Evening = {
  /** The share of its evenings on which they do, January first; absent means they never do. */
  months?: readonly number[] | undefined;
  /** The month the map shows, 1–12, and whether the visitor picked it. */
  month: number;
  chosen: boolean;
  /** The city's day, and a number of its own. */
  day: number;
  seed: number;
};
/** From where on a month that is picked by hand has them every evening: that is what it is picked for. */
const OFTEN = 0.1;
/** Whether they fly on this evening: the same for every visitor. */
export function flightEvening({ months, month, chosen, day, seed }: Evening): boolean {
  const share = months?.[month - 1] ?? 0;
  return (chosen && share > OFTEN) || sample(seed, day, 71) < share;
}
/** How many of them are out on such an evening, 0-1: from dusk on for some two hours, and not in the rain. */
export function flightNow({
  evening,
  sunAltitude,
  minutes,
  rain,
}: {
  evening: boolean;
  sunAltitude: number;
  minutes: number;
  rain: number;
}): number {
  if (!evening || minutes < 12 * 60) return 0;
  return ramp(sunAltitude, -2, -4) * ramp(sunAltitude, -28, -22) * ramp(rain, 0.4, 0.2);
}

/** Meters east and south of its lamp. */
type Spot = [east: number, south: number];
/** One of a swarm. */
type Flier = {
  /** Two circles, one on the other, and a flutter: how large, as shares of the reach, how fast, and from where. */
  big: number;
  small: number;
  paces: readonly [number, number, number];
  starts: readonly [number, number, number];
  look: number;
  beats: number;
  stays: number;
  own: number;
  /** Its place in the order in which they come, and the way it comes from, rad. */
  waits: number;
  way: number;
  bursts: number;
  flight: number;
  /** Where the middle of its circles is, and where that was when it last had to move. */
  seat: Spot;
  from: Spot;
};
function flierOf(seed: number, i: number): Flier {
  const own = (tag: number) => sample(seed, i, tag);
  const { near, crowding, reach, speed } = TERMITES;
  const round = near + (1 - near) * own(1) ** crowding;
  const big = round * between([0.64, 0.84], own(2));
  const pace = Math.min(2.6, between(speed, own(3)) / (round * reach)) * (own(4) < 0.5 ? 1 : -1);
  return {
    big,
    small: round - big,
    // The other way round, so that it goes in and out between the light and the dark.
    paces: [pace, -pace * between([1.3, 2.3], own(5)), between([4.5, 7], own(6))],
    starts: [TAU * own(7), TAU * own(8), TAU * own(9)],
    look: own(10),
    beats: between(TERMITES.beats, own(11)),
    stays: between(TERMITES.stays, own(12)),
    own: own(13),
    waits: own(14),
    way: TAU * own(15),
    bursts: between(TERMITES.burst.far, own(16)),
    flight: between(TERMITES.next.seconds, own(17)),
    seat: [0, 0],
    from: [0, 0],
  };
}

/** What a swarm is drawn by, besides itself: how many fly, and how many wings lie, at a lamp that has the most. */
type Room = { air: number; ground: number };

/** A streetlight that is not broken. */
type Light = { lamp: LampFixture; at: LngLat };
/** A lamp with its swarm, for whoever else goes by them: how much of one there is, 0-1. */
export type LampSwarm = { key: string; at: LngLat; strength: number };

/** Those of one lamp. */
class Cloud {
  /** Its lamp, unless that is gone from the map. */
  light: Light | undefined;
  burns = false;
  /** The share of them that has come, of those there is room for. */
  out = 0;
  /** The share of the wings that lie there. */
  shed = 0;
  /** The swarm whose lamp they are at: this one, or a neighbor while theirs is out. */
  host: Cloud | undefined = this;
  strength = 0;
  readonly key: string;
  /** How many it has beside others. */
  readonly size: number;
  readonly touches: readonly LiveTouch[];
  /** Where a place is, m from the lamp. */
  readonly to: (at: LngLat) => Spot;
  private readonly seed: number;
  private readonly fliers: Flier[] = [];
  /** Where the lamp is that they circle, and since when, s. */
  private goal: Spot = [0, 0];
  private moved = -Infinity;
  /** A burst: from where, until when it drives them out, and how far they are, 0-1. */
  private bang: Spot = [0, 0];
  private until = -Infinity;
  private apart = 0;

  constructor(
    readonly at: LngLat,
    id: number,
    private readonly room: Room,
  ) {
    const [lng, lat] = at;
    this.key = at.join();
    this.seed = Math.imul(Math.round(lng * 1e5), 0x9e3779b1) ^ Math.round(lat * 1e5);
    const own = (tag: number) => sample(this.seed, 0, tag);
    const { few, size } = TERMITES;
    this.size = own(31) < few.lamps ? between(few.share, own(32)) : between(size, own(32));
    const { to } = localMetricProjection([lng, lat]);
    this.to = (place) => {
      const [east, north] = to(place);
      return [east, -north];
    };
    const touch = { id, at, age: 0, seconds: Infinity };
    const low = { ...touch, layer: 'ground', under: true } as const;
    this.touches = [
      { ...low, draw: (pen) => this.wings(pen) },
      { ...low, glides: true, loose: true, draw: (pen) => this.pairs(pen) },
      { ...touch, layer: 'over', glides: true, loose: true, draw: (pen) => this.fly(pen) },
    ];
  }

  get moving() {
    return this.touches[0]!.age - this.moved < TERMITES.next.waits + TERMITES.next.seconds[1];
  }

  /** They go to another lamp, or come home. */
  go(to: Cloud, now: number) {
    this.host = to;
    this.goal = this.to(to.at);
    this.moved = now;
    for (const { from, seat } of this.fliers) [from[0], from[1]] = seat;
  }
  /** Something frightened them there, if it was near enough. */
  scare(at: LngLat, now: number) {
    const [x, y] = this.to(at);
    const [east, south] = this.goal;
    if (Math.hypot(x - east, y - south) > TERMITES.burst.near) return;
    this.bang = [x, y];
    this.until = now + TERMITES.burst.lasts;
  }

  /** On to `now`; `most` of them are to be there, 0-1. */
  step(now: number, dt: number, most: number) {
    const { gather, leave, next, burst, wings } = TERMITES;
    const home = this.host === this && this.burns;
    const guests = !home && !!this.host && this.out > 0;
    const aim = home ? most : guests ? Math.min(this.out, next.stay * most) : 0;
    // As guests they stay together until they are there.
    const down = guests && most ? (this.moving ? 0 : dt / next.thins) : dt / leave;
    this.out = Math.max(this.out - down, Math.min(this.out + dt / gather, aim));
    const strength = home ? this.out : 0;
    this.strength += Math.max(-dt / leave, Math.min(dt / gather, strength - this.strength));
    this.shed = Math.max(
      0,
      Math.min(
        1,
        this.shed + (most ? (home ? (dt * this.out) / wings.seconds : 0) : -dt / wings.gone),
      ),
    );
    const scared = now < this.until;
    this.apart += (+scared - this.apart) * (1 - Math.exp(-dt * (scared ? burst.out : burst.back)));
    for (const touch of this.touches) touch.age = now;
  }

  /** Has the first `count` go on to where their lamp is by `now`. */
  private seats(count: number, now: number) {
    const { fliers, goal } = this;
    for (let i = fliers.length; i < count; i++) {
      const one = flierOf(this.seed, i);
      one.seat = [...goal];
      one.from = [...goal];
      fliers.push(one);
    }
    const age = now - this.moved;
    const { waits, seconds } = TERMITES.next;
    const done = age > waits + seconds[1] + 1;
    for (const { seat, from, flight, own } of fliers) {
      if (seat[0] === goal[0] && seat[1] === goal[1]) continue;
      const on = done ? 1 : ramp(age, waits * own, waits * own + flight);
      const [east, south] = [goal[0] - from[0], goal[1] - from[1]];
      const [k, aside] = [smooth(on), 0.12 * (2 * own - 1) * Math.sin(Math.PI * on)];
      seat[0] = on < 1 ? from[0] + east * k - south * aside : goal[0];
      seat[1] = on < 1 ? from[1] + south * k + east * aside : goal[1];
    }
  }

  private fly({ age, wide, tall, mark }: Pen) {
    const count = Math.round(this.room.air * this.size);
    const thin = wide > AFAR.wide ? AFAR.from : 0;
    if (!this.out || !count) return;
    const { reach: circle, clear, gather, comes, dark, falls } = TERMITES;
    this.seats(count, age);
    const { bang, apart, goal, out } = this;
    const reach = reachOf(wide);
    const [coreX, coreY] = [
      Math.max(clear[0], clear[1] * wide),
      Math.max(clear[0], clear[2] * tall),
    ];
    for (let i = 0; i < count; i++) {
      const one = this.fliers[i]!;
      const { paces, starts, stays, own, seat } = one;
      // How far it has come with the others, and how long it has been here itself.
      const here = Math.min(1, (out * gather - one.waits * (gather - comes)) / comes);
      if (here <= 0) continue;
      const lives = age / stays + own;
      const life = Math.floor(lives);
      const since = (lives - life) * stays;
      const left = stays - since;
      const dice = sample(this.seed, i, 200 + life);
      const falling = dice < falls.share;
      let at = age,
        gone = (1 - here) ** 2,
        low = 0;
      if (since < comes) gone = Math.max(gone, (1 - since / comes) ** 2);
      else if (falling) {
        const { seconds, lies } = falls;
        const fell = seconds + lies - left;
        if (fell > 0) {
          // Slower and slower, until it lies still.
          low = Math.min(1, fell / seconds);
          at = age - fell + seconds * (low - (low * low) / 2);
        }
      } else if (left < comes) gone = Math.max(gone, (1 - left / comes) ** 2);
      const flutter = starts[2] + at * paces[2];
      const [a, b] = [starts[0] + at * paces[0], starts[1] + at * paces[1]];
      let x = reach * (one.big * Math.cos(a) + one.small * Math.cos(b) + 0.05 * Math.cos(flutter)),
        y = reach * (one.big * Math.sin(a) + one.small * Math.sin(b) + 0.05 * Math.sin(1.3 * flutter)); // prettier-ignore
      const clears = Math.sqrt(1 + 1 / ((x / coreX) ** 2 + (y / coreY) ** 2 + 0.01));
      x *= clears;
      y *= clears;
      if (gone) {
        const [way, far] = [one.way + 9 * dice, gone * Math.max(dark, 1.5 * reach)];
        x += Math.cos(way) * far;
        y += Math.sin(way) * far;
      }
      x += seat[0];
      y += seat[1];
      if (apart > 0.01) {
        const [east, south] = [x - bang[0], y - bang[1]];
        const push = (apart * one.bursts * (reach / circle)) / (Math.hypot(east, south) + 0.8);
        x += east * push;
        y += south * push;
      }
      const off = Math.hypot(x - goal[0], y - goal[1]) / reach;
      const astray = Math.hypot(seat[0] - goal[0], seat[1] - goal[1]) > 1;
      const tone = astray ? Math.min(off, ON_THE_WAY) : off;
      // Each beats its wings in a time of its own, or the whole swarm would blink.
      const glyph =
        low === 1
          ? ','
          : LOOKS[thin + Math.floor(one.look * (LOOKS.length - thin))]![
              Math.floor(age * one.beats + 9 * own) & 1
            ]!;
      mark(glyph, x / wide, y / tall, toneAt(tone + 1.1 * low), true);
    }
  }

  /** Wings on the ground in the light, more and more of them. */
  private wings({ wide, tall, mark }: Pen) {
    const { ring } = TERMITES.wings;
    const lie = Math.floor(this.shed * this.size * this.room.ground);
    for (let i = 0; i < lie; i++) {
      const own = (tag: number) => sample(this.seed, i, tag);
      const [turn, far] = [TAU * own(41), between(ring, own(42) ** 0.8)];
      mark(
        ",'.`"[Math.floor(4 * own(43))]!,
        (Math.cos(turn) * far) / wide,
        (Math.sin(turn) * far) / tall,
        WINGS[Math.floor(3 * own(44))]!,
      );
    }
  }
  /** Two that have shed theirs, one right behind the other. */
  private pairs({ age, wide, tall, mark }: Pen) {
    const { pairs } = TERMITES;
    if (wide > pairs.wide || this.shed < 0.1) return;
    for (let i = 0; i < pairs.count; i++) {
      const own = (tag: number) => sample(this.seed, i, tag);
      const far = between(pairs.ring, own(51));
      const turn = TAU * own(52) + ((own(53) < 0.5 ? -1 : 1) * pairs.speed * age) / far;
      const sways = far + 0.5 * Math.sin(age / 9 + TAU * own(54));
      const [x, y] = [(Math.cos(turn) * sways) / wide, (Math.sin(turn) * sways) / tall];
      const [east, south] = [-Math.sin(turn) / wide, Math.cos(turn) / tall];
      // A character apart, whichever way they walk.
      const apart = (own(53) < 0.5 ? 1 : -1) / Math.max(Math.abs(east), Math.abs(south));
      mark('.', x, y, WALKER);
      mark('.', x + east * apart, y + south * apart, WALKER);
    }
  }
}

/** All winged termites in view. */
export class Termites implements Troop {
  readonly today = true;
  private readonly shared = new SharedTime();
  private readonly room: Room = { air: 0, ground: 0 };
  private clouds: Cloud[] = [];
  private touches: readonly LiveTouch[] = [];
  private lights: { of: WildScene['fixtures']; all: readonly Light[] } | undefined;
  /** What the map showed in the last frame, and how many of them were to be out. */
  private last: { within: LngLatBounds; most: number } | undefined;
  /** For how many lamps there are to be marks; 0 before the first. */
  private among = 0;
  private serial = 0;
  private poked: LngLat | undefined;
  private list = NONE;

  update(scene: WildScene): Wild {
    const { zoom, flights, bounds, lit, burns, crowd, wide, tall } = scene;
    const { zoom: near, room, count, marks, wings } = TERMITES;
    // Those of the last frame are gone if nobody watched for a while.
    if (!this.shared.tick(scene) || !flights?.months || zoom <= near[0]) this.clear();
    if (!flights?.months || zoom <= near[0]) return NOTHING;
    const most = lit ? flightNow({ evening: flightEvening(flights), ...scene }) : 0;
    if (!most && !this.clouds.length) {
      this.last = { within: bounds, most };
      this.poked = undefined;
      return NOTHING;
    }
    const { now, dt } = this.shared;
    this.settle(scene);
    for (const cloud of this.clouds)
      cloud.burns = most > 0 && !!cloud.light && !!burns?.(cloud.light.lamp);
    this.fill(scene, most);

    // One that comes into view or leaves it changes only by and by how many the others have.
    const more = this.clouds.length - this.among;
    this.among = this.among ? this.among + Math.max(-4 * dt, Math.min(4 * dt, more)) : more;
    const among = Math.max(1, this.among);
    const ground = wide * tall;
    const air = Math.min(count, (room * Math.PI * reachOf(wide) ** 2) / ground, marks.air / among);
    // They are only a few characters, whatever else a slow machine leaves out.
    this.room.air = air * (0.5 + 0.5 * crowd) * smooth(ramp(zoom, near[0], near[1]));
    this.room.ground =
      tall > wings.tall
        ? 0
        : Math.min(
            wings.count,
            (wings.room * Math.PI * wings.ring[1] ** 2) / ground,
            marks.ground / among,
          );

    const { poked } = this;
    this.poked = undefined;
    let [seen, moving, stay] = [false, false, true];
    const [west, south, east, north] = bounds;
    for (const cloud of this.clouds) {
      this.host(cloud, now);
      if (poked) cloud.scare(poked, now);
      cloud.step(now, dt, most);
      if (!cloud.out && !cloud.shed && !cloud.burns) stay = false;
      const [lng, lat] = (cloud.host ?? cloud).at;
      if (cloud.out > 0.2 && lng > west && lng < east && lat > south && lat < north) seen = true;
      moving ||= cloud.moving;
    }
    if (!stay) this.keep(this.clouds.filter(({ out, shed, burns }) => out || shed || burns));
    this.last = { within: bounds, most };
    this.tell();
    return { touches: this.touches, fastest: moving ? 15 : 3, ...(seen && { seen: ['termites'] }) };
  }

  private keep(clouds: Cloud[]) {
    this.clouds = clouds;
    this.touches = clouds.flatMap(({ touches }) => touches);
  }

  /** Finds the lamps again if the street hardware has changed, and lets go of those out of view. */
  private settle({ fixtures, bounds }: WildScene) {
    if (this.lights?.of !== fixtures) {
      const all: Light[] = [];
      for (const lamp of fixtures)
        if (lamp.kind === 'streetlight' && lamp.state !== LampState.dead)
          all.push({ lamp, at: lamp.style === 'lantern' ? lamp.base : lamp.tip });
      this.lights = { of: fixtures, all };
      for (const cloud of this.clouds)
        cloud.light = all.find(({ at }) => Math.hypot(...cloud.to(at)) < SAME);
    }
    const seen = inside(bounds, SPARE);
    if (!this.clouds.every(({ at }) => seen(at))) {
      const kept = this.clouds.filter(({ at, host }) => seen(at) || (host && seen(host.at)));
      if (kept.length < this.clouds.length) this.keep(kept);
    }
  }

  /** Gives the lamps that have none a swarm while there may be more, nearest to the middle first. */
  private fill({ bounds, burns }: WildScene, most: number) {
    const { clouds, lights, last } = this;
    if (!most || clouds.length >= TERMITES.lamps) return;
    const seen = inside(bounds, SPARE);
    const [lng, lat] = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const across = Math.cos((lat * Math.PI) / 180);
    const free: { light: Light; off: number }[] = [];
    for (const light of lights!.all) {
      const { at, lamp } = light;
      if (!seen(at) || !burns?.(lamp) || clouds.some((cloud) => cloud.light === light)) continue;
      if (clouds.some(({ to }) => Math.hypot(...to(at)) < SAME)) continue;
      free.push({ light, off: Math.hypot((at[0] - lng) * across, at[1] - lat) });
    }
    if (!free.length) return;
    // They are at a lamp that comes into view, but not yet at one that has just gone on.
    const before = last && inside(last.within, SPARE);
    const more = [...clouds];
    for (const { light } of free.sort((a, b) => a.off - b.off)) {
      if (more.length >= TERMITES.lamps) break;
      if (more.some(({ to }) => Math.hypot(...to(light.at)) < SAME)) continue;
      const cloud = new Cloud(light.at, --this.serial, this.room);
      cloud.light = light;
      cloud.burns = true;
      if (!before || (last.most && !before(light.at))) {
        cloud.out = cloud.strength = most;
        cloud.shed = TERMITES.wings.there + (1 - TERMITES.wings.there) * sample(this.serial, 0, 61);
      }
      more.push(cloud);
    }
    this.keep(more);
  }

  /** At which lamp the swarm of one is now: when that goes out they fly to the next that burns. */
  private host(cloud: Cloud, now: number) {
    const { clouds } = this;
    const { host } = cloud;
    if (host === cloud ? cloud.burns : host?.burns && !cloud.burns && clouds.includes(host)) return;
    if (cloud.burns) return cloud.go(cloud, now);
    if (!host) return;
    const { m, swarms } = TERMITES.next;
    let next: Cloud | undefined,
      nearest: number = m;
    for (const other of cloud.out > 0.15 ? clouds : []) {
      if (!other.burns || other.host !== other) continue;
      const far = Math.hypot(...host.to(other.at));
      if (far >= nearest || clouds.filter((one) => one.host === other).length > swarms) continue;
      [next, nearest] = [other, far];
    }
    if (next) cloud.go(next, now);
    else cloud.host = undefined;
  }

  /** Makes the list of swarms anew if any has come, grown or gone. */
  private tell() {
    const { clouds, list } = this;
    const strengthOf = ({ strength, size }: Cloud) => Math.round(strength * size * 10) / 10;
    let same = 0;
    for (const cloud of clouds) {
      const strength = strengthOf(cloud);
      if (!strength) continue;
      const told = list[same++];
      if (told?.key !== cloud.key || told.strength !== strength) same = Infinity;
    }
    if (same === list.length) return;
    const all = clouds.flatMap((cloud) => {
      const strength = strengthOf(cloud);
      return strength ? [{ key: cloud.key, at: cloud.at, strength }] : [];
    });
    this.list = all.length ? all : NONE;
  }
  /** The lamps in view with a swarm; the same list while nothing about them has changed. */
  get swarms(): readonly LampSwarm[] {
    return this.list;
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    if (this.clouds.length) this.keep([]);
    this.list = NONE;
    this.last = this.poked = this.lights = undefined;
    this.among = 0;
  }
}

/** Whether a place is in a view, or so many m beside it. */
function inside([west, south, east, north]: LngLatBounds, spare: number) {
  const dy = spare / METERS_PER_DEGREE;
  const dx = dy / Math.cos((south * Math.PI) / 180);
  return ([lng, lat]: LngLat) =>
    lng > west - dx && lng < east + dx && lat > south - dy && lat < north + dy;
}
