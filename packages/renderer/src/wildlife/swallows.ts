/**
 * The flock at sunset (SPEC.md §4 "Wildlife"): hundreds of swallows that gather over the fields and
 * turn together (swallows-way.ts). Where each of them is follows from the shared time, so all who look at
 * a flock see it alike; only how it parts round the cursor, and who comes down for the night, is the
 * visitor's own. From straight above a bird with its wings swept back is an arrow head that points
 * its way, and a thin line across it while it banks: a turn is a wave of lines that runs through
 * them, and behind it all of them point the new way.
 */
import { localMetricProjection } from '@atlas/shared';
import { BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { ramp } from '../life/sky';
import { between } from '../touch/ink';
import { nearestOn, SharedTime, Wave, WAVE, type Sweep } from './fliers';
import {
  homesIn,
  placeIn,
  placesOf,
  SHAPE,
  shapeAt,
  spotOn,
  WAY,
  type Home,
  type Shape,
  type Spot,
} from './swallows-way';
import { smooth } from './roost-trees';
import type { LngLat, Swarm, Troop, Wild, WildScene } from './scene';
import { townsOf } from './towns';

export const FLOCK = {
  /** No flock is on the map before the first of these zooms; from the second it is all there. */
  zoom: [16, 16.5],
  /**
   * How many there are by the sun, degrees above the horizon: the first ones come, all of them are
   * there from here to here, then only so large a share, and the last one is down.
   */
  sun: { first: 9, from: 5, to: -7, late: -11, last: -12.5 },
  late: 0.36,
  /** They stay away while it rains harder than this, 0-1. */
  rain: 0.4,
  /** On screen at once. */
  flocks: 2,
  /**
   * They choose their fields once no new tile has come for so long, s. Else which of two that are
   * close together has the flock would depend on whose tile was the first.
   */
  settles: 1,
  /** Room for each, in characters, up close and from afar: there are fewer there, but more to a dot. */
  room: [3, 2],
  /** m/s, and how far it gets ahead of that and falls behind, m, once in so many s. */
  speed: 12.5,
  surge: [9, 41],
  /** From how many meters a character they are dots, and as large as they are drawn up close. */
  dots: 3,
  /** One that comes down for the night, or up from it, takes so long, s; and so long until all have. */
  land: 4,
  one: 9,
  /**
   * Where there is a town to sleep in, so near, m, they don't come down but make off to it, for so
   * long, s, and turn that way within so long, s.
   */
  town: { near: 9000, lasts: 45, turns: 2.4 },
  /** How close the cursor may come, m. */
  shy: 11,
  /** One that moves is fled from so many times as far away: those that made way are not that close. */
  flees: 1.5,
  /** So many birds that close to it have the flock part: each half goes so far aside, m, so soon, 1/s. */
  hit: 4,
  part: { far: 13, soon: 3.2 },
  /**
   * One that is waved through them faster than this, m/s, cuts them along its way. Past a slower one
   * they fly on either side.
   */
  cuts: 40,
  /** They stay apart for so long after it has left them, s. */
  apart: 2.6,
  /**
   * How fast the alarm runs through them, m/s, how long each of them banks for it, s, how far it
   * gets before only a third of them still do, m, and how soon there may be another one, s.
   */
  alarm: { speed: 42, lasts: 0.3, reach: 42, again: 1.3 },
  /** How hard and how fast they may be off their way, m/s² and m/s. */
  hard: 42,
  fast: 15,
  /** How soon they are where they want to be: as they swerve, and as they flow back, 1/s. */
  swerve: 4.6,
  back: 1.15,
  /** How hard they turn, 0-1, or swerve, m/s to the side, before they show as a line. */
  banks: 0.42,
  leans: 5.5,
} as const;

export const FLOCK_LABEL = 'Flock of swallows at sunset (simulated)';

const TAU = 2 * Math.PI;
const NOON = 12 * 60;
/** How far a flock may be from the middle of its round, m. */
const REACH = Math.hypot(...WAY.reach) + SHAPE.radius * SHAPE.long[1];
const NONE: Wild = {};

/** The share of the birds that are there with the sun so high on its way down. */
export function gathered(sunAltitude: number): number {
  const { first, from, to, late, last } = FLOCK.sun;
  if (sunAltitude >= to) return ramp(sunAltitude, first, from);
  return sunAltitude >= late
    ? 1 - (1 - FLOCK.late) * ramp(sunAltitude, to, late)
    : FLOCK.late * (1 - ramp(sunAltitude, late, last));
}

/**
 * Their colors, 0xRRGGBB, as the sun goes down and once it has: dusky, but light enough to be told
 * from the ground, and warm where a wing is turned to the light in the west.
 */
const COLORS = {
  sunset: { body: 0xd9cbee, dark: 0x9c8fbd, glint: 0xffc07a },
  night: { body: 0xaaa4d2, dark: 0x7f79a6, glint: 0xe8cfe0 },
} as const;
const PAINTS = ['body', 'dark', 'glint'] as const;
const mixed = (from: number, to: number, share: number) =>
  [16, 8, 0].reduce((all, by) => {
    const [a, b] = [(from >> by) & 255, (to >> by) & 255];
    return all * 256 + Math.round(a + (b - a) * share);
  }, 0);

/** What a bird is up to: down in the field, in the flock, or on its way from one to the other. */
const Is = { down: 0, flying: 1, rising: 2, landing: 3 } as const;
/** What a bird has of its own: two waves of its own, how fast and from where. */
const OWN = 5;
let owns: Float32Array | undefined;
const ownsOf = () =>
  (owns ??= Float32Array.from({ length: SHAPE.birds * OWN }, (_, i) => {
    const share = sample(Math.floor(i / OWN), i % OWN, 71);
    return i % OWN === 4 ? share : i & 1 ? TAU * share : 0.5 + 0.7 * share;
  }));

/** It starts from all along the way the cursor went, at a time. */
type Alarm = Sweep & { at: number };
/** How the cursor has parted a flock: to either side of which line, m, and from when until when. */
type Parting = {
  east: number;
  north: number;
  at: number;
  until: number;
  /** From when on another wave may cut it anew. */
  whole: number;
  /** How far those on either side go. */
  far: readonly [number, number];
  /** What the sound hears of it, once the visitor shoos them. */
  split: Swarm['split'];
};
type Flock = {
  home: Home;
  /** Which way the town is that they sleep in, one long, if there is one. */
  bed?: readonly [east: number, north: number] | undefined;
  flat: ReturnType<typeof localMetricProjection>;
  /** Which bird is up to what, since when, and from where: x, y and its way there, m a second. */
  is: Uint8Array;
  since: Float64Array;
  from: Float32Array;
  /** How far each is off its way for the cursor, m east and north, and how fast that changes. */
  push: Float32Array;
  /** Which side of the line it is on, how long the alarm takes to it, s, and how it goes round. */
  side: Int8Array;
  delay: Float32Array;
  round: Int8Array;
  /** When the cursor last shooed it, s. */
  shooed: Float64Array;
  parting: Parting | undefined;
  alarms: Alarm[];
  seeds: Int32Array;
};

const flockOf = (home: Home, share: number): Flock => {
  const { birds } = SHAPE;
  return {
    home,
    flat: localMetricProjection(home.at),
    is: new Uint8Array(birds).fill(Is.flying, 0, Math.round(share * birds)),
    since: new Float64Array(birds),
    from: new Float32Array(4 * birds),
    push: new Float32Array(4 * birds),
    side: new Int8Array(birds),
    delay: new Float32Array(birds),
    round: new Int8Array(birds),
    shooed: new Float64Array(birds),
    parting: undefined,
    alarms: [],
    seeds: Int32Array.from({ length: birds }, (_, i) => drawSeedOf(home.seed, i)),
  };
};

/** How far along its round a flock is. */
const alongAt = (time: number) =>
  FLOCK.speed * time + FLOCK.surge[0] * Math.sin((TAU * time) / FLOCK.surge[1]);

/**
 * The character of a bird that flies so far east and north: an arrow head, or while it banks a line
 * across its way, which leans on the diagonals. Either is the same on both sides of its way.
 */
export function markOf(east: number, north: number, banks: boolean): string {
  const x = Math.abs(east),
    y = Math.abs(north);
  if (!banks) return x > y ? (east > 0 ? '>' : '<') : north > 0 ? '^' : 'v';
  return x < 0.41 * y ? '-' : y < 0.41 * x ? '|' : east * north > 0 ? '\\' : '/';
}

export class Swallows implements Troop {
  private flocks = new Map<number, Flock>();
  private homes: readonly Home[] = [];
  /** When the last of the tiles came, s. */
  private arrived = -Infinity;
  private shared = new SharedTime();
  private wave = new Wave();
  /** What the last `update` has in the air. */
  swarms: Swarm[] = [];
  /** What a frame works with. */
  private shape = {} as Shape;
  private spot = {} as Spot;
  private at = { x: 0, y: 0 };
  /** How far off its way a bird would be, m east and north, and how soon, 1/s. */
  private want = { x: 0, y: 0, soon: 0 };

  update(scene: WildScene): Wild {
    const { zoom, sunAltitude, minutes, rain, crowd } = scene;
    const { first, last } = FLOCK.sun;
    const { flocks } = this;
    // A degree more at either end, for those who are still on their way down.
    const evening = minutes >= NOON && sunAltitude < first && sunAltitude > last - 1;
    if (zoom < FLOCK.zoom[0] || !evening) {
      if (flocks.size) this.clear();
      this.wave.clear();
      return NONE;
    }
    if (!this.shared.tick(scene)) this.clear();
    const time = this.shared.now;
    this.wave.look(scene, time);
    const share = rain > FLOCK.rain ? 0 : gathered(sunAltitude) * crowd;
    this.gather(scene, time, share);
    const added: VisibleAgent[] = [];
    this.swarms = [];
    for (const [seed, flock] of flocks) {
      flock.bed = this.bedOf(scene, flock);
      const stays = this.homes.some((home) => home.seed === seed);
      if (!this.fly(flock, scene, time, stays ? share : 0, added) && !stays) flocks.delete(seed);
    }
    return added.length ? { added, fastest: FLOCK.speed + 2 } : NONE;
  }

  /** The way to the town they sleep in, if they do. */
  private bedOf({ quarters, swallows }: WildScene, { flat }: Flock): Flock['bed'] {
    if (!quarters || !swallows) return undefined;
    let nearest: number = FLOCK.town.near,
      bed: Flock['bed'];
    for (const { at } of townsOf(quarters)) {
      const [x, y] = flat.to([...at]);
      const far = Math.hypot(x, y);
      if (far < nearest) [nearest, bed] = [far, [x / far, y / far]];
    }
    return bed;
  }

  /** Which homes have their flock: those that had it keep it for as long as they are in view. */
  private gather({ tiles, bounds }: WildScene, time: number, share: number) {
    const { flocks } = this;
    const all = homesIn(tiles, bounds, REACH, (seed) => flocks.has(seed));
    if (!all) this.arrived = time;
    if (!all || time - this.arrived < FLOCK.settles) return;
    this.homes = all.slice(0, FLOCK.flocks);
    const some = flocks.size > 0;
    const [west, south, east, north] = bounds;
    const shows = ({ at: [lng, lat] }: Home) =>
      lng > west && lng < east && lat > south && lat < north;
    // One that has to go comes down bird by bird if its field is in the view, and one that takes its
    // place comes up the same way. Whoever has just come, or comes to their field, finds them in the
    // air.
    for (const [seed, { home }] of flocks)
      if (!this.homes.some((one) => one.seed === seed) && !shows(home)) flocks.delete(seed);
    for (const home of this.homes)
      if (!flocks.has(home.seed))
        flocks.set(home.seed, flockOf(home, some && shows(home) ? 0 : share));
  }

  /** Where a bird of a flock is without anything in its way, into `at`, and its way there, into `spot`. */
  private place(flock: Flock, i: number, time: number, along: number) {
    const { shape, spot, at } = this;
    const [places, own] = [placesOf(), ownsOf()];
    placeIn(shape, places[2 * i]!, places[2 * i + 1]!, at);
    const k = OWN * i;
    at.x += SHAPE.own * Math.sin(own[k]! * time + own[k + 1]!);
    at.y += SHAPE.own * Math.sin(own[k + 2]! * time + own[k + 3]!);
    spotOn(flock.home.way, along + at.x * shape.aheadEast + at.y * shape.aheadNorth, spot);
    at.x += spot.x;
    at.y += spot.y;
  }

  /**
   * Adds a flock's birds to `added`, or nobody if all of them are off the screen: one by one, each
   * that comes into the view would have the cells packed anew. Returns whether any is in the air.
   */
  private fly(
    flock: Flock,
    { zoom, wide, tall, bounds, cursor, sunAltitude }: WildScene,
    time: number,
    share: number,
    added: VisibleAgent[],
  ): boolean {
    const { shape, spot, at, want, wave } = this;
    const { dt } = this.shared;
    const { home, flat, is, since, from, push, round, shooed, alarms, seeds } = flock;
    const { birds } = SHAPE;
    const own = ownsOf();
    this.change(flock, Math.round(share * birds), time);
    shapeAt(home.seed, time, shape);
    const along = alongAt(time);
    // From afar there is only room for some of them.
    const near = smooth(ramp(zoom, FLOCK.zoom[0], FLOCK.zoom[1]));
    const room = between(FLOCK.room, ramp(wide, 2, 3.5));
    const fits = (Math.PI * SHAPE.radius ** 2) / (wide * tall) / room;
    const shown = near * Math.min(birds, fits);
    const dots = wide > FLOCK.dots;

    const mouse = cursor && flat.to(cursor),
      sweep = wave.over(flat.to);
    if (!mouse) round.fill(0);
    if (flock.parting && time > flock.parting.until) flock.parting = undefined;
    while (alarms[0] && time - alarms[0].at > 4) alarms.shift();

    const night = ramp(sunAltitude, 1, -10);
    const [body, dark, glint] = PAINTS.map((name) =>
      mixed(COLORS.sunset[name], COLORS.night[name], night),
    ) as [number, number, number];
    // By hand: the projection makes a new pair for each.
    const [lng0, lat0] = home.at;
    const [lng1, lat1] = flat.from([1, 1]);
    const perX = lng1 - lng0,
      perY = lat1 - lat0;
    const [left, bottom] = flat.to([bounds[0], bounds[1]]),
      [right, top] = flat.to([bounds[2], bounds[3]]);
    const others = added.length;
    let flying = false,
      shows = false,
      close = 0;
    // The birds in the air, whether or not there is room for them, and what they add up to.
    let [up, turning, sumX, sumY] = [0, 0, 0, 0];

    for (let i = 0; i < birds; i++) {
      const what = is[i]!,
        age = time - since[i]!;
      if (what === Is.down) continue;
      flying = true;
      if (what === Is.rising && age < 0) continue;
      const k = 4 * i;
      let x: number, y: number, east: number, north: number, glyph: string;
      let color: number = body;
      if (what === Is.flying || (what === Is.landing && age < 0)) {
        this.place(flock, i, time, along);
        want.x = want.y = 0;
        want.soon = FLOCK.back;
        const parts = this.partWith(flock, i, time);
        if (mouse) this.goRound(flock, i, mouse, parts);
        const scared = alarms.length > 0 && this.hear(flock, i, time);
        if (dt) this.shove(push, k);
        x = at.x + push[k]!;
        y = at.y + push[k + 1]!;
        if (sweep) {
          const [nx, ny] = nearestOn(sweep, [x, y]);
          const far = Math.hypot(x - nx, y - ny);
          if (far < FLOCK.shy) close++;
          if (wave.shoos && far < FLOCK.flees * FLOCK.shy) shooed[i] = time;
        }
        // It leans into a turn, and into a swerve.
        const aside = push[k + 3]! * spot.east - push[k + 2]! * spot.north;
        const leans = Math.abs(aside) > FLOCK.leans;
        const banks = leans || scared || Math.abs(spot.turns) > FLOCK.banks;
        if (banks) turning++;
        if (scared) color = glint;
        else if (banks) {
          // Its back is turned to the inside of the turn, and shines if that is to the west.
          const west = Math.sign(leans ? aside : spot.turns) * spot.north;
          color = west > 0.35 ? glint : west < -0.35 ? dark : body;
        }
        east = spot.east * FLOCK.speed + push[k + 2]!;
        north = spot.north * FLOCK.speed + push[k + 3]!;
        glyph = dots ? (banks ? "'" : i % 7 ? '.' : ':') : markOf(east, north, banks);
      } else if (what === Is.landing && flock.bed) {
        // Over the roofs to town, one after the next.
        const [bx, by] = flock.bed;
        const turned = 1 - Math.exp(-age / FLOCK.town.turns);
        const first = FLOCK.town.turns * turned,
          then = FLOCK.speed * (age - first);
        const sways = 5 * Math.sin(age / 2.7 + own[OWN * i + 1]!) * turned;
        x = from[k]! + from[k + 2]! * first + bx * then - by * sways;
        y = from[k + 1]! + from[k + 3]! * first + by * then + bx * sways;
        east = from[k + 2]! * (1 - turned) + bx * FLOCK.speed * turned;
        north = from[k + 3]! * (1 - turned) + by * FLOCK.speed * turned;
        glyph = dots ? (i % 7 ? '.' : ':') : markOf(east, north, Math.sin(2 * age + i) > 0.7);
      } else {
        // Slower and slower, down to its place for the night, or faster and faster up from it.
        const { land } = FLOCK;
        const lands = what === Is.landing;
        const flown = Math.min(land, lands ? age : land - age);
        const gone = (lands ? 1 : -1) * (flown - (flown * flown) / (2 * land));
        east = from[k + 2]!;
        north = from[k + 3]!;
        x = from[k]! + east * gone;
        y = from[k + 1]! + north * gone;
        const low = flown / land;
        if (low > 0.1) color = dark;
        glyph = low > 0.8 || dots ? '.' : low > 0.55 ? "'" : markOf(east, north, false);
      }
      up++;
      sumX += x;
      sumY += y;
      if (i >= shown) continue;
      shows ||= x > left - tall && x < right + tall && y > bottom - tall && y < top + tall;
      const far = Math.sqrt(east * east + north * north) || 1;
      const flap = Math.floor(6 * time + 8 * own[OWN * i + 4]!) & 1;
      added.push({
        kind: 'bird',
        lng: lng0 + x * perX,
        lat: lat0 + y * perY,
        ahead: [lng0 + (x + east / far) * perX, lat0 + (y + north / far) * perY],
        flap,
        bird: {
          species: 'swallow',
          pose: flap ? BirdPose.raised : BirdPose.spread,
          ...(time - shooed[i]! < WAVE.flees && { flees: true }),
          mark: { glyph, color },
        },
        drawSeed: seeds[i]!,
        fieldLabel: FLOCK_LABEL,
      });
    }
    if (!shows) added.length = others;
    if (sweep && dt && close >= FLOCK.hit) this.scare(flock, sweep, time, along);
    if (up) {
      const [lng, lat] = [lng0 + (sumX / up) * perX, lat0 + (sumY / up) * perY];
      this.swarms.push({ lng, lat, birds: up, turns: turning / up, split: flock.parting?.split });
    }
    return flying;
  }

  /** While a flock is parted each goes to its half, once the alarm has reached it; whether it does. */
  private partWith({ parting, side, delay }: Flock, i: number, time: number): boolean {
    if (!parting || time - parting.at < delay[i]!) return false;
    const { want } = this;
    const far = parting.far[side[i]! > 0 ? 1 : 0] * side[i]!;
    want.x = parting.east * far;
    want.y = parting.north * far;
    want.soon = FLOCK.part.soon;
    return true;
  }

  /** Who would pass near the cursor goes round it, on the side it is on. */
  private goRound({ round }: Flock, i: number, [mx, my]: readonly number[], parts: boolean) {
    const { at, spot, want } = this;
    const { shy } = FLOCK;
    const dx = at.x + want.x - mx!,
      dy = at.y + want.y - my!;
    const ahead = (dx * spot.east + dy * spot.north) / shy,
      left = dy * spot.east - dx * spot.north;
    // It makes way from some way before the cursor to a little behind it.
    const need = shy * (1 - (ahead / (ahead < 0 ? 1.8 : 1.2)) ** 2);
    if (need <= 0 || Math.abs(left) >= need) {
      round[i] = 0;
      return;
    }
    round[i] ||= left < 0 ? -1 : 1;
    const by = round[i] * need - left;
    want.x -= spot.north * by;
    want.y += spot.east * by;
    want.soon = parts ? Math.max(want.soon, FLOCK.swerve) : FLOCK.swerve;
  }

  /** Whether an alarm goes by a bird just now: it banks, and gives way a little. */
  private hear({ alarms, push }: Flock, i: number, time: number): boolean {
    const { at, want } = this;
    const { speed, lasts, reach } = FLOCK.alarm;
    let hears = false;
    for (const alarm of alarms) {
      const x = at.x + push[4 * i]!,
        y = at.y + push[4 * i + 1]!;
      const [nx, ny] = nearestOn(alarm, [x, y]);
      const dx = x - nx,
        dy = y - ny;
      const far = Math.sqrt(dx * dx + dy * dy) || 1;
      const late = time - alarm.at - far / speed;
      if (late < 0 || late > lasts) continue;
      const felt = Math.exp(-far / reach);
      if (ownsOf()[OWN * i + 4]! > 1.3 * felt) continue;
      hears = true;
      want.x += (3 * felt * dx) / far;
      want.y += (3 * felt * dy) / far;
      want.soon = Math.max(want.soon, FLOCK.part.soon);
    }
    return hears;
  }

  /** Has as many of them come up or go down as it takes, one after the other. */
  private change(flock: Flock, wanted: number, time: number) {
    const { is, since, from, push } = flock;
    const { land, one } = FLOCK;
    for (let i = 0; i < SHAPE.birds; i++) {
      const what = is[i]!,
        age = time - since[i]!;
      const waits = one * ownsOf()[OWN * i + 4]!;
      const k = 4 * i;
      if (what === Is.down) {
        if (i >= wanted) continue;
        is[i] = Is.rising;
        since[i] = time + waits;
        // It joins the others where its place is by then.
        const then = since[i]! + land;
        shapeAt(flock.home.seed, then, this.shape);
        this.place(flock, i, then, alongAt(then));
        const { at, spot } = this;
        from.set([at.x, at.y, spot.east * FLOCK.speed, spot.north * FLOCK.speed], k);
        push.fill(0, k, k + 4);
      } else if (what === Is.flying) {
        if (i < wanted) continue;
        is[i] = Is.landing;
        since[i] = time + waits;
        from[k + 2] = NaN;
      } else if (what === Is.landing) {
        if (age < 0) {
          if (i < wanted) is[i] = Is.flying;
        } else if (Number.isNaN(from[k + 2])) {
          // From where it is, and on the way it goes.
          shapeAt(flock.home.seed, time, this.shape);
          this.place(flock, i, time, alongAt(time));
          const { at, spot } = this;
          const { speed } = FLOCK;
          from.set([at.x + push[k]!, at.y + push[k + 1]!], k);
          from.set([spot.east * speed + push[k + 2]!, spot.north * speed + push[k + 3]!], k + 2);
        } else if (age > (flock.bed ? FLOCK.town.lasts : land)) is[i] = Is.down;
      } else if (age > land) is[i] = Is.flying;
      else if (age < 0 && i >= wanted) is[i] = Is.down;
    }
  }

  /** The cursor is among them, or was a moment ago: they part, and the alarm runs through them from there. */
  private scare(flock: Flock, sweep: Sweep, time: number, along: number) {
    const { alarms, push, side, delay } = flock;
    const { again, speed } = FLOCK.alarm;
    if (time - (alarms.at(-1)?.at ?? -Infinity) > again) alarms.push({ ...sweep, at: time });
    const [dx, dy] = [sweep.to[0] - sweep.from[0], sweep.to[1] - sweep.from[1]];
    const long = Math.hypot(dx, dy);
    const cuts = long > FLOCK.cuts * this.shared.dt;
    const until = time + FLOCK.apart;
    const { spot, at } = this;
    spotOn(flock.home.way, along, spot);
    const [lng, lat] = flock.flat.from(nearestOn(sweep, [spot.x, spot.y]));
    const split = this.wave.shoos ? { lng, lat, at: time } : undefined;
    if (flock.parting && !(cuts && time > flock.parting.whole)) {
      flock.parting.until = until;
      flock.parting.split ??= split;
      return;
    }
    const [east, north] = cuts ? [-dy / long, dx / long] : [-spot.north, spot.east];
    let left = 0;
    for (let i = 0; i < SHAPE.birds; i++) {
      this.place(flock, i, time, along);
      const place = [at.x + push[4 * i]!, at.y + push[4 * i + 1]!] as const;
      const [x, y] = [place[0] - sweep.to[0], place[1] - sweep.to[1]];
      side[i] = x * east + y * north < 0 ? -1 : 1;
      if (side[i]! > 0) left++;
      const [nx, ny] = nearestOn(sweep, place);
      delay[i] = Math.hypot(place[0] - nx, place[1] - ny) / speed;
    }
    // The fewer there are on one side, the further those go.
    const share = left / SHAPE.birds;
    const far = [2 * share, 2 * (1 - share)].map((by) => FLOCK.part.far * Math.min(1.5, by));
    const whole = cuts ? time + again : time;
    flock.parting = { east, north, at: time, until, whole, far: far as [number, number], split };
  }

  /**
   * Brings a bird nearer to where it wants to be off its way: it starts and stops gently, and never
   * turns harder or goes faster than a bird can.
   */
  private shove(push: Float32Array, k: number) {
    const { dt } = this.shared;
    const { x, y, soon } = this.want;
    const fade = Math.exp(-soon * dt);
    const vx = push[k + 2]!,
      vy = push[k + 3]!;
    // How fast a spring that never swings would have it by now.
    const ax = (vx - soon * dt * (vx + soon * (push[k]! - x))) * fade - vx,
      ay = (vy - soon * dt * (vy + soon * (push[k + 1]! - y))) * fade - vy;
    const less = Math.min(1, (FLOCK.hard * dt) / (Math.sqrt(ax * ax + ay * ay) || 1));
    const nx = vx + ax * less,
      ny = vy + ay * less;
    const slower = Math.min(1, FLOCK.fast / (Math.sqrt(nx * nx + ny * ny) || 1));
    push[k + 2] = nx * slower;
    push[k + 3] = ny * slower;
    push[k] = push[k]! + ((vx + push[k + 2]!) / 2) * dt;
    push[k + 1] = push[k + 1]! + ((vy + push[k + 3]!) / 2) * dt;
  }

  poke(at: LngLat) {
    this.wave.poke(at);
  }
  clear() {
    this.wave.clear();
    this.flocks.clear();
    this.swarms = [];
    this.homes = [];
    this.arrived = -Infinity;
  }
}
