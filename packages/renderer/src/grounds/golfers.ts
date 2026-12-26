/**
 * Who is out on a golf course (SPEC.md §4 "Golf"): carts that go round it, two players and their caddie
 * at each of their stops, the balls they hit, the flags on the greens, and whoever practices on the
 * driving range. When it rains they stay in their carts, and by night nobody is there. Nobody vanishes
 * before the visitor's eyes: they finish what they are at, and go home once they are out of view.
 */
import type { Ground, Spot } from '../fields/land';
import { hailReach } from '../fields/scene';
import type { Seen } from '../in-view';
import { PEOPLE } from '../life/config';
import type { EmojiCue } from '../life/emoji';
import { SHIRT_PAINTS, walkFlap, type PersonLook } from '../life/people';
import { drawSeedOf, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { Paint, VEHICLES } from '../life/vehicles';
import type { LiveTouch, Pen } from '../touch/touches';
import { hourTurned, type LngLat, type Troop, type Wild, type WildCue, type WildScene } from '../wildlife/scene'; // prettier-ignore
import { inside } from '../wildlife/plane';
import type { Course } from './course';
import { club, flag, flownBall, FLAG } from './golf-marks';
import { RANGE, rangeOf, strokeAt, type Bay } from './golf-range';
import { cartAt, flying, hitsAt, playerAt, ROUND, roundOf, type CartNow, type Hit, type PlayerNow, type Round } from './golf-round'; // prettier-ignore
import { off, unit } from './ways';

export const GOLFERS = {
  /** They play between these minutes past midnight, each cart from a little later on, and not in the dark. */
  hours: [6 * 60, 17 * 60 + 30],
  later: 7,
  light: 2,
  dark: -4,
  /** From how hard a rain on they stay in the cart, and from which they go home. */
  rain: 0.2,
  pours: 0.6,
  /** Up to how much ground a character covers, m, one sees a cart, people, and a ball. */
  carts: 3.2,
  people: 1.3,
  balls: 1.1,
  /** Who has practiced goes back so far from the mat, m, in so long, s. */
  back: 6,
  leaves: 5,
  /** A cart so far out of the view may still have a ball in it, m. */
  beyond: 170,
  /** From how high a sun on a caddie holds an umbrella over the player, degrees. */
  shade: 25,
  /** How long somebody shows how it went, s, and how often they do; and that they were clicked. */
  tells: 3.2,
  often: 0.4,
  minds: 2.8,
} as const;
const Dice = { shirt: 721, paint: 722, tells: 723, caddie: 724 } as const;
const PAINTS = [Paint.white, Paint.white, Paint.cream, Paint.green] as const;
const NOTHING: Wild = {};

type Links = { round: Round; seed: number; bays: readonly Bay[] };
/** A cart that is out on the course or not, since which time round, and whether its players get off. */
type Out = { out: boolean; lap: number; dry: boolean };

export class Golfers implements Troop {
  readonly today = true;
  private links: readonly Links[] | undefined;
  private time = -Infinity;
  private minutes: number | undefined;
  private poked: LngLat | undefined;
  /** Every cart as it was in the last frame, by its `drawSeed`; and how far home whoever practices is, 0-1. */
  private readonly carts = new Map<number, Out>();
  private readonly homes = new Map<number, number>();
  /** Whom the visitor clicked, by their `drawSeed`, and when. */
  private readonly clicked = new Map<number, number>();
  /** What each cart's players hit at the stop it is at: the same until it is at another. */
  private readonly hits = new Map<string, { key: string; hits: readonly Hit[] }>();

  constructor(
    private readonly courses: readonly Course[],
    private readonly ground: Ground,
  ) {}

  update(scene: WildScene): Wild {
    const { wide, time, minutes, sunAltitude, rain, clock } = scene;
    const click = this.poked && this.ground.meters(this.poked);
    this.poked = undefined;
    // What was hit since the last frame is heard, but not all that was hit while nobody watched. Who
    // comes back after a while, or to another hour, finds everyone where they are by then.
    const gone = time - this.time;
    const since = gone >= 0 && gone < 2 && !hourTurned(this.minutes, minutes) ? gone : undefined;
    this.time = wide > GOLFERS.carts ? -Infinity : time;
    this.minutes = minutes;
    if (wide > GOLFERS.carts) return NOTHING;
    for (const [id, at] of this.clicked) if (clock < at || clock > at + GOLFERS.minds) this.clicked.delete(id); // prettier-ignore
    this.links ??= this.courses.map((course, i) => ({ round: roundOf(course), seed: 5381 * (i + 1), bays: rangeOf(course) })); // prettier-ignore
    const shown: Shown = { added: [], touches: [], cues: [], seen: new Set(), fastest: 0 };
    const told: Told = { click, since };
    const [from, to] = GOLFERS.hours;
    const day = sunAltitude >= GOLFERS.light && rain <= GOLFERS.pours;
    for (const [nth, links] of this.links.entries()) {
      this.flags(scene, links.round.course, nth, shown);
      const { round } = links;
      const carts = Math.max(1, Math.round(round.carts * Math.min(1, scene.crowd)));
      for (let i = 0; i < round.carts; i++) {
        const late = i * GOLFERS.later;
        const plays = day && i < carts && minutes >= from + late && minutes < to - late;
        this.cart(scene, links, i, plays, told, shown);
      }
      this.practice(scene, links, day && minutes >= from && minutes < to, told, shown);
    }
    if (told.nearest) this.clicked.set(told.nearest.id, clock);
    return { ...shown, seen: [...shown.seen] };
  }

  /** Where a cart is, if it is out and near the view, and whether its players get off. */
  private outNow(scene: WildScene, { round, seed }: Links, i: number, plays: boolean, id: number, since: number | undefined) {
    const known = this.carts.get(id);
    if (!known?.out && !plays) return undefined;
    const now = cartAt(round, seed, i, scene.time);
    const near = inside(scene.bounds, this.ground.lngLat(now.at), GOLFERS.beyond);
    const dry = scene.rain <= GOLFERS.rain;
    const all = known ?? { out: plays, lap: now.lap, dry };
    if (!known) this.carts.set(id, all);
    const anew = since === undefined || !near;
    // It comes and goes where nobody sees it, or after the last hole.
    if (anew || now.lap !== all.lap) all.out = plays;
    all.lap = now.lap;
    // Whoever is out for a ball hits it first.
    if (anew || !now.stands) all.dry = dry;
    return all.out && near ? { now, dry: all.dry } : undefined;
  } // prettier-ignore

  private cart(scene: WildScene, links: Links, i: number, plays: boolean, told: Told, out: Shown) {
    const { round, seed } = links;
    const { since } = told;
    const id = drawSeedOf(seed, i);
    const found = this.outNow(scene, links, i, plays, id, since);
    if (!found) return;
    const { now, dry } = found;
    const { bounds, wide } = scene;
    const { ground } = this;
    const place = ground.lngLat(now.at);
    const [lng, lat] = place;
    clickedOn(told, id, now.at, Math.max(VEHICLES.golfcart.length / 2, hailReach(wide)));
    if (inside(bounds, place, 4)) {
      if (!now.stands) out.fastest = Math.max(out.fastest, ROUND.goes);
      out.seen.add('golfcart');
      out.added.push({
        kind: 'vehicle',
        vehicle: 'golfcart',
        paint: PAINTS[Math.floor(sample(seed, i, Dice.paint) * PAINTS.length)]!,
        ...{ lng, lat, flap: 0, drawSeed: id, stays: true },
        ahead: ground.lngLat(off(now.at, now.way, 1)),
        side: ground.lngLat(off(now.at, now.way, 0, 1)),
        speed: now.stands ? 0 : ROUND.goes,
        ...this.said(id, 'driver', dry ? 'golf' : 'rained'),
      });
    }
    if (!dry || wide > GOLFERS.people) return;
    const hits = this.hitsOf(round, i, now);
    // Its balls: on their way, or where they lie until they are hit again.
    for (const player of [0, 1] as const) {
      const own = hits.filter((hit) => hit.player === player);
      const last = own.filter(({ at }) => at <= now.since).at(-1);
      if (wide <= GOLFERS.balls) {
        if (last && !(last.holed && now.since > last.at + last.flies)) this.ball(id * 4 - player, flying(last, now.since - last.at), last, now.since - last.at, out); // prettier-ignore
        else if (!last && now.stands) this.ball(id * 4 - player, { at: own[0]!.from, up: 0 }, undefined, 0, out); // prettier-ignore
      }
      if (since && last && now.since - last.at < since) this.hear('golfhit', last.from, id, last.high ? undefined : true, out); // prettier-ignore
      if (since && last?.holed && now.since - last.at >= last.flies && now.since - last.at - last.flies < since) this.hear('golfcup', last.to, id, undefined, out); // prettier-ignore
      const person = playerAt(player, now, hits);
      if (person) this.player(scene, person, player, now, last, id, told, out); // prettier-ignore
    }
  } // prettier-ignore

  private player(scene: WildScene, person: PlayerNow, player: 0 | 1, now: CartNow, last: Hit | undefined, cart: number, told: Told, out: Shown) {
    const { wide, bounds, sunAltitude } = scene;
    const id = cart * 8 - 1 - player;
    const place = this.ground.lngLat(person.at);
    if (!inside(bounds, place, 3)) return;
    clickedOn(told, id, person.at, hailReach(wide));
    const { walked, hit } = person;
    const flap = walked === undefined ? 0 : walkFlap(walked, PEOPLE.stride);
    if (walked !== undefined) out.fastest = Math.max(out.fastest, ROUND.walks);
    const people: PersonLook[] = [{ figure: 'adult', paint: shirtOf(cart, player), lateral: 0, back: 0, flap }]; // prettier-ignore
    // One caddie to a cart, who goes with the first of them.
    if (!player && sunAltitude > GOLFERS.shade) people.push({ figure: 'umbrella', paint: shirtOf(cart, 5), lateral: 1.1, back: 1.9, flap }); // prettier-ignore
    const tells = last && this.tells(last, now, id);
    out.seen.add('golf');
    out.added.push({
      kind: 'person',
      ...{ lng: place[0], lat: place[1], flap, drawSeed: id, stays: true, people },
      ahead: this.ground.lngLat(off(person.at, person.way, 1)),
      side: this.ground.lngLat(off(person.at, person.way, 0, 1)),
      fieldLabel: 'Golfer (simulated)',
      ...(this.said(id, 'person', 'golf') ?? tells),
    });
    if (hit && walked === undefined) {
      const swings = now.since - hit.at;
      out.touches.push(this.touch(id, person.at, club(person.way, swings, !hit.high)));
    }
  } // prettier-ignore

  /** How it went, once the ball has come down. */
  private tells(hit: Hit, { since, seed, stop }: CartNow, id: number): { emoji: EmojiCue } | undefined {
    const ago = since - hit.at - hit.flies;
    if (ago < 0 || ago > GOLFERS.tells) return undefined;
    const nth = stop.hole * 16 + stop.shot * 4 + (hit.holed ? 2 : 0) + hit.player;
    if (sample(seed, nth, Dice.tells) > (hit.holed ? 2 : 1) * GOLFERS.often) return undefined;
    if (!hit.high && !hit.holed) return undefined;
    const mood = hit.holed ? 'holed' : hit.wild > 0.6 ? 'sliced' : 'golf';
    return { emoji: { id: `golfer/${id}/${seed}/${nth}`, subject: 'person', mood } };
  } // prettier-ignore

  /** What they answer who was clicked. */
  private said(id: number, subject: 'person' | 'driver', mood: 'golf' | 'rained'): { emoji: EmojiCue } | undefined {
    const at = this.clicked.get(id);
    return at === undefined ? undefined : { emoji: { id: `golf/${id}/${at}`, subject, mood, poke: true } }; // prettier-ignore
  } // prettier-ignore

  private hitsOf(round: Round, cart: number, { seed, stop }: CartNow): readonly Hit[] {
    const name = `${round.course.id}/${cart}`;
    const key = `${seed}/${stop.hole}/${stop.shot}`;
    let known = this.hits.get(name);
    if (known?.key !== key) this.hits.set(name, (known = { key, hits: hitsAt(round, seed, stop) }));
    return known.hits;
  }

  private practice(scene: WildScene, { seed, bays }: Links, plays: boolean, told: Told, out: Shown) {
    const { wide, bounds, time } = scene;
    if (wide > GOLFERS.people || !bays.length) return;
    const { ground } = this;
    const near = inside(bounds, ground.lngLat(bays[0]!.at), GOLFERS.beyond);
    const since = near ? told.since : undefined;
    for (const [i, bay] of bays.entries()) {
      const id = drawSeedOf(seed + 7, i);
      const { hit, age } = strokeAt(bay, seed, i, time);
      const flies = age < hit.flies;
      // They look after their last ball, and then they go.
      let home = since === undefined ? (plays ? 0 : 1) : (this.homes.get(id) ?? (plays ? 0 : 1));
      const goes = plays ? home > 0 : home < 1 && (home > 0 || !flies);
      if (since && goes) home = Math.max(0, Math.min(1, home + ((plays ? -1 : 1) * since) / GOLFERS.leaves)); // prettier-ignore
      this.homes.set(id, home);
      if (!near || home >= 1) continue;
      if (!home && flies && wide <= GOLFERS.balls) this.ball(id * 4, flying(hit, age), hit, age, out); // prettier-ignore
      const at = home ? off(bay.at, bay.out, -home * GOLFERS.back) : bay.at;
      const place = ground.lngLat(at);
      if (!inside(bounds, place, 3)) continue;
      clickedOn(told, id, at, hailReach(wide));
      if (!home && since && age < since) this.hear('golfhit', at, id, undefined, out);
      const way: Spot = home ? off([0, 0], bay.out, plays ? 1 : -1) : bay.way;
      const flap = home ? walkFlap(home * GOLFERS.back, PEOPLE.stride) : 0;
      if (home) out.fastest = Math.max(out.fastest, ROUND.walks);
      out.seen.add('golf');
      out.added.push({
        kind: 'person',
        ...{ lng: place[0], lat: place[1], flap, drawSeed: id, stays: true },
        people: [{ figure: 'adult', paint: shirtOf(id, 0), lateral: 0, back: 0, flap }],
        ahead: ground.lngLat(off(at, way, 1)),
        side: ground.lngLat(off(at, way, 0, 1)),
        fieldLabel: 'Golfer at the driving range (simulated)',
        ...this.said(id, 'person', 'golf'),
      });
      if (!home) out.touches.push(this.touch(id, at, club(way, age < RANGE.every / 2 ? age : age - RANGE.every, false))); // prettier-ignore
    }
  } // prettier-ignore

  private flags(
    { bounds, wide, wind, time, sunAltitude }: WildScene,
    { holes }: Course,
    course: number,
    out: Shown,
  ) {
    // In the dark nobody sees one from farther off than from beside it.
    if (wide > (sunAltitude < GOLFERS.dark ? FLAG.near : FLAG.far)) return;
    const [u, v] = wind?.dir ?? [1, 0];
    const blows = wind?.strength ?? 0;
    for (const [i, { green }] of holes.entries()) {
      const at: Spot = [green[0], green[1]];
      const place = this.ground.lngLat(at);
      if (!inside(bounds, place, 6)) continue;
      out.seen.add('golf');
      out.touches.push(
        this.touch(-0x5f000 - 32 * course - i, at, flag(unit([u, v]), blows, time + i * 1.7)),
      );
    }
  }

  private ball(id: number, now: { at: Spot; up: number }, hit: Hit | undefined, age: number, out: Shown) {
    const { at, up } = now;
    if (hit && age < hit.flies) out.fastest = Math.max(out.fastest, Math.hypot(hit.to[0] - hit.from[0], hit.to[1] - hit.from[1]) / hit.flies); // prettier-ignore
    out.touches.push({ ...this.touch(id, at, flownBall(now, hit, age)), layer: up > 2 ? 'over' : 'flood', glides: true }); // prettier-ignore
  } // prettier-ignore
  private touch(id: number, at: Spot, draw: (pen: Pen) => void): LiveTouch {
    return { id, at: this.ground.lngLat(at), age: 0, seconds: Infinity, layer: 'flood', draw };
  }
  private hear(kind: WildCue['kind'], at: Spot, id: number, calm: true | undefined, out: Shown) {
    const [lng, lat] = this.ground.lngLat(at);
    out.cues.push({ kind, id, lng, lat, ...(calm && { calm }) });
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.time = -Infinity;
    this.carts.clear();
    this.homes.clear();
    this.clicked.clear();
    this.hits.clear();
  }
}
/** Where the visitor clicked, and who is nearest to it so far: one answers it. And how long the last frame is ago, s. */
type Told = { click: Spot | undefined; since: number | undefined; nearest?: { id: number; far: number } }; // prettier-ignore
/** What a frame shows of them, and how fast the fastest of it goes, m/s. */
type Shown = { added: VisibleAgent[]; touches: LiveTouch[]; cues: WildCue[]; seen: Set<Seen>; fastest: number }; // prettier-ignore

function clickedOn(told: Told, id: number, at: Spot, reach: number) {
  if (!told.click) return;
  const far = Math.hypot(told.click[0] - at[0], told.click[1] - at[1]);
  if (far < Math.min(reach, told.nearest?.far ?? Infinity)) told.nearest = { id, far };
}
const shirtOf = (seed: number, nth: number) =>
  SHIRT_PAINTS[Math.floor(sample(seed, nth, Dice.shirt) * SHIRT_PAINTS.length)]!;
