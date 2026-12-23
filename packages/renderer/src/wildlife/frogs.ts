/**
 * Frogs that call after rain, and hush where the cursor comes close (SPEC.md §4 "Wildlife"). They
 * come out one by one as the rain eases, call in bouts that answer one another, and go back under
 * cover as the ground dries. Whoever comes too close makes them leap for the water or the grass.
 */
import { METERS_PER_DEGREE, localMetricProjection } from '@atlas/shared';
import type { ClassRead } from '../in-view';
import { sample } from '../life/exhaust';
import { ramp } from '../life/sky';
import { VEHICLES } from '../life/vehicles';
import type { VisibleAgent } from '../life/simulate';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import {
  drawLeaping,
  drawRing,
  drawSitting,
  GREENS,
  RING,
  type Facing,
  type FrogLook,
} from './frog-look';
import { sitesIn, suits, Underfoot, type Site } from './frog-sites';
import {
  QUIET,
  type Chorus,
  type FrogCue,
  type LngLat,
  type Troop,
  type Wild,
  type WildScene,
} from './scene';

export const FROGS = {
  /** They show while a character covers no more ground than this, m: from about zoom 18.7. */
  wide: 1.25,
  /** It rains too hard to call from here on, 0-1; only this share of them sits out in it. */
  pours: 0.35,
  bold: 0.3,
  /** Up to how long after the rain eases, or starts to pour, one of them minds, s. */
  minds: 12,
  /** How long the ground stays damp enough for them after the rain, s, by day and in the dark. */
  damp: [240, 360],
  /** How damp it has to be for the first of them to stay, and for the last, 0-1. */
  leaves: [0.05, 0.55],
  /**
   * The share that is out by day, of all but the few in the puddles, which dry soon enough; and of
   * those in the fields and by the water that call on any night, rain or not.
   */
  byDay: 0.75,
  regulars: 0.13,
  /** Degrees of the sun: from where it gets dark for them, to where it is. */
  dusk: [2, -6],
  /** How long one takes to come out from under cover, or to go back there, s. */
  rises: 0.9,
  /** How long until one leaps back out, s. */
  away: [15, 30],
} as const;
export const CALLS = {
  /** How many croaks are in a bout, and how far apart they are for each frog, s. */
  bout: [3, 6],
  pace: [0.35, 0.8],
  /** How long until one that has just come out begins, s. */
  first: [1, 8],
  /** How long it rests after a bout, s; how much longer while it pours, and how much less at night. */
  rest: [6, 14],
  pouring: 6,
  dark: 0.7,
  /** The share of those within so many m that answer one who begins to call, and how soon, s. */
  answers: 0.5,
  within: 70,
  soon: [0.4, 2.4],
  /** How long it is quiet at least before it answers, s. */
  breath: 4.5,
  /** A croak later than this is not made up for, s: nobody was watching. */
  late: 0.3,
  /** For how long `Chorus` tells of what one did, s. */
  told: 1,
} as const;
export const SHY = {
  /** How close the cursor hushes them and makes them leap, m, but at least so many characters. */
  hush: [9, 6],
  leap: [1.5, 2],
  /** How close a click makes them leap, and how close whoever walks or drives by, which adds up. */
  poke: [3, 3],
  step: [0.9, 0.5],
  /** How long after the cursor has left one calls again, s; and until it no longer minds one that lies still. */
  hushed: [3, 8],
  still: 12,
  /** How far the cursor moves at least to have moved, characters. */
  moved: 0.5,
  /** How often they look out for feet and wheels, s. */
  looks: 0.25,
} as const;
const LEAP = {
  /** How far one goes, m, but at least so many characters; for how long, and the rest before the next, s. */
  far: [1, 2.2],
  seconds: [0.26, 0.34],
  rest: [0.1, 0.28],
  /** How long after a scare the first one starts, s. */
  start: [0.02, 0.14],
  most: 3,
  ways: 12,
  /** How long it is still seen after the last one, s: in the water, and in the grass. */
  sinks: 0.08,
  hides: 0.5,
} as const;

type Offset = readonly [east: number, south: number];
type Leap = {
  from: Offset;
  to: Offset;
  /** When it starts, by Life's clock, and for how long it is in the air, s. */
  at: number;
  seconds: number;
  /** What it lands in with a splash, and whether `Chorus` has it. */
  into?: 'water' | 'puddle';
  told?: boolean;
};
/** Where a way out of here leads. */
type End = 'water' | 'puddle' | 'cover' | 'open';
/** Its way to cover, and when it is there and out of sight. */
type Flight = { leaps: Leap[]; gone: number };
type Frog = {
  site: Site;
  face: Facing;
  /** Its place is still one of those the view shows (frog-sites.ts). */
  settled: boolean;
  /** How far it has come out, 0-1. */
  out: number;
  /** Not before then does it come out, and not before then does it call: `Frogs.clock`. */
  back: number;
  hushed: number;
  /** Croaks left in this bout, how many bouts it has begun, and when it began the last croak. */
  left: number;
  bouts: number;
  croaked: number;
  /** When the next croak is due, and from when on it may answer another. */
  next: number;
  free: number;
  flight?: Flight | undefined;
  /** Someone's feet or wheels are where it sits. */
  trodden: boolean;
};

/** Something of a frog's own, 0-1, that is another for each `turn` and `tag`. */
const own = ({ seed }: Site, tag: number, turn = 0) => sample(seed, turn, 20 + tag);
const someWay = (site: Site, tag: number, turn = 0) =>
  Math.floor(4 * own(site, tag, turn)) as Facing;
/** Meters east and south from a site to a place near it. */
const from = ({ lng, lat }: Site, at: LngLat): Offset => [
  (at[0] - lng) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
  (lat - at[1]) * METERS_PER_DEGREE,
];
const reach = ([meters, characters]: readonly [number, number], wide: number) =>
  Math.max(meters, characters * wide);
const facing = ([east, south]: Offset): Facing =>
  Math.abs(south) > 1.2 * Math.abs(east) ? (south > 0 ? 3 : 2) : east < 0 ? 1 : 0;
/** Whether it is on screen, or no more than so many degrees off it. */
const inside = ([west, south, east, north]: WildScene['bounds'], { lng, lat }: Site, off: number) =>
  lng >= west - off && lng <= east + off && lat >= south - off && lat <= north + off;
/** Who can step on a frog: not birds or boats, nor what stands for something else. */
const treads = ({ kind, aboard, line, prop }: VisibleAgent) =>
  kind !== 'bird' && kind !== 'boat' && !aboard && !line && !prop;

export class Frogs implements Troop {
  chorus: Chorus = QUIET;
  private frogs = new Map<number, Frog>();
  /** Life's clock as it last was, and what the ground keeps of the rain, 0-1. */
  private clock: number | undefined;
  private damp = 0;
  /** Whether it pours, and since when it does or doesn't. */
  private pours = false;
  private turned = -Infinity;
  /** What the sites were last looked up in. */
  private read: ClassRead | undefined;
  private wet = 0;
  /** Where the cursor last moved to, and when. */
  private cursor: { at: LngLat; since: number } | undefined;
  private poked: LngLat | undefined;
  private looked = -Infinity;
  private calls: FrogCue[] = [];
  private hops: (FrogCue & { wet: boolean })[] = [];
  private hush = 0;

  update(scene: WildScene): Wild {
    const { clock, rain, wet, wide } = scene;
    const dt = Math.max(0, clock - (this.clock ?? clock));
    this.clock = clock;
    const night = ramp(scene.sunAltitude, ...FROGS.dusk);
    this.damp = Math.max(wet, this.damp - (rain > 0.1 ? 0 : dt / between(FROGS.damp, night)));
    const pours = rain > FROGS.pours;
    if (pours !== this.pours) {
      [this.pours, this.turned] = [pours, clock];
      // Those who sat out in it have waited for this.
      if (!pours)
        for (const frog of this.frogs.values())
          if (!frog.left) {
            frog.free = 0;
            const soon = clock + between(CALLS.first, own(frog.site, 8, frog.bouts));
            frog.next = Math.min(frog.next, soon);
          }
    }
    const poked = this.poked;
    this.poked = undefined;
    const shows = wide <= FROGS.wide && (this.damp > 0 || night > 0.5);
    if (!shows && (!this.frogs.size || wide > 2 * FROGS.wide)) {
      if (this.frogs.size || this.chorus !== QUIET) this.leave();
      return {};
    }
    if (shows) this.settle(scene);
    this.lookOut(scene);
    const minded = this.mind(scene);
    let [would, silent, count] = [0, 0, 0];
    // Some of it may still show, and a leap take it there.
    const off = (4 * wide) / METERS_PER_DEGREE;
    const touches: LiveTouch[] = [];
    for (const [key, frog] of this.frogs) {
      const { site } = frog;
      const stays = shows && frog.settled && this.isOut(frog, night);
      const near = minded ? Math.hypot(...from(site, minded)) : Infinity;
      const hushes = near < reach(SHY.hush, wide);
      // Whoever was hushed or chased off by the cursor would call.
      if (hushes || (poked && Math.hypot(...from(site, poked)) < reach(SHY.hush, wide)))
        frog.hushed = clock + between(SHY.hushed, own(site, 1, frog.bouts));
      const scare =
        near < reach(SHY.leap, wide)
          ? minded
          : poked && Math.hypot(...from(site, poked)) < reach(SHY.poke, wide)
            ? poked
            : undefined;
      if (frog.out > 0.5 && !frog.flight && (scare || frog.trodden)) this.flee(frog, scene, scare);
      if (frog.flight) this.fly(frog, frog.flight, clock);
      else if (!stays) frog.out = Math.max(0, frog.out - dt / FROGS.rises);
      else if (clock >= frog.back && !scare && !(frog.trodden && !frog.out))
        frog.out = Math.min(1, frog.out + dt / FROGS.rises);
      if (!(shows && frog.settled) && !frog.out && !frog.flight) {
        this.frogs.delete(key);
        continue;
      }
      this.croak(frog, stays && frog.out === 1 && !frog.flight, night);
      if (!inside(scene.bounds, site, off)) continue;
      if (stays && !this.pours && (frog.out === 1 || frog.hushed > clock)) {
        would++;
        if (frog.hushed > clock) silent++;
      }
      if (!frog.out && !frog.flight) continue;
      count++;
      this.draw(frog, clock, touches);
    }
    const target = would ? silent / would : 0;
    this.hush += (target - this.hush) * (1 - Math.exp(-dt / (target > this.hush ? 0.25 : 1.2)));
    const told = ({ at }: FrogCue) => clock - at <= CALLS.told;
    if (this.calls.length) this.calls = this.calls.filter(told);
    if (this.hops.length) this.hops = this.hops.filter(told);
    this.chorus = { calls: this.calls, hops: this.hops, hush: this.hush, count };
    return { touches };
  }

  /** Whether one is out at all: it depends on the rain, on how damp it still is, and on the dark. */
  private isOut({ site, out }: Frog, night: number): boolean {
    const shy = own(site, 2);
    const inPuddle = site.home === 'puddle';
    if (night > 0.5 && !inPuddle && shy < FROGS.regulars) return true;
    if (this.damp <= between(FROGS.leaves, shy)) return false;
    if (!inPuddle && own(site, 3) >= between([FROGS.byDay, 1], night)) return false;
    // Each minds the rain in its own time: those who are out when it pours stay for a while.
    const minds = this.clock! - this.turned > FROGS.minds * own(site, 4);
    return own(site, 5) < FROGS.bold || (this.pours ? !minds && out > 0 : minds);
  }

  /** Finds who lives on screen, whenever there is something new to tell it from. */
  private settle(scene: WildScene) {
    const { read, clock } = scene;
    // In steps, as puddles take a while to dry.
    const wet = scene.wet && Math.ceil(scene.wet * 16) / 16;
    if (!read || (read === this.read && wet === this.wet)) return;
    [this.read, this.wet] = [read, wet];
    const sites = new Map(sitesIn(scene, wet, this.frogs).map((site) => [site.key, site]));
    for (const [key, frog] of this.frogs) {
      const found = sites.delete(key);
      const suited = suits(frog.site, read, wet);
      // The read is a moment behind the view: what it leaves out stays as it is.
      frog.settled =
        suited === undefined
          ? found || (frog.settled && inside(scene.bounds, frog.site, 0))
          : found && suited;
    }
    for (const [key, site] of sites) {
      const back = clock + 1.5 * own(site, 7);
      this.frogs.set(key, {
        site,
        face: someWay(site, 6),
        settled: true,
        out: 0,
        back,
        hushed: 0,
        left: 0,
        bouts: 0,
        croaked: -Infinity,
        next: back + between(CALLS.first, own(site, 8)) * (this.pours ? CALLS.pouring : 1),
        free: 0,
        trodden: false,
      });
    }
  }

  /** Notes, now and then, who has somebody's feet or wheels coming at them. */
  private lookOut({ clock, agents, wide }: WildScene) {
    if (!this.frogs.size || clock - this.looked < SHY.looks) return;
    this.looked = clock;
    const room = SHY.step[0] + SHY.step[1] * wide;
    for (const frog of this.frogs.values()) frog.trodden = false;
    for (const agent of agents) {
      if (!treads(agent)) continue;
      const far = room + (agent.vehicle ? VEHICLES[agent.vehicle].length / 2 : 0);
      for (const frog of this.frogs.values()) {
        // One that is parked there was there before, but nobody comes out under it.
        if (frog.trodden || (agent.parked && frog.out)) continue;
        if (Math.abs(agent.lat - frog.site.lat) * METERS_PER_DEGREE > far) continue;
        frog.trodden = Math.hypot(...from(frog.site, [agent.lng, agent.lat])) < far;
      }
    }
  }

  /** The cursor, unless it has lain still for so long that nobody minds it. */
  private mind({ cursor, clock, wide }: WildScene): LngLat | undefined {
    if (!cursor) return (this.cursor = undefined);
    const last = this.cursor;
    const moved =
      !last || Math.hypot(...localMetricProjection([...last.at]).to(cursor)) > SHY.moved * wide;
    if (moved) this.cursor = { at: cursor, since: clock };
    return moved || clock - last.since < SHY.still ? cursor : undefined;
  }

  /** The next croak of its bout, or the first of a new one, when it is due. */
  private croak(frog: Frog, calls: boolean, night: number) {
    const clock = this.clock!;
    if (!calls || clock < frog.hushed) {
      frog.left = 0;
      frog.next = Math.max(frog.next, clock < frog.hushed ? frog.hushed : clock + 1);
      return;
    }
    if (clock < frog.next) return;
    if (clock - frog.next > CALLS.late) {
      frog.left = 0;
      frog.next = clock + 2 * own(frog.site, 9, frog.bouts);
      return;
    }
    if (!frog.left) {
      const [least, most] = CALLS.bout;
      frog.bouts++;
      frog.left = least + Math.floor((most - least + 1) * own(frog.site, 10, frog.bouts));
      // Some turn round first.
      if (own(frog.site, 11, frog.bouts) < 0.25) frog.face = someWay(frog.site, 12, frog.bouts);
      if (!this.pours) this.answer(frog);
    }
    const { lng, lat, key } = frog.site;
    frog.croaked = frog.next;
    this.calls.push({ id: key, lng, lat, at: frog.croaked });
    frog.left--;
    const turn = frog.bouts * 8 + frog.left;
    if (frog.left) {
      frog.next +=
        between(CALLS.pace, own(frog.site, 13)) * between([0.92, 1.08], own(frog.site, 14, turn));
      return;
    }
    const slower = (this.pours ? CALLS.pouring : 1) * between([1, CALLS.dark], night);
    frog.next += between(CALLS.rest, own(frog.site, 15, turn)) * slower;
    frog.free = clock + CALLS.breath * slower;
  }

  /** Some of those around that are at rest join in soon. */
  private answer(caller: Frog) {
    const clock = this.clock!;
    const { lng, lat } = caller.site;
    for (const frog of this.frogs.values()) {
      if (frog === caller || frog.left || clock < frog.free) continue;
      if (own(frog.site, 16, caller.bouts) >= CALLS.answers) continue;
      if (Math.hypot(...from(frog.site, [lng, lat])) > CALLS.within) continue;
      const soon = clock + between(CALLS.soon, own(frog.site, 17, caller.bouts));
      frog.next = Math.max(Math.min(frog.next, soon), frog.hushed);
    }
  }

  /** Off it leaps, away from `scare`, to where there is water or grass within three leaps. */
  private flee(frog: Frog, { clock, read, wide, wet }: WildScene, scare: LngLat | undefined) {
    const { site, bouts } = frog;
    const under = read && new Underfoot(read, [site.lng, site.lat]);
    const threat = scare ? from(site, scare) : undefined;
    const least = 1 + Math.floor(2 * own(site, 18, bouts));
    let best: { worth: number; leaps: Leap[] } | undefined;
    for (let way = 0; way < LEAP.ways; way++) {
      const turn = (2 * Math.PI * (way + own(site, 19, bouts))) / LEAP.ways;
      const [x, y] = [Math.cos(turn), Math.sin(turn)];
      const leaps: Leap[] = [];
      let ends: End = 'open';
      let at: Offset = [0, 0];
      let start = clock + between(LEAP.start, own(site, 20, bouts));
      for (let i = 1; i <= LEAP.most && ends === 'open'; i++) {
        const far = reach(LEAP.far, wide) * between([0.85, 1.15], own(site, 20 + i, bouts));
        const to: Offset = [at[0] + x * far, at[1] + y * far];
        const ground = under?.at(...to) ?? 'none';
        if (ground === 'none') break;
        const seconds = between(LEAP.seconds, own(site, 24 + i, bouts));
        const leap: Leap = { from: at, to, at: start, seconds };
        leaps.push(leap);
        if (ground === 'water') ends = leap.into = 'water';
        else if ((ground === 'field' || ground === 'soft') && i >= least) ends = 'cover';
        else if (under!.puddle(...to, wet) > 0) {
          leap.into = 'puddle';
          // It is out of sight there only if it has nowhere better to go.
          if (i === LEAP.most) ends = 'puddle';
        }
        at = to;
        start += seconds + between(LEAP.rest, own(site, 28 + i, bouts));
      }
      if (!leaps.length) continue;
      const near = threat ? Math.hypot(...threat) || 1 : 1;
      const away = threat ? -(x * threat[0] + y * threat[1]) / near : 0;
      const worth =
        { water: 2.2, cover: 1, puddle: 0.5, open: 0 }[ends] + away - 0.1 * leaps.length;
      if (!best || worth > best.worth) best = { worth, leaps };
    }
    // With nowhere to go it ducks where it is.
    const last = best?.leaps.at(-1);
    const lands = last ? last.at + last.seconds : clock;
    const gone = lands + (last?.into ? LEAP.sinks : LEAP.hides);
    frog.flight = { leaps: best?.leaps ?? [], gone };
    frog.left = 0;
    frog.bouts++;
    frog.out = 1;
    frog.back = gone + between(FROGS.away, own(site, 32, bouts));
  }

  /** Tells of each leap as it lands, and ends the flight once the last ring has closed. */
  private fly(frog: Frog, { leaps, gone }: Flight, clock: number) {
    const { site } = frog;
    for (const leap of leaps) {
      const lands = leap.at + leap.seconds;
      if (clock >= leap.at)
        frog.face = facing([leap.to[0] - leap.from[0], leap.to[1] - leap.from[1]]);
      if (leap.told || clock < lands) continue;
      leap.told = true;
      const [lng, lat] = localMetricProjection([site.lng, site.lat]).from([
        leap.to[0],
        -leap.to[1],
      ]);
      if (clock - lands <= CALLS.told)
        this.hops.push({ id: site.key, lng, lat, at: lands, wet: !!leap.into });
    }
    if (clock < gone + RING.seconds) return;
    frog.flight = undefined;
    frog.out = 0;
    frog.face = someWay(site, 33, frog.bouts);
  }

  private draw(frog: Frog, clock: number, touches: LiveTouch[]) {
    const { site, flight, face } = frog;
    // A blink every few seconds, but none while it holds its breath.
    const beat = clock / between([3, 6], own(site, 34)) + own(site, 35);
    const blinks = clock >= frog.hushed && beat % 1 < 0.03;
    const look: FrogLook = {
      face,
      green: site.seed % GREENS.length,
      out: frog.out,
      blinks,
      // Hushed in the middle of a croak, it holds it in.
      croaked: flight || clock < frog.hushed ? Infinity : clock - frog.croaked,
    };
    const at: LngLat = [site.lng, site.lat];
    const touch = (layer: 'ground' | 'water', draw: (pen: Pen) => void) =>
      touches.push({ id: site.key, at, seconds: Infinity, age: 0, layer, draw });
    // At the water's edge half of it may be over the water, where only what is drawn for it shows.
    const wades = site.home === 'bank' || !!flight?.leaps.some(({ into }) => into === 'water');
    if (!flight) {
      const sits = (pen: Pen) => drawSitting(pen, [0, 0], look);
      touch('ground', sits);
      if (wades) touch('water', sits);
      return;
    }
    const { leaps, gone } = flight;
    const now = leaps.filter((leap) => clock >= leap.at).at(-1);
    const t = now ? (clock - now.at) / now.seconds : 1;
    // In the grass it sinks out of sight at the end.
    if (!leaps.at(-1)?.into) look.out = Math.min(1, (gone - clock) / (0.8 * LEAP.hides));
    const body = (pen: Pen) => {
      if (clock >= gone) return;
      if (now && t < 1) {
        const [x, y] = [now.to[0] - now.from[0], now.to[1] - now.from[1]];
        drawLeaping(pen, [now.from[0] + x * t, now.from[1] + y * t], t, look);
      } else drawSitting(pen, now?.to ?? [0, 0], look);
    };
    const rings = (pen: Pen, into: 'water' | 'puddle') => {
      for (const leap of leaps)
        if (leap.into === into) drawRing(pen, leap.to, clock - leap.at - leap.seconds, RING[into]);
    };
    touch('ground', (pen) => {
      rings(pen, 'puddle');
      body(pen);
    });
    if (wades)
      touch('water', (pen) => {
        rings(pen, 'water');
        body(pen);
      });
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  /** Nobody is there any more. */
  private leave() {
    this.frogs.clear();
    this.calls = [];
    this.hops = [];
    this.hush = 0;
    this.read = undefined;
    this.chorus = QUIET;
  }
  /** The ground stays as damp as it is: they are back once the map is. */
  clear() {
    this.leave();
    this.cursor = this.poked = undefined;
  }
}
