/**
 * Children who fly kites over the fields (SPEC.md §4 "Kites"). Where they stand (kite-ground.ts), when
 * they come and how their kites sway are functions of a shared time and a hash, like the people of the
 * farms (fields/): every visitor sees the same, and no random stream advances for them. All that is
 * remembered is when the weather turned while someone looked, so that they launch and reel in from
 * there, and the loops that the visitor asked for.
 */
import { lngLatToTile, metersPerUnit, tileToLngLat, utilitySeed, type LngLat } from '@atlas/shared';
import type { BareLand, Standing } from '../fields/bare';
import { between, clamp } from '../math';
import type { TilePoint } from '../raster/geometry';
import { tileKey, type TileId } from '../tiles';
import type { Cloudburst } from './cloudburst';
import { CellBit } from './config';
import { drawSeedOf, sample } from './exhaust';
import type { LifeGeometry } from './geometry';
import { cropStands, type KiteDay } from './kite-day';
import {
  homeOf,
  KITE_GROUND,
  kiteSpotNear,
  kiteSpots,
  landsClear,
  standsClear,
  type KiteSpot,
} from './kite-ground';
import { walkFlap, type PersonPose } from './people';
import { takesIt } from './pokes';
import type { VisibleAgent } from './simulate';
import type { TapReply } from './tap';
import { Paint } from './vehicles';

export const KITES = {
  /**
   * Every tile with land for it has a party for most of a turn of so long, s, so that whoever comes
   * back to a field finds a kite there; then the next one comes. Each tile's turns begin so much
   * later than its western neighbor's, or nobody would be out anywhere for a moment.
   */
  turn: 60 * 60,
  later: 4 * 60,
  stay: [57 * 60, 59 * 60],
  /** Nobody flies one with the sun lower than this, degrees. */
  sun: 3,
  /** Parties in view at once. */
  most: 3,
  /** How many come alone, and up to which share with one friend; and how often two have kites. */
  alone: 0.25,
  pairs: 0.7,
  second: 0.3,
  /** How far aside who has the second one stands, m, or the two would be a tangle from afar. */
  apart: 26,
  /** How long the strings are, m, and how much of that a kite is off in a lull. */
  string: [44, 70],
  slack: 0.8,
  /** How far from the middle of them it is in their hand, m. */
  hand: 1,
  /** On their way and in the run that gets a kite up, m/s. */
  walk: 1.2,
  run: 2.6,
  /** How long they take to get ready, to let the string out, to reel it in, and to go then, s. */
  ready: 1.5,
  climb: 22,
  reel: 8,
  stand: 2.5,
  /** How soon they notice that the weather turned against them, and for them, s. */
  leaves: [0.2, 2.5],
  comes: [3, 14],
  /** Nobody comes for less time there than this, s. */
  worth: 40,
  /** What the wind pulls with between its gusts, at strength 1, and what a gust adds. */
  steady: 0.22,
  gust: 0.75,
  /** How far whoever holds one leans back in a gust, m. */
  lean: 0.9,
  /** How long they wave back, s; and how long they are glad for, and how often, while it flies. */
  wave: 2.5,
  glad: { takes: 3, every: 12 },
  /**
   * A click has a kite fly a loop: how long that takes, s, how wide it is, m, but no more than this
   * share of the string, and how much of its height it dives; how late the string follows by the hand,
   * s, and how many it flies in a row at most. Slower than `GLIDE.hopMps` all the way round, or it
   * jumps from one answer to the next.
   */
  loop: { takes: 2.5, wide: 8, share: 0.3, dives: 0.6, late: 0.35, most: 6 },
  /**
   * A gusty wind snaps the string of one kite once in its stay, so long after they came or before they
   * go, s. It tumbles so far on, m, at so many m/s, straight downwind or aside, radians. Whoever
   * flew it gapes, runs after it, picks it up and walks back, s and m/s.
   */
  snap: {
    after: 40,
    before: 150,
    far: [22, 26, 30, 34, 38],
    aside: [-0.5, -0.25, 0, 0.25, 0.5],
    falls: 7,
    gapes: 0.9,
    runs: 3.4,
    picks: 1.6,
    walks: 1.6,
    mood: 2.5,
  },
  /**
   * Those whom a visitor calls (SPEC.md §4 "Set off"): so many parties at a time, as near as they can,
   * m, and apart from any others; they come running, m/s, and stay so long, s. A `short` string has so
   * much of the length.
   */
  called: { most: 3, reach: 120, apart: 30, runs: 2.6, stay: 6 * 60, short: 0.55 },
  /** After so long without a look nobody remembers what the weather was, s. */
  forget: 20,
} as const;

export const KITE_LABELS = {
  flies: 'Child flying a kite (simulated)',
  carries: 'Child with a kite (simulated)',
  chases: 'Child running after a kite (simulated)',
  watches: 'Child watching a kite (simulated)',
  kite: 'Kite (simulated)',
} as const;

const SHIRTS = [Paint.white, Paint.red, Paint.blue, Paint.yellow, Paint.green, Paint.pink] as const;
/** The colors of kites, each with that of its pattern. */
const KITE_PAINTS = [
  [Paint.red, Paint.cream],
  [Paint.yellow, Paint.red],
  [Paint.sky, Paint.yellow],
  [Paint.pink, Paint.white],
  [Paint.orange, Paint.sky],
  [Paint.green, Paint.yellow],
] as const;
const FORMS = ['diamond', 'delta', 'round', 'sheet'] as const;
/** What a child makes a kite of who has nothing else: a sheet of ruled paper. */
const PAPER = [Paint.white, Paint.sky] as const;
/** Points of a string: always as many, from the hand to the kite. */
const POINTS = 5;
/** Between the friends' few steps aside, how long those take, s, and how far, m. */
const ASIDE = { every: 11, takes: 1.4, far: 1.5, chance: 0.5 } as const;

type KiteTile = { tile: TileId; geo: LifeGeometry };
export type KiteInput = {
  tiles: readonly KiteTile[];
  /** Shared seconds. */
  time: number;
  /** The way of the season's wind, which they chose their place by: east and south. */
  wind: readonly [number, number];
  day: KiteDay;
  bounds?: readonly [number, number, number, number] | undefined;
  /** How many agents there is room for. */
  room: number;
  owns?: (tile: KiteTile, p: TilePoint) => boolean;
  /** Whether something that is fenced off is on the way between two places, or within so many m of it. */
  fenced?: (tile: KiteTile, from: TilePoint, to: TilePoint, room: number) => boolean;
};

/** How far they are, 0-1 each: on their way there, in their run, and with the string let out. */
type Pose = { there: number; ran: number; out: number };
/** Since when they are at it (`go`) or packing up, and from where. */
type Leg = { go: boolean; since: number; from: Pose };
const NOWHERE: Pose = { there: 0, ran: 0, out: 0 };
/** A place, m from where they stand, or a way: east and south. */
type Meters = readonly [number, number];
/** So many loops in a row, to one side (1) or the other (-1). */
type Loops = { since: number; count: number; side: number };
/** A string has snapped: where the hand and the kite were, and where that comes down. */
type Loose = { since: number; hand: Meters; kite: Meters; to: Meters };

/** One to three children, who come, fly a kite for a while, and go home. */
type Party = KiteTile & {
  seed: number;
  began: number;
  /** When they start to pack up. */
  leaves: number;
  perMeter: number;
  spot: TilePoint;
  home: TilePoint;
  /** How far they walk, s, and run, m. */
  walk: number;
  run: number;
  wind: readonly [number, number];
  /** Where each child stands, m from the spot across the wind and along it; and how many have kites. */
  places: readonly (readonly [number, number])[];
  kites: number;
  leg: Leg;
  /** When they turn round, once they have noticed. */
  due?: number | undefined;
  /** Until when they wave at the visitor, and how often they have. */
  waves?: { until: number; times: number };
  /** Of each kite, once one was asked for. */
  loops: Loops[];
  /** When its string snaps, if the wind is gusty by then, and where the kite comes down. */
  snaps?: { at: number; to: Meters } | undefined;
  loose?: Loose | undefined;
  shown?: boolean;
  /** The share of its length that their string has. */
  string?: number;
  /** There were enough in view without them: they don't appear out of nowhere when one goes. */
  passed?: boolean;
};

const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const towards = (from: Meters, to: Meters, share: number): Meters => [
  between([from[0], to[0]], share),
  between([from[1], to[1]], share),
];
/** A way turned clockwise, as seen on the map. */
const turned = ([x, y]: Meters, turn: number): Meters => [
  x * Math.cos(turn) - y * Math.sin(turn),
  x * Math.sin(turn) + y * Math.cos(turn),
];

/** How far they are at a time. */
function poseAt({ leg: { go, since, from }, walk, run }: Party, time: number): Pose {
  const age = Math.max(0, time - since);
  if (!go) {
    const packed = from.out ? KITES.reel + KITES.stand : 0;
    return {
      there: clamp(from.there - Math.max(0, age - packed) / walk),
      ran: from.ran,
      out: from.out * (1 - clamp(age / KITES.reel)),
    };
  }
  const way = (1 - from.there) * walk;
  const up = Math.max(0, age - way - (way && KITES.ready));
  return {
    there: clamp(from.there + age / walk),
    ran: run ? clamp(from.ran + (up * KITES.run) / run) : 1,
    out: from.out + (1 - from.out) * (1 - (1 - clamp(up / KITES.climb)) ** 3),
  };
}

/** How far round its loops a kite is, radians, and whether it is well in them, 0-1. */
function roundOf(loops: Loops | undefined, time: number): [turn: number, looping: number] {
  if (!loops) return [0, 0];
  const at = Math.min(loops.count, Math.max(0, (time - loops.since) / KITES.loop.takes));
  // Quick as it dives, slow as it climbs out.
  const turn = 2 * Math.PI * at;
  return [turn - 0.5 * Math.sin(turn), smooth(Math.min(at, loops.count - at) / 0.15)];
}

/** When whoever runs after a kite is there, has it, is back, and flies it again: s after it broke loose. */
function chaseOf({ wind, run }: Pick<Party, 'wind' | 'run'>, to: Meters) {
  const { gapes, runs, picks, walks } = KITES.snap;
  const there = gapes + Math.hypot(...to) / runs;
  const has = there + picks;
  const back = has + Math.hypot(to[0] - wind[0] * run, to[1] - wind[1] * run) / walks;
  return { there, has, back, again: back + KITES.ready };
}

/** Whoever comes to a tile in a turn, if anyone does. */
function partyIn(
  { tile, geo }: KiteTile,
  turn: number,
  { wind }: KiteInput,
  crops: Standing,
): Party | undefined {
  const seed = utilitySeed(`kites:${tile.x}/${tile.y}/${turn}`);
  const stay = between(KITES.stay, sample(seed, 0, 1));
  const began = turn * KITES.turn + tile.x * KITES.later + sample(seed, 0, 2) * (KITES.turn - stay);
  const spots = kiteSpots(tile, geo, wind, crops);
  // Always the same one while the wind and the crops are: a field where kites were seen has them again.
  const favorite = sample(utilitySeed(`kites:${tile.x}/${tile.y}`), 0, 4);
  const spot = spots[Math.floor(favorite * spots.length)];
  return spot && partyAt({ tile, geo }, seed, spot, wind, { began, stay, pace: KITES.walk });
}
/** Those who fly kites at a spot, from when on and for how long, s, and how fast they come there, m/s. */
function partyAt(
  { tile, geo }: KiteTile,
  seed: number,
  spot: KiteSpot,
  wind: readonly [number, number],
  { began, stay, pace }: { began: number; stay: number; pace: number },
): Party {
  const own = (tag: number) => sample(seed, 0, tag);
  const perMeter = 1 / metersPerUnit(tile);
  const { run } = spot;
  const clear = (across: number, along: number) => {
    const x = spot.x + (across * -wind[1] + along * wind[0]) * perMeter;
    const y = spot.y + (across * wind[0] + along * wind[1]) * perMeter;
    return standsClear(geo, { x, y });
  };
  const children = own(5) < KITES.alone ? 1 : own(5) < KITES.pairs ? 2 : 3;
  const places: [number, number][] = [[0, 0]];
  const side = own(6) < 0.5 ? 1 : -1;
  // Who has the second kite stands clear of the first.
  const apart = [side, -side]
    .map((to) => to * KITES.apart)
    .find((x) => clear(x, 0) && clear(x, run));
  const kites = children > 1 && apart !== undefined && own(7) < KITES.second ? 2 : 1;
  if (kites > 1) places.push([apart!, 0]);
  for (let i = places.length; i < children; i++) {
    const [across, along] = [2 + 1.4 * own(8 + i), 1.5 * own(11 + i) - 0.5];
    const other = i === 1 ? side : -side;
    const beside = [other, -other].find((by) => clear(by * across, along));
    places.push(beside ? [beside * across, along] : [other * 1.2, -0.8]);
  }
  const home = homeOf(geo, spot);
  const far = Math.hypot(home.x - spot.x, home.y - spot.y) / perMeter;
  const walk = Math.max(2, far / pace);
  const leaves = began + stay - KITES.reel - KITES.stand - walk;
  const leg = { go: true, since: began, from: NOWHERE };
  const { snap, ready, climb } = KITES;
  const string = spot.short ? KITES.called.short : 1;
  const hangs = 0.9 * string * between(KITES.string, sample(seed, 0, 30));
  // Two would be caught in each other.
  const falls = (kites === 1 ? snap.aside : []).flatMap((aside) => {
    const [x, y] = turned(wind, aside);
    return snap.far
      .map((by): Meters => [wind[0] * hangs + x * by, wind[1] * hangs + y * by])
      .filter(([x, y]) =>
        landsClear(geo, spot, { x: spot.x + x * perMeter, y: spot.y + y * perMeter }),
      );
  });
  const to = falls[Math.floor(own(14) * falls.length)];
  const flying = [began + walk + ready + climb + snap.after, leaves - snap.before] as const;
  const snaps = to && flying[1] > flying[0] ? { at: between(flying, own(15)), to } : undefined;
  return { tile, geo, seed, began, leaves, perMeter, spot, home, walk, run, wind, places, kites, leg, loops: [], snaps, string }; // prettier-ignore
}

/** The wind where the worker has it: over a place, and its way now. */
type Air = {
  gustAt?: ((lng: number, lat: number) => number) | undefined;
  wind?: { dir: readonly [number, number]; strength: number } | undefined;
  showers?: readonly Cloudburst[] | undefined;
};

const lngLatOf = ({ tile, spot, perMeter }: Party, [x, y]: Meters): LngLat =>
  tileToLngLat(tile, { x: spot.x + x * perMeter, y: spot.y + y * perMeter });
const METERS_PER_DEGREE = 111_320;
function rainedOn([lng, lat]: LngLat, showers: readonly Cloudburst[]): boolean {
  const scale = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  return showers.some(
    ({ at, radiusM, rain }) =>
      rain > 0.1 &&
      Math.hypot((at[0] - lng) * scale, (at[1] - lat) * METERS_PER_DEGREE) < radiusM + 3,
  );
}

type Ask = { at: LngLat; nth: number; since?: number | undefined; answer?: AskedKites };
/** They come to `at`, are `here`, or have gone home before that (`lost`); or why nobody comes. */
export type AskedKites = { at: LngLat; how: 'comes' | 'here' | 'lost' } | 'none' | 'full';

export class Kites {
  private parties = new Map<string, Party>();
  private air: Air = {};
  /**
   * The last look at the weather: when, at which hour, whether it was fair, and since when; and since
   * when it is gusty, never yet if it isn't.
   */
  private isDry = false;
  private seen?:
    { time: number; minutes: number; fair: boolean; since: number; gusty: number } | undefined;
  private drawn = -Infinity;
  /** Those whom a visitor called, and whom they have asked for since the last look. */
  private called = new Map<string, Party>();
  private asked: Ask[] = [];
  private readonly coming = new WeakMap<Party, Ask>();

  /** `land` knows the farms of a city that has them (fields/). */
  constructor(private land?: BareLand) {}
  /** Where they have to keep off the fields. */
  private standing({ crop }: KiteDay): Standing {
    if (typeof crop === 'object' && this.land) return this.land.on(crop);
    const all = typeof crop === 'object' || cropStands(crop);
    return { key: `${all}`, at: () => all };
  }
  blow(air: Air) {
    this.air = air;
  }
  /** Whether it is fair for kites now. An hour the visitor has just chosen starts afresh. */
  watch(time: number, minutes: number, fair: boolean, gusty = false, dry = fair) {
    this.isDry = dry;
    const { seen } = this;
    const gone = seen ? time - seen.time : Infinity;
    const on = seen ? ((((minutes - seen.minutes + 720) % 1440) + 1440) % 1440) - 720 : 0;
    const known = seen && gone >= 0 && gone < KITES.forget && on > -1 && on < gone / 60 + 2;
    if (!known) this.forget();
    this.seen = {
      time,
      minutes,
      fair,
      since: known ? (fair && !seen.fair ? time : seen.since) : -Infinity,
      gusty: !gusty ? Infinity : known ? Math.min(seen.gusty, time) : -Infinity,
    };
  }

  /** The children and kites in view, each party with its owner for a tap: whole, or not at all. */
  show(input: KiteInput): { owner: object; agent: VisibleAgent }[] {
    const { time, bounds } = input;
    const { fair, since } = this.seen ?? { fair: false, since: 0 };
    if (Math.abs(time - this.drawn) > KITES.forget) this.forget();
    this.drawn = time;
    if (!fair && !this.parties.size && !this.called.size && !this.asked.length) return [];
    const crops = this.standing(input.day);
    const parties = new Map<string, Party>();
    const inView: Party[] = [];
    for (const entry of input.tiles) {
      const { z, x } = entry.tile;
      const turn = Math.floor((time - x * KITES.later) / KITES.turn);
      if (z !== KITE_GROUND.zoom) continue;
      // Another year has other ground, and so other parties.
      const key = `${tileKey(entry.tile)}/${turn}`;
      let party = this.parties.get(key);
      if (!party) {
        party = fair ? partyIn(entry, turn, input, crops) : undefined;
        if (!party) continue;
        // The wind may only have risen since they would have come.
        const { seed, leg } = party;
        if (since > leg.since) leg.since = since + between(KITES.comes, sample(seed, 0, 20));
        if (leg.since > party.leaves - party.walk - KITES.worth) leg.go = false;
      }
      this.breakLoose(party, time, fair);
      if (!party.loose) this.turnRound(party, time, fair);
      const { there } = poseAt(party, time);
      if (!fair && !there) continue;
      parties.set(key, party);
      if (!there) continue;
      const [lng, lat] = tileToLngLat(party.tile, party.spot);
      const reach = (KITE_GROUND.home + 10) / 90_000;
      if (
        bounds &&
        (lng < bounds[0] - reach ||
          lng > bounds[2] + reach ||
          lat < bounds[1] - reach ||
          lat > bounds[3] + reach)
      ) {
        party.passed = false;
        continue;
      }
      if (input.owns && !input.owns(entry, party.spot)) continue;
      if (!input.fenced || !this.meetsFence(party, input.fenced)) inView.push(party);
    }
    this.parties = parties;
    for (const ask of this.asked.splice(0))
      // Nobody has looked for so long that the visitor doesn't expect them any more.
      if (time - (ask.since ?? time) > KITES.forget) ask.answer = 'none';
      else this.come(ask, input, crops);
    const guests = this.guests(input);
    // Whoever is there already stays, whoever else comes into view.
    inView.sort((a, b) => +!!b.shown - +!!a.shown || a.seed - b.seed);
    for (const party of parties.values()) party.shown = false;
    const all: { owner: object; agent: VisibleAgent }[] = [];
    const natural = inView.filter(({ passed }) => !passed).slice(0, KITES.most);
    for (const party of [...guests, ...natural]) {
      const agents = this.agentsOf(party, time);
      if (all.length + agents.length > input.room) break;
      party.shown = true;
      for (const agent of agents) all.push({ owner: party, agent });
    }
    if (inView.length > KITES.most) for (const party of inView) party.passed = !party.shown;
    return all;
  }

  /**
   * Has children come to the open field nearest to a place. It says where, or that there is `none`, once
   * they have looked for one, and later that they are there.
   */
  call(at: LngLat, nth: number): () => Ask['answer'] {
    const ask: Ask = { at, nth, since: this.seen?.time };
    this.asked.push(ask);
    return () => ask.answer;
  }
  private forget() {
    for (const party of this.called.values()) this.tell(party, 'lost');
    this.parties.clear();
    this.called.clear();
  }
  private come(ask: Ask, input: KiteInput, crops: Standing) {
    const { called } = KITES,
      { at, nth } = ask;
    if (this.called.size >= called.most) return void (ask.answer = 'full');
    const { wind, time, fenced } = input;
    let best: { party: Party; off: number } | undefined;
    for (const entry of input.tiles) {
      const { tile, geo } = entry;
      const seed = utilitySeed(`kites:called/${nth}/${tile.x}/${tile.y}`);
      const when = { began: time, stay: called.stay, pace: called.runs };
      const reach = best?.off ?? called.reach;
      const others = [...this.called.values(), ...this.parties.values()].filter((one) => one.geo === geo); // prettier-ignore
      const free = (spot: KiteSpot) =>
        others.every(
          ({ spot: { x, y }, perMeter }) =>
            Math.hypot(x - spot.x, y - spot.y) > called.apart * perMeter,
        ) &&
        !(input.owns && !input.owns(entry, spot)) &&
        !(fenced && this.meetsFence(partyAt(entry, seed, spot, wind, when), fenced));
      const spot = kiteSpotNear(tile, geo, wind, crops, lngLatToTile(tile, ...at), reach, free);
      if (spot) best = { party: partyAt(entry, seed, spot, wind, when), off: spot.off };
    }
    if (!best) return void (ask.answer = 'none');
    const { party } = best;
    this.called.set(`${party.seed}`, party);
    ask.answer = { at: tileToLngLat(party.tile, party.spot), how: 'comes' };
    this.coming.set(party, ask);
  }
  /** Tells whoever called them how that went, the first time. */
  private tell(party: Party, how: 'here' | 'lost') {
    const { answer } = this.coming.get(party) ?? {};
    if (typeof answer === 'object' && answer.how === 'comes') answer.how = how;
  }
  /** Those who were called, as long as they are there; any wind does for them, as long as it is dry. */
  private guests({ tiles, time }: KiteInput): Party[] {
    for (const [key, party] of this.called) {
      this.breakLoose(party, time, this.isDry);
      if (!party.loose) this.turnRound(party, time, this.isDry);
      const { there } = poseAt(party, time),
        home = !party.leg.go && !there,
        over = home || !tiles.some(({ geo }) => geo === party.geo);
      if (over || there === 1) this.tell(party, over ? 'lost' : 'here');
      if (over) this.called.delete(key);
    }
    return [...this.called.values()].filter((party) => poseAt(party, time).there);
  }

  /** Whoever was tapped waves, if it is one of them or their kite, and that kite flies a loop. */
  wave(owner: object, agent?: VisibleAgent): TapReply | undefined {
    for (const party of [...this.called.values(), ...this.parties.values()])
      if (party === owner) {
        const { seed, kites, loops, leg, waves } = party;
        const { takes, most } = KITES.loop;
        const time = this.drawn;
        let until = time + KITES.wave;
        let begins: number | undefined;
        if (leg.go && !party.loose && poseAt(party, time).out > 0.5) {
          const second = [1, 11, 21].some((n) => agent?.drawSeed === drawSeedOf(seed, n));
          const i = kites > 1 && second ? 1 : 0;
          const last = loops[i];
          const at = last ? (time - last.since) / takes : 0;
          const { since, count } = (loops[i] =
            last && at < last.count
              ? { ...last, count: Math.min(last.count + 1, Math.ceil(at) + most) }
              : { since: time, count: 1, side: last ? -last.side : sample(seed, i, 37) < 0.5 ? 1 : -1 }); // prettier-ignore
          until = Math.max(until, since + count * takes);
          // None is added to too many.
          if (last?.count !== count || last.since !== since)
            begins = Math.max(0, since + (count - 1) * takes - time);
        }
        party.waves = { until, times: (waves?.times ?? 0) + 1 };
        return { ...takesIt('child', 0), ...(begins !== undefined && { loops: begins }) };
      }
    return;
  }

  /** Whether any of them would walk through a fence: where they stand and run, or on their way. */
  private meetsFence(party: Party, fenced: NonNullable<KiteInput['fenced']>) {
    const { spot, home, run, wind, perMeter, places } = party;
    const room = Math.max(...places.map((at) => Math.hypot(...at))) + ASIDE.far + 0.5;
    const start = {
      x: spot.x + wind[0] * run * perMeter,
      y: spot.y + wind[1] * run * perMeter,
    };
    return [home, start].some((from) => fenced(party, from, spot, room));
  }

  /** In a gusty wind a string snaps at its time, and whoever flew the kite gets it back. */
  private breakLoose(party: Party, time: number, fair: boolean) {
    const { snaps, leg } = party;
    if (snaps && time >= snaps.at) {
      party.snaps = undefined;
      const { at: since, to } = snaps;
      const gusty = (this.seen?.gusty ?? Infinity) <= since;
      if (gusty && leg.go && leg.since < since && poseAt(party, since).out === 1) {
        const { hand, at } = this.kiteAt(party, 0, since);
        party.loose = { since, hand: [hand.x, hand.y], kite: at, to };
      }
    }
    const { loose } = party;
    if (!loose) return;
    const since = loose.since + chaseOf(party, loose.to).again;
    if (time < since) return;
    // Where they run from with it, as at first, unless the weather has turned meanwhile.
    party.leg = { go: fair && this.dry(party, time), since, from: { there: 1, ran: 0, out: 0 } };
    party.loose = undefined;
  }

  /** Whether no little cloud of the visitor's rains on them or their kite. */
  private dry(party: Party, time: number) {
    const { showers } = this.air;
    return (
      !showers?.length ||
      (!rainedOn(tileToLngLat(party.tile, party.spot), showers) &&
        !rainedOn(lngLatOf(party, this.kiteAt(party, 0, time).at), showers))
    );
  }

  /** They come or pack up as the weather and their time have it, a moment after it turns. */
  private turnRound(party: Party, time: number, fair: boolean) {
    const { leg, leaves, walk, seed } = party;
    const over = time >= leaves;
    const go =
      fair && !over && (leg.go || time < leaves - walk - KITES.worth) && this.dry(party, time);
    if (go === leg.go) {
      party.due = undefined;
      return;
    }
    party.due ??= over
      ? leaves
      : time + between(go ? KITES.comes : KITES.leaves, sample(seed, Math.floor(time), 22));
    if (time < party.due) return;
    party.leg = { go, since: party.due, from: poseAt(party, party.due) };
    party.due = undefined;
  }

  /** Where a child of a party is, m from the spot, and how fast and which way it goes there. */
  private childAt(party: Party, i: number, { there, ran, out }: Pose, time: number) {
    const { spot, home, perMeter, wind, places, kites, run, leg, seed } = party;
    const [across, along] = places[i]!;
    const flies = i < kites;
    const back = flies ? run * (1 - ran) : 0;
    let [x, y] = [
      across * -wind[1] + (along + back) * wind[0],
      across * wind[0] + (along + back) * wind[1],
    ];
    let way: readonly [number, number] | undefined;
    if (there < 1) {
      const [hx, hy] = [(home.x - spot.x) / perMeter, (home.y - spot.y) / perMeter];
      const by = leg.go ? 1 : -1;
      way = [by * (x - hx), by * (y - hy)];
      // Closer together on the way.
      [x, y] = [hx + across * 0.4 * (1 - there) + (x - hx) * there, hy + (y - hy) * there];
    } else if (flies && leg.go && ran > 0 && ran < 1) way = [-wind[0], -wind[1]];
    else if (!flies) {
      // Now and then they run a few steps, while a kite is up.
      const phase = time / ASIDE.every + sample(seed, i, 23);
      const n = Math.floor(phase);
      const [from, to] = [n - 1, n].map((k): [number, number] => {
        const turn = 2 * Math.PI * sample(seed, 8 * k + i, 25);
        const [dx, dy] = [Math.cos(turn) * ASIDE.far, Math.sin(turn) * ASIDE.far];
        const p = { x: spot.x + (x + dx) * perMeter, y: spot.y + (y + dy) * perMeter };
        return sample(seed, 8 * k + i, 24) < ASIDE.chance && standsClear(party.geo, p)
          ? [dx, dy]
          : [0, 0];
      }) as [[number, number], [number, number]];
      const at = ((phase - n) * ASIDE.every) / ASIDE.takes;
      if (out && at < 1 && (from[0] !== to[0] || from[1] !== to[1]))
        way = [to[0] - from[0], to[1] - from[1]];
      const [gone, share] = [smooth(at), clamp(2 * out)];
      x += (from[0] + (to[0] - from[0]) * gone) * share;
      y += (from[1] + (to[1] - from[1]) * gone) * share;
    }
    return { x, y, way };
  }

  /**
   * Where one of a party's kites is, with its string, which way its tail trails, and how it looks. With
   * no string out it is `held`, ahead of whoever walks with it.
   */
  private kiteAt(party: Party, i: number, time: number, pose = poseAt(party, time)) {
    const { seed } = party;
    const { gustAt, wind } = this.air;
    const hand = this.childAt(party, i, pose, time);
    const held = !pose.out;
    const [east, south] = (held && hand.way) || [0, 0];
    const far = Math.hypot(east, south);
    const dir = far ? ([east / far, south / far] as const) : (wind?.dir ?? party.wind);
    const length = pose.out * (party.string ?? 1) * between(KITES.string, sample(seed, i, 30));
    const nominal = length * 0.9;
    const gust = gustAt?.(...lngLatOf(party, [hand.x + dir[0] * nominal, hand.y + dir[1] * nominal])) ?? 0; // prettier-ignore
    const pull = clamp(KITES.steady * (wind?.strength ?? 0) + KITES.gust * gust);
    // It leans against a gust.
    const lean = pose.out * KITES.lean * smooth((pull - 0.4) / 0.4);
    const [hx, hy] = [hand.x - dir[0] * lean, hand.y - dir[1] * lean];
    // Two kites sway together with the wind, and each a little by itself.
    const swings = (t: number) =>
      (1.15 - 0.5 * pull) *
      (0.13 * Math.sin((2 * Math.PI * t) / 13 + 6 * sample(seed, 0, 31)) +
        0.06 * Math.sin((2 * Math.PI * t) / 5.3 + 6 * sample(seed, i, 32)));
    const most = Math.max(KITES.hand, length * (KITES.slack + (1 - KITES.slack) * pull));
    const loops = held ? undefined : party.loops[i];
    const [side, wide] = [loops?.side ?? 1, Math.min(KITES.loop.wide, KITES.loop.share * most)];
    const string = Array.from({ length: POINTS }, (_, k): Meters => {
      const along = k / (POINTS - 1);
      // What lies nearer the hand follows a little later.
      const [x, y] = held ? dir : turned(dir, swings(time - 1.2 * (1 - along)));
      const [round] = roundOf(loops, time - KITES.loop.late * (1 - along));
      const out = (most - wide * (1 - Math.cos(round))) * along;
      const aside = side * wide * Math.sin(round) * along;
      return [hx + x * out - y * aside, hy + y * out + x * aside];
    });
    const at = string[POINTS - 1]!;
    const [round, looping] = roundOf(loops, time);
    const off = looping ? Math.hypot(at[0] - hx, at[1] - hy) : most;
    // Away from the hand, and in a loop to where it comes from.
    let trail: Meters = [(at[0] - hx) / off, (at[1] - hy) / off];
    if (looping) {
      const from = [1 - looping + looping * Math.sin(round), -side * looping * Math.cos(round)];
      trail = turned(trail, Math.atan2(from[1]!, from[0]!));
    }
    const look: NonNullable<VisibleAgent['kite']> = {
      pull: held ? 0 : pull,
      off,
      ...(held && { held }),
      ...(looping && {
        high: 1 - (KITES.loop.dives * (1 - Math.cos(round))) / 2,
        bend: (-side * looping) / wide,
      }),
    };
    return { hand: { ...hand, x: hx, y: hy }, string: held ? undefined : string, at, trail, look };
  }

  /** The same while its string is in two: it tumbles off, and lies there until it is fetched. */
  private looseAt(party: Party, { since, hand, kite, to }: Loose, time: number) {
    const { wind, run } = party;
    const { gapes, falls, runs, walks } = KITES.snap;
    const age = time - since;
    const { there, has, back } = chaseOf(party, to);
    const far = Math.hypot(to[0] - hand[0], to[1] - hand[1]);
    const on: Meters = [(to[0] - hand[0]) / far, (to[1] - hand[1]) / far];
    // One step short of it, and then back to where they ran from.
    const stop = towards(hand, to, 1 - KITES.hand / far);
    const start: Meters = [wind[0] * run, wind[1] * run];
    const got = age >= has;
    const [from, goal] = got ? [stop, start] : [hand, stop];
    const share = got ? (age - has) / (back - has) : (age - gapes) / (there - gapes);
    const [x, y] = towards(from, goal, clamp(share));
    const way: Meters | undefined =
      share > 0 && share < 1 ? [goal[0] - from[0], goal[1] - from[1]] : undefined;
    const child = { x, y, way, pace: got ? walks : runs };
    if (got) {
      const [dx, dy] = way ?? wind;
      const length = Math.hypot(dx, dy);
      const trail: Meters = [dx / length, dy / length];
      const at: Meters = [x + trail[0] * KITES.hand, y + trail[1] * KITES.hand];
      const look: NonNullable<VisibleAgent['kite']> = { pull: 0, off: KITES.hand, held: true };
      return { hand: child, string: undefined, at, trail, look };
    }
    const fell = clamp(age / (1.5 + Math.hypot(to[0] - kite[0], to[1] - kite[1]) / falls));
    const [px, py] = towards(kite, to, 1 - (1 - fell) ** 2);
    const weaves = 3 * Math.sin(5 * age) * (1 - fell) * clamp(age);
    const at: Meters = [px - on[1] * weaves, py + on[0] * weaves];
    // What is left in the hand drops.
    const string = Array.from({ length: POINTS }, (_, k): Meters =>
      towards(hand, kite, ((1 - age / 1.2) * k) / (POINTS - 1)),
    );
    const look: NonNullable<VisibleAgent['kite']> = {
      pull: 0.9 * (1 - fell),
      off: Math.hypot(at[0] - x, at[1] - y),
      high: 1 - fell,
      bend: 0.12,
      ...(fell < 1 ? { loose: 'falls' } : { loose: 'lies', held: true }),
    };
    return {
      ...{ hand: child, string: age < 1.2 ? string : undefined, at },
      ...{ trail: turned(on, 6 * Math.PI * smooth(fell)), look },
    };
  }

  /** The strings and kites before the children, who are to be picked where they overlap. */
  private agentsOf(party: Party, time: number): VisibleAgent[] {
    const { seed, places, kites, leg, waves, walk, loose } = party;
    const age = loose ? time - loose.since : 0;
    const has = loose ? chaseOf(party, loose.to).has : 0;
    // Whoever stands by comes back from their steps aside.
    const pose = loose ? { there: 1, ran: 1, out: clamp(1 - age / 3) } : poseAt(party, time);
    // From when it is up, for all to see where they are.
    const glad = pose.out > 0.3 ? time / KITES.glad.every + sample(seed, 0, 36) : 0.99;
    const strings: VisibleAgent[] = [];
    const up: VisibleAgent[] = [];
    const children: VisibleAgent[] = [];
    let looksAt = lngLatOf(party, [party.wind[0] * 30, party.wind[1] * 30]),
      hard = false;
    for (let i = 0; i < places.length; i++) {
      const flies = i < kites;
      const kite = flies
        ? loose
          ? this.looseAt(party, loose, time)
          : this.kiteAt(party, i, time, pose)
        : undefined;
      const child: { x: number; y: number; way?: Meters | undefined; pace?: number } =
        kite?.hand ?? this.childAt(party, i, pose, time);
      const [lng, lat] = lngLatOf(party, [child.x, child.y]);
      const at = kite && lngLatOf(party, kite.at);
      if (kite && at) {
        const { string, trail, look } = kite;
        if (!i) [looksAt, hard] = [at, look.pull > 0.6 || look.loose === 'falls'];
        const of = <T>(all: readonly T[], tag: number) =>
          all[Math.floor((sample(seed, 0, tag) + 0.4 * i) * all.length) % all.length]!;
        const form = of(FORMS, 35);
        const [paint, trim] = form === 'sheet' ? PAPER : of(KITE_PAINTS, 33);
        const common = { kind: 'bird', flap: 0, fieldLabel: KITE_LABELS.kite } as const;
        if (string)
          strings.push({
            ...common,
            lng,
            lat,
            line: {
              points: string.map((point) => lngLatOf(party, point)),
              paints: [Paint.silver],
              layer: { cls: 'life_bird', bit: CellBit.bird, string: true },
              short: true,
            },
            drawSeed: drawSeedOf(seed, 20 + i),
          });
        up.push({
          ...common,
          lng: at[0],
          lat: at[1],
          ahead: lngLatOf(party, [kite.at[0] + trail[0], kite.at[1] + trail[1]]),
          paint,
          kite: { ...look, form, trim },
          drawSeed: drawSeedOf(seed, 10 + i),
        });
      }
      const { way } = child;
      const seen = at ?? looksAt;
      // One meter that way: about the same in degrees north and east.
      const [dx, dy] = way ?? [0, 0];
      const far = Math.hypot(dx, dy) || 1;
      const reach = Math.hypot(seen[0] - lng, seen[1] - lat) || 1;
      const ahead: LngLat = way
        ? lngLatOf(party, [child.x + dx / far, child.y + dy / far])
        : [lng + (seen[0] - lng) / reach / METERS_PER_DEGREE, lat + (seen[1] - lat) / reach / METERS_PER_DEGREE]; // prettier-ignore
      const waving = !!waves && time < waves.until;
      const strolls = pose.there < 1;
      const walked = strolls
        ? (leg.go ? pose.there : 1 - pose.there) * walk * KITES.walk
        : (time % 60) * (child.pace ?? KITES.run);
      const stance: PersonPose = waving ? 'hail' : hard && !flies ? 'gesture' : 'attentive';
      const flap = way ? walkFlap(walked, 0.5, i & 1) : 0;
      const label = !flies ? 'watches' : loose && age < has ? 'chases' : kite?.look.held ? 'carries' : 'flies'; // prettier-ignore
      const { mood: lasts } = KITES.snap;
      const mood = waving
        ? takesIt('child', 0).mood
        : loose && age < lasts
          ? 'scared'
          : loose
            ? age >= has && age < has + lasts
              ? 'happy'
              : undefined
            : glad % 1 < KITES.glad.takes / KITES.glad.every
              ? 'playful'
              : undefined;
      children.push({
        kind: 'person',
        lng,
        lat,
        ahead,
        flap,
        people: [
          {
            figure: 'child',
            paint: SHIRTS[Math.floor(sample(seed, i, 34) * SHIRTS.length)]!,
            lateral: 0,
            back: 0,
            flap,
            ...(!way && { pose: stance }),
          },
        ],
        fieldLabel: KITE_LABELS[label],
        kiting: true,
        ...(mood &&
          !i && {
            emoji: {
              id: `kite/${seed}/${waving ? waves.times : loose ? mood : Math.floor(glad)}`,
              subject: 'person',
              mood,
              ...(waving && { poke: true as const }),
            },
          }),
        drawSeed: drawSeedOf(seed, i),
      });
    }
    return [...strings, ...up, ...children];
  }
}
