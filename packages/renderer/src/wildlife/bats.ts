/**
 * Bats (SPEC.md §4 "Wildlife"). At sunset they pour out of a few big trees (roost-trees.ts), wheel
 * over them once and stream off along a winding way over the streets, fewer and fewer of them; and
 * while the streetlights are on, some of those have a bat or two that hunt around them. Where each is
 * follows from the shared time and a hash, so every visitor sees the same ones; only how they swerve
 * round the cursor, and come to a lamp and leave it, is the visitor's own.
 */
import { localMetricProjection } from '@atlas/shared';
import { BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LegacyStreetFixture, StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import type { VisibleAgent } from '../life/simulate';
import { ramp } from '../life/sky';
import { between } from '../touch/ink';
import { ROOST, roostsIn, smooth, type Roost, type RoostInView } from './roost-trees';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const BATS = {
  /** No single tree is on the map before the first of these zooms; from the second they are all out. */
  zoom: [17, 17.4],
  /** Lamps have bats from here on: further out they would be nothing but a lamp that blinks. */
  lampZoom: 17.8,
  /**
   * How many leave by the sun, degrees above the horizon: the first ones, all of them from here to
   * here, then only so large a share, and the last ones.
   */
  sun: { first: 4, from: -1, to: -5.5, late: -9.5, last: -11 },
  late: 0.5,
  /** They stay in while it rains harder than this, 0-1. */
  rain: 0.4,
  /** In the air from one tree, and on screen from all of them. */
  stream: 30,
  most: 45,
  /** How fast that takes some away as another tree comes into view, as a share of them a second. */
  thin: 0.1,
  /** They come out in bursts of so many, which take up so large a share of the time between two. */
  burst: [2, 8],
  spread: 0.72,
  /** m/s; and at first only so much of it, for so many seconds. */
  speed: [6.6, 8.8],
  slow: 0.7,
  settle: 9,
  /** Each goes on for at least this share of the way before it is gone. */
  leaves: 0.5,
  /** From where on they spread out, as a share of the way, and to how many times as wide. */
  fan: [0.4, 4],
  /** Least room for each along the way, in characters: from afar there are fewer. */
  room: 1.5,
  /** How far beside each other they fly: m, but at least so many rows, and at most so many m. */
  lane: { m: 2.2, rows: 0.95, most: 6 },
  /** The share of the lamps that may have bats, of which none is closer to the next, m. */
  lamps: 0.17,
  apart: 40,
  /** On screen by all the lamps. */
  hunters: 10,
  /** Half of the way round their lamp, m: usually, and how far it takes them into the dark at times. */
  round: 3.3,
  dark: 7,
  /** Late at night this share of the lamps still has some; from when to when the others go, minutes. */
  lateLamps: 0.35,
  bedtime: [22.75 * 60, 24 * 60],
  /** They fly off so far, m, within so many s, and take so long to come back, each a while after the lamp. */
  off: 14,
  leave: 1.5,
  come: 3,
  /** How close the cursor makes them swerve: characters, but at least and at most so many m. */
  shy: { characters: 4, m: [5, 12] },
  /**
   * One that moves shoos them: so many characters at least, within the last so many s. However soon
   * it is gone again, they go on swerving, and are seen to flee, for so long, s. Of one that lies
   * still they only keep clear.
   */
  shoo: { moves: 0.5, still: 1, swerves: 0.3, flees: 0.6 },
  /** How fast they swerve, m/s. */
  swerve: 15,
} as const;

export const STREAM_LABEL = 'Bats leaving their tree (simulated)';
export const HUNTER_LABEL = 'Bat hunting by a streetlight (simulated)';

const TAU = 2 * Math.PI;
const NOON = 12 * 60;
/** A longer gap than this, s, is somewhere else in time: nobody watched, or the clock was set. */
const AWAY = 5;
/** So many places a burst has among all the numbers of the bats that ever leave a tree. */
const PLACES = 16;
/** How far ahead the way a bat faces is taken from, s. */
const AHEAD = 0.12;
const NONE: Wild = {};

/** The share of the bats that leave their trees, with the sun so high on its way down. */
export function leaving(sunAltitude: number): number {
  const { first, from, to, late, last } = BATS.sun;
  if (sunAltitude >= to) return ramp(sunAltitude, first, from);
  return sunAltitude >= late
    ? 1 - (1 - BATS.late) * ramp(sunAltitude, to, late)
    : BATS.late * (1 - ramp(sunAltitude, late, last));
}

/** The share of the lamps with bats that have theirs now: most of them until late in the evening. */
export function hunting(minutes: number, sunAltitude: number): number {
  if (minutes >= NOON)
    return 1 - (1 - BATS.lateLamps) * ramp(minutes, BATS.bedtime[0], BATS.bedtime[1]);
  return BATS.lateLamps * ramp(sunAltitude, -9, -12);
}

/** M east and north of a tree or a lamp. */
type Spot = readonly [number, number];
/** Which way the cursor went since the last frame. */
type Sweep = { from: Spot; to: Spot };
/** What a bat has of its own: how it flutters about, and how far it has swerved. */
type Bat = {
  seed: number;
  drawSeed: number;
  /** Two waves each way that never meet: how fast they go, radians a second, and where they start. */
  waves: readonly number[];
  /** How far it is off its way for the cursor, m east and north, and to which side it goes round it. */
  push: [number, number];
  side: number;
  /** When the cursor last shooed it, s, and from where, m. */
  shooed: number;
  from: Spot;
};
function batOf(seed: number, ordinal: number): Bat {
  const own = Math.floor(sample(seed, ordinal, 31) * 0x1_0000_0000);
  return {
    seed: own,
    drawSeed: drawSeedOf(seed, ordinal),
    waves: Array.from({ length: 8 }, (_, i) =>
      i & 1 ? TAU * sample(own, i, 32) : between(i & 2 ? [4.6, 7] : [1.7, 3.1], sample(own, i, 32)),
    ),
    push: [0, 0],
    side: 0,
    shooed: -Infinity,
    from: [0, 0],
  };
}
/** How far it flutters off its way at a time, m east or north (`axis`). */
const flutter = ({ waves }: Bat, time: number, axis: 0 | 1) => {
  const at = axis * 4;
  return (
    0.75 * Math.sin(waves[at]! * time + waves[at + 1]!) +
    0.4 * Math.sin(waves[at + 2]! * time + waves[at + 3]!)
  );
};

/** One that has left its tree. */
type Flier = Bat & { born: number; speed: number; lane: number; ends: number; start: readonly [number, number] }; // prettier-ignore
/** Those of a tree that are on their way, by number; the ones that stayed in are undefined. */
type Stream = Map<number, Flier | undefined>;

/** One that hunts by a lamp. */
type Hunter = Bat & {
  /** 1 while it is there and 0 once it is gone; past either, it takes its time to notice. */
  here: number;
  waits: number;
  /** Which way it flies off, and comes from. */
  off: number;
  /** Which way round its lamp it goes, and at what pace, radians a second. */
  pace: number;
};
type Lamp = LegacyStreetFixture & { kind: 'streetlight' };
type Haunt = { key: number; lamp: Lamp; rank: number };
/** The bats of a lamp in view. `there`: they are to be there, or else to leave. */
type Crew = { at: LngLat; rank: number; bats: readonly Hunter[]; there: boolean | undefined };
const crewOf = ({ key, lamp, rank }: Haunt): Crew => ({
  at: lamp.tip,
  rank,
  there: undefined,
  bats: Array.from({ length: 1 + Math.floor(3 * sample(key, 0, 44) ** 1.6) }, (_, i) => {
    const bat = batOf(key, i);
    const own = (tag: number) => sample(bat.seed, 0, tag);
    return {
      ...bat,
      here: 0,
      waits: own(61),
      off: TAU * own(62),
      pace: (own(63) < 0.5 ? 1 : -1) * between([1.1, 1.5], own(64)),
    };
  }),
});

/** The lamps with bats among the fixtures. A lamp has the same number however the map is cut. */
export function hauntsOf(fixtures: readonly StreetFixture[]): Haunt[] {
  const all: Haunt[] = [];
  for (const lamp of fixtures) {
    if (lamp.kind !== 'streetlight' || lamp.state === LampState.dead) continue;
    const [lng, lat] = lamp.base;
    const key = Math.imul(Math.round(lng * 1e6), 0x9e3779b1) ^ Math.round(lat * 1e6);
    const rank = sample(key, 0, 41);
    if (rank < BATS.lamps) all.push({ key, lamp, rank });
  }
  if (!all.length) return all;
  const { to } = localMetricProjection(all[0]!.lamp.base);
  const kept: { x: number; y: number }[] = [];
  return all
    .sort((a, b) => a.rank - b.rank)
    .filter(({ lamp }) => {
      const [x, y] = to(lamp.base);
      if (kept.some((one) => Math.hypot(one.x - x, one.y - y) < BATS.apart)) return false;
      kept.push({ x, y });
      return true;
    });
}

/** Where a bat is, m east and north of its tree or lamp; which way its way goes there, and how far along it is, m. */
type Place = { x: number; y: number; east: number; north: number; on: number };
const placeOf = (): Place => ({ x: 0, y: 0, east: 0, north: 0, on: 0 });

/** How far a bat has gone `age` s after it left its crown, m: slowly at first. */
const flown = (speed: number, age: number) =>
  speed * (age - (1 - BATS.slow) * BATS.settle * (1 - Math.exp(-age / BATS.settle)));

/** Where a bat of a stream is `age` s after it left. `lane`: how far beside the way they fly, m. */
function streamAt(roost: Roost, bat: Flier, age: number, time: number, lane: number, out: Place) {
  const { way, left, length, wheel } = roost;
  const on = flown(bat.speed, age);
  const at = Math.min(Math.max(0, on / ROOST.step), way.length / 2 - 1.001);
  const i = Math.floor(at);
  /** Between two of the points, for either axis. */
  const along = (line: Float32Array, axis: 0 | 1) =>
    line[2 * i + axis]! + (line[2 * i + 2 + axis]! - line[2 * i + axis]!) * (at - i);
  const [leftX, leftY] = [along(left, 0), along(left, 1)];
  // In the crown each starts from a place of its own.
  const free = smooth(ramp(on, 0, 14));
  const fan = 1 + (BATS.fan[1] - 1) * smooth(ramp(on / length, BATS.fan[0], 1));
  // The whole line sways a little, and slowly.
  const sway = 2.5 * smooth(ramp(on - wheel, 0, 50)) * Math.sin(on / 28 - time / 5);
  const beside = free * bat.lane * lane * fan + sway;
  const loose = 0.3 + 0.7 * free;
  out.x = along(way, 0) + leftX * beside + bat.start[0] * (1 - free) + loose * flutter(bat, age, 0);
  out.y = along(way, 1) + leftY * beside + bat.start[1] * (1 - free) + loose * flutter(bat, age, 1);
  out.east = leftY;
  out.north = -leftX;
  out.on = on;
}

/** 0-1-0 for the `lasts` s that something takes, once in so many `seconds`; `wave` says when. */
const every = (time: number, seconds: number, lasts: number, wave: number) => {
  const at = ((time / seconds + wave) % 1) * (seconds / lasts);
  return at < 1 ? 0.5 - 0.5 * Math.cos(TAU * at) : 0;
};
/**
 * Where a hunter is: round its lamp at no even pace, now and then straight through the light, and at
 * times away in the dark.
 */
function hunterAt(bat: Hunter, time: number, out: Place) {
  const { waves, pace } = bat;
  const [a, b, c, d] = [waves[1]!, waves[3]!, waves[5]!, waves[7]!];
  const angle = pace * time + a + 0.8 * Math.sin(0.6 * time + b) + 0.35 * Math.sin(1.7 * time + c);
  const far =
    BATS.round +
    1.1 * Math.sin(1.1 * time + d) -
    (BATS.round + 2) * every(time, 5 + 0.4 * c, 2, b / TAU);
  // Each time it is another way into the dark.
  const trip = 11 + d,
    away = BATS.dark * every(time, trip, 6, a / TAU),
    dark = TAU * sample(bat.seed, Math.floor(time / trip + a / TAU), 65);
  const gone = BATS.off * (1 - Math.min(1, bat.here)) ** 1.5;
  out.x = Math.cos(angle) * far + Math.cos(dark) * away + Math.cos(bat.off) * gone + 0.4 * flutter(bat, time, 0); // prettier-ignore
  out.y = Math.sin(angle) * far + Math.sin(dark) * away + Math.sin(bat.off) * gone + 0.4 * flutter(bat, time, 1); // prettier-ignore
}

export class Bats implements Troop {
  private roosts: readonly RoostInView[] = [];
  private streams = new Map<number, Stream>();
  private crews = new Map<number, Crew>();
  private haunts: { of: readonly StreetFixture[]; all: Haunt[] } | undefined;
  /** The shared time and Life's own in the last frame, and how far they are behind the first, s. */
  private time = -Infinity;
  private clock = 0;
  private lag = 0;
  /** Whether the streetlights were on. */
  private lit: boolean | undefined;
  /** The share of the bats that show, for want of room among so many; 0 before the first. */
  private crowd = 0;
  /** What a frame works with: seconds since the last, and how near the cursor makes them swerve, m. */
  private dt = 0;
  private shy = 0;
  /** Where the cursor was in the last frame and is in this one, and since when it hardly moved, s. */
  private sweep: { from: LngLat; to: LngLat } | undefined;
  private rest: { at: LngLat; since: number } | undefined;
  private shoos = false;
  private poked: LngLat | undefined;
  private added: VisibleAgent[] = [];
  private here = placeOf();
  private next = placeOf();

  update(scene: WildScene): Wild {
    const { zoom, sunAltitude, minutes, lit } = scene;
    const { first, last } = BATS.sun;
    // A degree more at either end: those who stay in before the first one leaves are counted too.
    const dusk = minutes >= NOON && sunAltitude < first + 1 && sunAltitude > last - 1;
    if (zoom < BATS.zoom[0] || !(dusk || lit || this.crews.size)) {
      if (this.streams.size || this.crews.size) this.clear();
      this.poked = undefined;
      this.lit = lit;
      return NONE;
    }
    const before = this.time;
    const time = this.tick(scene);
    this.track(scene, time, this.time - before < 0.5);
    const { characters, m } = BATS.shy;
    this.shy = Math.min(m[1], Math.max(m[0], characters * scene.wide));
    this.added = [];
    if (dusk) this.fly(scene, time);
    else this.streams.clear();
    this.hunt(scene, time);
    this.lit = lit;
    return this.added.length ? { added: this.added, fastest: BATS.speed[1] } : NONE;
  }

  /**
   * The shared time, but it stands still with everybody else while Life is held. Afterwards they fly a
   * little faster until they have caught up.
   */
  private tick({ time, clock }: WildScene): number {
    const [past, lived] = [time - this.time, clock - this.clock];
    [this.time, this.clock] = [time, clock];
    if (past < 0 || past > AWAY) {
      this.clear();
      this.lag = this.dt = 0;
      return time;
    }
    if (lived > 0) this.lag -= Math.min(this.lag, 0.25 * past);
    else this.lag += past;
    this.dt = lived > 0 ? Math.min(past, 0.1) : 0;
    return time - this.lag;
  }

  /** Looks where the cursor went, `on` from the last frame, or where the visitor clicked. */
  private track({ cursor, wide }: WildScene, time: number, on: boolean) {
    const { poked, sweep, rest } = this;
    const { moves, still } = BATS.shoo;
    const at = poked ?? cursor;
    this.poked = undefined;
    this.sweep = at && { from: (on && !poked && sweep?.to) || at, to: at };
    const off = at && rest ? Math.hypot(...localMetricProjection([...rest.at]).to(at)) : Infinity;
    if (!at) this.rest = undefined;
    else if (poked || off > moves * wide) this.rest = { at, since: time };
    this.shoos = !!this.rest && time - this.rest.since < still;
  }
  private sweepBy(to: (at: LngLat) => [number, number]): Sweep | undefined {
    const { sweep } = this;
    return sweep && { from: to(sweep.from), to: to(sweep.to) };
  }

  /** The streams from the trees. */
  private fly(scene: WildScene, time: number) {
    const { zoom, sunAltitude, rain, crowd, wide, tall, bounds } = scene;
    const { streams, here, next } = this;
    const share = rain > BATS.rain ? 0 : leaving(sunAltitude) * crowd;
    const near = smooth(ramp(zoom, BATS.zoom[0], BATS.zoom[1]));
    const { m, rows, most } = BATS.lane;
    const lane = Math.min(most, Math.max(m, rows * tall));
    this.roosts = roostsIn(scene.tiles, bounds) ?? this.roosts;
    const { roosts } = this;
    // Those of several trees share the screen, where one that is out of it has only the end of its
    // way; when another one comes into view, bats go one by one.
    const [west, south, east, north] = bounds;
    let trees = 0;
    for (const { roost, shut } of roosts) {
      const [lng, lat] = roost.at;
      if (!shut) trees += lng > west && lng < east && lat > south && lat < north ? 1 : 0.4;
    }
    const aim = Math.min(1, (0.92 * BATS.most) / BATS.stream / Math.max(1, trees));
    const step = BATS.thin * this.dt;
    this.crowd = this.crowd ? this.crowd + Math.min(step, Math.max(-step, aim - this.crowd)) : aim;
    for (const seed of streams.keys())
      if (!roosts.some(({ roost }) => roost.seed === seed)) streams.delete(seed);
    let seen = 0;
    for (const { roost, shut } of roosts) {
      let stream = streams.get(roost.seed);
      if (!stream) streams.set(roost.seed, (stream = new Map<number, Flier | undefined>()));
      this.leave(roost, stream, time, shut ? 0 : share);
      const flat = localMetricProjection(roost.at);
      const sweep = this.sweepBy(flat.to);
      const [across, up] = roost.spans;
      const fits = Math.max(across / wide, up / tall) / BATS.room;
      const shown = near * Math.min(this.crowd, fits / BATS.stream);
      for (const bat of stream.values()) {
        if (!bat || bat.ends < 0) continue;
        const age = time - bat.born;
        streamAt(roost, bat, age, time, lane, here);
        // It leaves room for another one.
        if (here.on > bat.ends * roost.length) bat.ends = -1;
        else if (seen < BATS.most && sample(bat.seed, 0, 53) < shown) {
          streamAt(roost, bat, age + AHEAD, time + AHEAD, lane, next);
          this.swerve(bat, sweep, time);
          seen += +this.add(bat, flat.from, bounds, STREAM_LABEL);
        }
      }
    }
  }

  /**
   * Who of a tree is out. Its bats have numbers, a burst after the other, and each goes or stays in as
   * it is first seen: nobody then appears or vanishes halfway as the light goes.
   */
  private leave({ seed, length, crown }: Roost, stream: Stream, time: number, share: number) {
    const [few, many] = BATS.burst;
    // As long as it takes to have nearly as many in the air as there may be.
    const lasts = (length * (1 + BATS.leaves)) / (BATS.speed[0] + BATS.speed[1]) + 2;
    const apart = (lasts * (few + many)) / 2 / (0.85 * BATS.stream);
    const first = Math.floor((time - length / BATS.speed[0] - 3) / apart) - 1;
    let out = 0;
    for (const [number, bat] of stream)
      if (number < first * PLACES) stream.delete(number);
      else if (bat && bat.ends > 0) out++;
    const gap = (BATS.spread * apart) / many;
    for (let burst = first; burst * apart <= time; burst++) {
      const size = few + Math.floor((many - few + 1) * sample(seed, burst, 51));
      const opens = (burst + 0.25 * sample(seed, burst, 52)) * apart;
      for (let i = 0; i < size; i++) {
        const number = burst * PLACES + i;
        const born = opens + gap * (i + 0.6 * sample(seed, number, 54));
        if (born > time || stream.has(number)) continue;
        const bat = batOf(seed, number);
        const own = (tag: number) => sample(bat.seed, 0, tag);
        const speed = between(BATS.speed, own(58)),
          ends = between([BATS.leaves, 1], own(60));
        if (out >= BATS.stream || own(55) >= share || flown(speed, time - born) > ends * length) {
          stream.set(number, undefined);
          continue;
        }
        out++;
        const [angle, off] = [TAU * own(56), Math.min(4, 0.35 * crown) * Math.sqrt(own(57))];
        const start = [Math.cos(angle) * off, Math.sin(angle) * off] as const;
        stream.set(number, { ...bat, born, speed, lane: 2 * own(59) - 1, ends, start });
      }
    }
  }

  /** Those by the lamps. */
  private hunt(scene: WildScene, time: number) {
    const { fixtures, bounds, lit, rain, minutes, sunAltitude } = scene;
    const { crews, dt, here, next } = this;
    if (!lit && !crews.size) return;
    if (this.haunts?.of !== fixtures) this.haunts = { of: fixtures, all: hauntsOf(fixtures) };
    const out = lit && rain <= BATS.rain && scene.zoom >= BATS.lampZoom;
    const share = out ? hunting(minutes, sunAltitude) * scene.crowd : 0;
    const [west, south, east, north] = bounds;
    // The lamps just out of view keep theirs, so that they come and go over its edge.
    const { off } = BATS;
    const [w, s] = localMetricProjection([west, south]).from([-off, -off]);
    const [e, n] = localMetricProjection([east, north]).from([off, off]);
    const inView = ([lng, lat]: LngLat) => lng > w && lng < e && lat > s && lat < n;
    const burning = new Set<number>();
    for (const haunt of this.haunts.all) {
      const { key, lamp } = haunt;
      if (!lit || !inView(lamp.tip)) continue;
      if (!lamp.out) burning.add(key);
      if (!crews.has(key)) crews.set(key, crewOf(haunt));
    }
    // Whoever is there stays; after them the lamps get theirs in an order of their own.
    const order = [...crews].sort(([, a], [, b]) => +!!b.there - +!!a.there || a.rank - b.rank);
    let hunters = 0;
    for (const [key, crew] of order) {
      const { at, bats } = crew;
      if (!inView(at)) {
        crews.delete(key);
        continue;
      }
      const there =
        burning.has(key) && sample(key, 0, 43) < share && hunters + bats.length <= BATS.hunters;
      if (there) hunters += bats.length;
      // They are at a lamp that comes into view, but not yet at one that has just gone on.
      if (crew.there === undefined)
        for (const bat of bats) bat.here = there && this.lit !== false ? 1 : -bat.waits;
      crew.there = there;
      const flat = localMetricProjection(at);
      const sweep = this.sweepBy(flat.to);
      for (const bat of bats) {
        bat.here = there
          ? Math.min(1 + 0.3 * bat.waits, bat.here + dt / BATS.come)
          : Math.max(-bat.waits, bat.here - dt / BATS.leave);
        if (bat.here <= 0) continue;
        hunterAt(bat, time, here);
        hunterAt(bat, time + AHEAD, next);
        // Its way turns all the time, so it keeps off the cursor whichever side that is on.
        const cursor = this.nearBy(bat, sweep, time);
        const [x, y] = cursor ? [here.x - cursor[0], here.y - cursor[1]] : [0, 0];
        const far = Math.hypot(x, y) || 1;
        const by = Math.max(0, this.shy - far) / far;
        this.shove(bat, x * by, y * by);
        this.add(bat, flat.from, bounds, HUNTER_LABEL);
      }
      if (!lit && bats.every((bat) => bat.here <= 0)) crews.delete(key);
    }
  }

  /**
   * Where the cursor is too close to a bat that is `here`, if it is: the nearest point of the way it
   * went since the last frame, or a quick wave would be past them unseen. One that was shooed keeps off
   * that place for a moment more.
   */
  private nearBy(bat: Bat, sweep: Sweep | undefined, time: number): Spot | undefined {
    const { here, shy } = this;
    if (sweep) {
      const { from, to } = sweep;
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const on = ((here.x - from[0]) * dx + (here.y - from[1]) * dy) / (dx * dx + dy * dy || 1);
      const share = Math.min(1, Math.max(0, on));
      const spot = [from[0] + dx * share, from[1] + dy * share] as const;
      if (Math.hypot(here.x - spot[0], here.y - spot[1]) < shy) {
        if (this.shoos) [bat.shooed, bat.from] = [time, spot];
        return spot;
      }
    }
    return time - bat.shooed < BATS.shoo.swerves ? bat.from : undefined;
  }
  /**
   * Has a bat that is `here` fly round the cursor, on the side that is away from it: the more to its
   * side the nearer it gets, and back on its way behind it.
   */
  private swerve(bat: Bat, sweep: Sweep | undefined, time: number) {
    const { here, shy } = this;
    const cursor = this.nearBy(bat, sweep, time);
    const leftOf = ([x, y]: Spot) => (here.y - y) * here.east - (here.x - x) * here.north;
    let aim = 0;
    if (cursor) {
      const [x, y] = [here.x - cursor[0], here.y - cursor[1]];
      const along = (x * here.east + y * here.north) / shy,
        left = leftOf(cursor);
      if (Math.abs(along) < 1 && Math.abs(left) < shy) {
        // Ahead of a hand that sweeps over it.
        bat.side ||= leftOf(sweep?.from ?? cursor) < 0 ? -1 : 1;
        aim = bat.side * Math.max(0, shy * (1 - along * along) - bat.side * left);
      }
    }
    this.shove(bat, -here.north * aim, here.east * aim);
    if (!aim && Math.hypot(...bat.push) < 0.1) bat.side = 0;
  }
  /** Has a bat go so far off its way, m east and north, or back on it: it takes a moment to do either. */
  private shove({ push }: Bat, x: number, y: number) {
    const { dt } = this;
    const soon = 1 - Math.exp(-(x || y ? 8 : 3) * dt);
    const [dx, dy] = [(x - push[0]) * soon, (y - push[1]) * soon];
    const most = Math.min(1, (BATS.swerve * dt) / (Math.hypot(dx, dy) || 1));
    push[0] += dx * most;
    push[1] += dy * most;
  }

  /** Adds one that is `here`, if it is in view; it faces where it is `next`. */
  private add(
    bat: Bat,
    from: (at: LngLat) => [number, number],
    [west, south, east, north]: WildScene['bounds'],
    label: string,
  ): boolean {
    const { here, next } = this;
    const x = here.x + bat.push[0],
      y = here.y + bat.push[1];
    const at = from([x, y]);
    const [lng, lat] = at;
    if (lng < west || lng > east || lat < south || lat > north) return false;
    const [dx, dy] = [next.x - here.x, next.y - here.y];
    const long = Math.hypot(dx, dy) || 1;
    const flap = Math.floor(this.time * 10 + (bat.seed & 63) / 64) & 1;
    this.added.push({
      kind: 'bird',
      lng,
      lat,
      ahead: from([x + dx / long, y + dy / long]),
      flap,
      bird: {
        species: 'bat',
        pose: flap ? BirdPose.raised : BirdPose.spread,
        ...(this.time - this.lag - bat.shooed < BATS.shoo.flees && { flees: true }),
      },
      drawSeed: bat.drawSeed,
      fieldLabel: label,
    });
    return true;
  }

  /** The visitor clicked there: it shoos them like a hand that comes by. */
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.sweep = this.rest = this.poked = undefined;
    this.roosts = [];
    this.crowd = 0;
    this.streams.clear();
    this.crews.clear();
  }
}
