/**
 * Children who fly kites over the fields (SPEC.md §4 "Kites"). Where they stand (kite-ground.ts), when
 * they come and how their kites sway are functions of a shared time and a hash, like the people of the
 * farms (fields/): every visitor sees the same, and no random stream advances for them. All that is
 * remembered is when the weather turned while someone looked, so that they launch and reel in from
 * there.
 */
import { metersPerUnit, tileToLngLat, utilitySeed, type LngLat } from '@atlas/shared';
import type { BareLand, Standing } from '../fields/bare';
import type { TilePoint } from '../raster/geometry';
import { tileKey, type TileId } from '../tiles';
import type { Cloudburst } from './cloudburst';
import { CellBit } from './config';
import { drawSeedOf, sample } from './exhaust';
import type { LifeGeometry } from './geometry';
import { cropStands, kiteShare, type KiteDay } from './kite-day';
import { homeOf, KITE_GROUND, kiteSpots, standsClear } from './kite-ground';
import { walkFlap, type PersonPose } from './people';
import { takesIt } from './pokes';
import type { VisibleAgent } from './simulate';
import type { TapReply } from './tap';
import { Paint } from './vehicles';

export const KITES = {
  /**
   * Neighboring tiles take turns of so long, and a party stays for a part of one, s. Each tile's
   * begins so much later than its western neighbor's, or for a moment nobody would be out anywhere.
   */
  turn: 30 * 60,
  later: 4 * 60,
  stay: [15 * 60, 25 * 60],
  /** Nobody flies one with the sun lower than this, degrees. */
  sun: 3,
  /** Parties in view at once. */
  most: 3,
  /** How many come alone, and up to which share with one friend; and how often two have kites. */
  alone: 0.25,
  pairs: 0.7,
  second: 0.3,
  /** How long the strings are, m, and how much of that a kite is off in a lull. */
  string: [30, 58],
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
  /** How long they wave back, s. */
  wave: 2.5,
  /** After so long without a look nobody remembers what the weather was, s. */
  forget: 20,
} as const;

export const KITE_LABELS = {
  flies: 'Child flying a kite (simulated)',
  carries: 'Child with a kite (simulated)',
  watches: 'Child watching a kite (simulated)',
  kite: 'Kite (simulated)',
} as const;

const SHIRTS = [Paint.white, Paint.red, Paint.blue, Paint.yellow, Paint.green, Paint.pink] as const;
const KITE_PAINTS = [Paint.red, Paint.yellow, Paint.sky, Paint.pink, Paint.orange, Paint.green];
/** Points of a string: always as many, from the hand to the kite. */
const POINTS = 5;
/** Between the friends' few steps aside, how long those take, s, and how far, m. */
const ASIDE = { every: 11, takes: 1.4, far: 1.5, chance: 0.5 } as const;

type KiteTile = { tile: TileId; geo: LifeGeometry };
export type KiteInput = {
  tiles: readonly KiteTile[];
  /** Shared seconds. */
  time: number;
  /** Minutes past local midnight. */
  minutes: number;
  /** The way of the season's wind, which they chose their place by: east and south. */
  wind: readonly [number, number];
  day: KiteDay;
  bounds?: readonly [number, number, number, number] | undefined;
  crowd: number;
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
  shown?: boolean;
};

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;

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

/** Whoever comes to a tile in a turn, if anyone does. */
function partyIn(
  { tile, geo }: KiteTile,
  turn: number,
  input: KiteInput,
  crops: Standing,
): Party | undefined {
  const { time, minutes, wind, day } = input;
  const seed = utilitySeed(`kites:${tile.x}/${tile.y}/${turn}`);
  const own = (tag: number) => sample(seed, 0, tag);
  const stay = between(KITES.stay, own(1));
  const began =
    turn * KITES.turn + tile.x * KITES.later + own(2) * (KITES.turn - KITES.later - stay);
  const then = minutes - (time - began) / 60;
  if (own(3) >= kiteShare(((then % 1440) + 1440) % 1440, day.free)) return;
  const spots = kiteSpots(tile, geo, wind, crops);
  const spot = spots[Math.floor(own(4) * spots.length)];
  if (!spot) return;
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
  const apart = [side * 6.5, -side * 6.5].find((x) => clear(x, 0) && clear(x, run));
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
  const walk = Math.max(2, far / KITES.walk);
  const leaves = began + stay - KITES.reel - KITES.stand - walk;
  const leg = { go: true, since: began, from: NOWHERE };
  return { tile, geo, seed, began, leaves, perMeter, spot, home, walk, run, wind, places, kites, leg }; // prettier-ignore
}

/** The wind where the worker has it: over a place, and its way now. */
type Air = {
  gustAt?: ((lng: number, lat: number) => number) | undefined;
  wind?: { dir: readonly [number, number]; strength: number } | undefined;
  showers?: readonly Cloudburst[] | undefined;
};

const METERS_PER_DEGREE = 111_320;
function rainedOn([lng, lat]: LngLat, showers: readonly Cloudburst[]): boolean {
  const scale = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  return showers.some(
    ({ at, radiusM, rain }) =>
      rain > 0.1 &&
      Math.hypot((at[0] - lng) * scale, (at[1] - lat) * METERS_PER_DEGREE) < radiusM + 3,
  );
}

export class Kites {
  private parties = new Map<string, Party>();
  private air: Air = {};
  /** The last look at the weather: when, at which hour, whether it was fair, and since when. */
  private seen?: { time: number; minutes: number; fair: boolean; since: number } | undefined;
  private drawn = -Infinity;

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
  watch(time: number, minutes: number, fair: boolean) {
    const { seen } = this;
    const gone = seen ? time - seen.time : Infinity;
    const on = seen ? ((((minutes - seen.minutes + 720) % 1440) + 1440) % 1440) - 720 : 0;
    const known = seen && gone >= 0 && gone < KITES.forget && on > -1 && on < gone / 60 + 2;
    if (!known) this.parties.clear();
    this.seen = {
      time,
      minutes,
      fair,
      since: known ? (fair && !seen.fair ? time : seen.since) : -Infinity,
    };
  }

  /** The children and kites in view, each party with its owner for a tap: whole, or not at all. */
  show(input: KiteInput): { owner: object; agent: VisibleAgent }[] {
    const { time, bounds, crowd } = input;
    const { fair, since } = this.seen ?? { fair: false, since: 0 };
    if (Math.abs(time - this.drawn) > KITES.forget) this.parties.clear();
    this.drawn = time;
    if (!fair && !this.parties.size) return [];
    const crops = this.standing(input.day);
    const parties = new Map<string, Party>();
    const inView: Party[] = [];
    for (const entry of input.tiles) {
      const { z, x, y } = entry.tile;
      const turn = Math.floor((time - x * KITES.later) / KITES.turn);
      // Like a checkerboard: tiles side by side never have one at the same time.
      if (z !== KITE_GROUND.zoom || (x + y + turn) & 1) continue;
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
      this.turnRound(party, time, fair);
      const { there } = poseAt(party, time);
      if (!fair && !there) continue;
      parties.set(key, party);
      if (!there || sample(party.seed, 0, 21) >= crowd) continue;
      const [lng, lat] = tileToLngLat(party.tile, party.spot);
      const reach = (KITE_GROUND.home + 10) / 90_000;
      if (
        bounds &&
        (lng < bounds[0] - reach ||
          lng > bounds[2] + reach ||
          lat < bounds[1] - reach ||
          lat > bounds[3] + reach)
      )
        continue;
      if (input.owns && !input.owns(entry, party.spot)) continue;
      if (!input.fenced || !this.meetsFence(party, input.fenced)) inView.push(party);
    }
    this.parties = parties;
    // Whoever is there already stays, whoever else comes into view.
    inView.sort((a, b) => +!!b.shown - +!!a.shown || a.seed - b.seed);
    for (const party of parties.values()) party.shown = false;
    const all: { owner: object; agent: VisibleAgent }[] = [];
    for (const party of inView.slice(0, KITES.most)) {
      const agents = this.agentsOf(party, time);
      if (all.length + agents.length > input.room) break;
      party.shown = true;
      for (const agent of agents) all.push({ owner: party, agent });
    }
    return all;
  }

  /** Whoever was tapped waves, if it is one of them or their kite. */
  wave(owner: object): TapReply | undefined {
    for (const party of this.parties.values())
      if (party === owner) {
        party.waves = { until: this.drawn + KITES.wave, times: (party.waves?.times ?? 0) + 1 };
        return takesIt('child', 0);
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

  /** They come or pack up as the weather and their time have it, a moment after it turns. */
  private turnRound(party: Party, time: number, fair: boolean) {
    const { leg, leaves, walk, seed } = party;
    const over = time >= leaves;
    const { showers } = this.air;
    const dry = () =>
      !showers?.length ||
      (!rainedOn(tileToLngLat(party.tile, party.spot), showers) &&
        !rainedOn(this.kiteAt(party, 0, time).at, showers));
    const go = fair && !over && (leg.go || time < leaves - walk - KITES.worth) && dry();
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
   * Where one of a party's kites is, with its string, how far that is from the hand, m, and how hard
   * the wind pulls at it. With no string out it is `held`, ahead of whoever walks with it.
   */
  private kiteAt(party: Party, i: number, time: number, pose = poseAt(party, time)) {
    const { spot, perMeter, seed, tile } = party;
    const { gustAt, wind } = this.air;
    const place = (x: number, y: number): LngLat =>
      tileToLngLat(tile, { x: spot.x + x * perMeter, y: spot.y + y * perMeter });
    const hand = this.childAt(party, i, pose, time);
    const held = !pose.out;
    const [east, south] = (held && hand.way) || [0, 0];
    const far = Math.hypot(east, south);
    const dir = far ? ([east / far, south / far] as const) : (wind?.dir ?? party.wind);
    const length = pose.out * between(KITES.string, sample(seed, i, 30));
    const nominal = length * 0.9;
    const gust = gustAt?.(...place(hand.x + dir[0] * nominal, hand.y + dir[1] * nominal)) ?? 0;
    const pull = clamp(KITES.steady * (wind?.strength ?? 0) + KITES.gust * gust);
    // It leans against a gust.
    const lean = pose.out * KITES.lean * smooth((pull - 0.4) / 0.4);
    const [hx, hy] = [hand.x - dir[0] * lean, hand.y - dir[1] * lean];
    // Two kites sway together with the wind, and each a little by itself.
    const swings = (t: number) =>
      (1.15 - 0.5 * pull) *
      (0.13 * Math.sin((2 * Math.PI * t) / 13 + 6 * sample(seed, 0, 31)) +
        0.06 * Math.sin((2 * Math.PI * t) / 5.3 + 6 * sample(seed, i, 32)));
    const off = Math.max(KITES.hand, length * (KITES.slack + (1 - KITES.slack) * pull));
    const string = Array.from({ length: POINTS }, (_, k): LngLat => {
      const along = k / (POINTS - 1);
      // What lies nearer the hand follows a little later.
      const turn = held ? 0 : swings(time - 1.2 * (1 - along));
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      return place(
        hx + (dir[0] * cos - dir[1] * sin) * off * along,
        hy + (dir[0] * sin + dir[1] * cos) * off * along,
      );
    });
    const at = string[POINTS - 1]!;
    return { hand: { ...hand, x: hx, y: hy }, string, at, off, held, pull: held ? 0 : pull };
  }

  /** The strings and kites before the children, who are to be picked where they overlap. */
  private agentsOf(party: Party, time: number): VisibleAgent[] {
    const { seed, places, kites, spot, perMeter, tile, leg, waves, walk } = party;
    const pose = poseAt(party, time);
    const lngLat = (x: number, y: number): LngLat =>
      tileToLngLat(tile, { x: spot.x + x * perMeter, y: spot.y + y * perMeter });
    const out: VisibleAgent[] = [];
    const children: VisibleAgent[] = [];
    let looksAt = lngLat(party.wind[0] * 30, party.wind[1] * 30),
      hard = false;
    for (let i = 0; i < places.length; i++) {
      const flies = i < kites;
      const kite = flies ? this.kiteAt(party, i, time, pose) : undefined;
      const child = kite?.hand ?? this.childAt(party, i, pose, time);
      const [lng, lat] = lngLat(child.x, child.y);
      if (kite) {
        const { string, at, pull, off, held } = kite;
        if (!i) [looksAt, hard] = [at, pull > 0.6];
        const paint = KITE_PAINTS[Math.floor((sample(seed, 0, 33) + 0.4 * i) * KITE_PAINTS.length) % KITE_PAINTS.length]!; // prettier-ignore
        const common = { kind: 'bird', flap: 0, fieldLabel: KITE_LABELS.kite } as const;
        if (!held)
          out.push({
            ...common,
            lng,
            lat,
            line: {
              points: string,
              paints: [Paint.silver],
              layer: { cls: 'life_bird', bit: CellBit.bird, string: true },
              short: true,
            },
            drawSeed: drawSeedOf(seed, 20 + i),
          });
        out.push({
          ...common,
          lng: at[0],
          lat: at[1],
          // Away from the hand.
          ahead: [at[0] + (at[0] - lng) / off, at[1] + (at[1] - lat) / off],
          paint,
          kite: { pull, off, ...(held && { held }) },
          drawSeed: drawSeedOf(seed, 10 + i),
        });
      }
      const { way } = child;
      const up = kite?.at ?? looksAt;
      // One meter that way: about the same in degrees north and east.
      const [dx, dy] = way ?? [0, 0];
      const far = Math.hypot(dx, dy) || 1;
      const reach = Math.hypot(up[0] - lng, up[1] - lat) || 1;
      const ahead: LngLat = way
        ? lngLat(child.x + dx / far, child.y + dy / far)
        : [lng + (up[0] - lng) / reach / METERS_PER_DEGREE, lat + (up[1] - lat) / reach / METERS_PER_DEGREE]; // prettier-ignore
      const waving = !!waves && time < waves.until;
      const strolls = pose.there < 1;
      const walked = strolls
        ? (leg.go ? pose.there : 1 - pose.there) * walk * KITES.walk
        : (time % 60) * KITES.run;
      const stance: PersonPose = waving ? 'hail' : hard && !flies ? 'gesture' : 'attentive';
      const flap = way ? walkFlap(walked, 0.5, i & 1) : 0;
      const label = !flies ? 'watches' : pose.out ? 'flies' : 'carries';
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
        ...(waving &&
          !i && {
            emoji: {
              id: `kite/${seed}/${waves.times}`,
              subject: 'person',
              mood: takesIt('child', 0).mood,
              poke: true as const,
            },
          }),
        drawSeed: drawSeedOf(seed, i),
      });
    }
    return [...out, ...children];
  }
}
