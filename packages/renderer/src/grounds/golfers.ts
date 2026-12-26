/**
 * Who is out on a golf course (SPEC.md §4 "Golf"): carts that go round it, two players and their caddie
 * at each of their stops, the balls they hit, the flags on the greens, and whoever practices on the
 * driving range. When it rains they stay in their carts, and by night nobody is there.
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
import type { LngLat, Troop, Wild, WildCue, WildScene } from '../wildlife/scene';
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
  /** From how hard a rain on they stay in the cart, and from which they have gone home. */
  rain: 0.2,
  pours: 0.6,
  /** Up to how much ground a character covers, m, one sees a cart, people, and a ball. */
  carts: 3.2,
  people: 1.3,
  balls: 1.1,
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

export class Golfers implements Troop {
  readonly today = true;
  private links: readonly Links[] | undefined;
  private time = -Infinity;
  private poked: LngLat | undefined;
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
    const before = this.time;
    this.time = time;
    if (wide > GOLFERS.carts) return NOTHING;
    for (const [id, at] of this.clicked) if (clock < at || clock > at + GOLFERS.minds) this.clicked.delete(id); // prettier-ignore
    this.links ??= this.courses.map((course, i) => ({ round: roundOf(course), seed: 5381 * (i + 1), bays: rangeOf(course) })); // prettier-ignore
    const out: Out = { added: [], touches: [], cues: [], seen: new Set() };
    for (const links of this.links) {
      this.flags(scene, links.round.course, out);
      const [from, to] = GOLFERS.hours;
      if (sunAltitude < GOLFERS.light || rain > GOLFERS.pours) continue;
      // What was hit since the last frame is heard, but not all that was hit while nobody watched.
      const since = time - before < 1 && time > before ? time - before : 0;
      const { round, seed } = links;
      const carts = Math.max(1, Math.round(round.carts * Math.min(1, scene.crowd)));
      for (let i = 0; i < carts; i++) {
        const late = i * GOLFERS.later;
        if (minutes < from + late || minutes >= to - late) continue;
        this.cart(scene, links, i, cartAt(round, seed, i, time), { click, since }, out);
      }
      if (minutes >= from && minutes < to) this.practice(scene, links, { click, since }, out);
    }
    return { ...out, seen: [...out.seen], fastest: out.added.length ? ROUND.goes : 0 };
  }

  private cart(scene: WildScene, { round, seed }: Links, i: number, now: CartNow, { click, since }: Told, out: Out) {
    const { bounds, wide, rain, clock } = scene;
    const { ground } = this;
    const place = ground.lngLat(now.at);
    if (!inside(bounds, place, GOLFERS.beyond)) return;
    const id = drawSeedOf(seed, i);
    const [lng, lat] = place;
    if (click && Math.hypot(click[0] - now.at[0], click[1] - now.at[1]) < Math.max(VEHICLES.golfcart.length / 2, hailReach(wide))) this.clicked.set(id, clock); // prettier-ignore
    const dry = rain <= GOLFERS.rain;
    if (inside(bounds, place, 4)) {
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
      if (person) this.player(scene, person, player, now, last, id, click, out); // prettier-ignore
    }
  } // prettier-ignore

  private player(scene: WildScene, person: PlayerNow, player: 0 | 1, now: CartNow, last: Hit | undefined, cart: number, click: Spot | undefined, out: Out) {
    const { wide, clock, bounds, sunAltitude } = scene;
    const id = cart * 8 - 1 - player;
    const place = this.ground.lngLat(person.at);
    if (!inside(bounds, place, 3)) return;
    if (click && Math.hypot(click[0] - person.at[0], click[1] - person.at[1]) < hailReach(wide)) this.clicked.set(id, clock); // prettier-ignore
    const { walked, hit } = person;
    const flap = walked === undefined ? 0 : walkFlap(walked, PEOPLE.stride);
    const people: PersonLook[] = [{ figure: 'adult', paint: shirtOf(cart, player), lateral: 0, back: 0, flap }]; // prettier-ignore
    // One caddie to a cart, who goes with the first of them.
    if (!player && sunAltitude > GOLFERS.shade) people.push({ figure: 'umbrella', paint: shirtOf(cart, 5), lateral: 1.1, back: 1.9, flap }); // prettier-ignore
    const told = last && this.tells(last, now, id);
    out.seen.add('golf');
    out.added.push({
      kind: 'person',
      ...{ lng: place[0], lat: place[1], flap, drawSeed: id, stays: true, people },
      ahead: this.ground.lngLat(off(person.at, person.way, 1)),
      side: this.ground.lngLat(off(person.at, person.way, 0, 1)),
      fieldLabel: 'Golfer (simulated)',
      ...(this.said(id, 'person', 'golf') ?? told),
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

  private practice(scene: WildScene, { seed, bays }: Links, { click, since }: Told, out: Out) {
    const { wide, bounds, time, rain, clock } = scene;
    // Their mats are under a roof.
    if (wide > GOLFERS.people || !bays.length || rain > GOLFERS.rain) return;
    const { ground } = this;
    if (!inside(bounds, ground.lngLat(bays[0]!.at), GOLFERS.beyond)) return;
    for (const [i, bay] of bays.entries()) {
      const id = drawSeedOf(seed + 7, i);
      const { hit, age } = strokeAt(bay, seed, i, time);
      if (hit && wide <= GOLFERS.balls && age < hit.flies) this.ball(id * 4, flying(hit, age), hit, age, out); // prettier-ignore
      const place = ground.lngLat(bay.at);
      if (!inside(bounds, place, 3)) continue;
      if (click && Math.hypot(click[0] - bay.at[0], click[1] - bay.at[1]) < hailReach(wide)) this.clicked.set(id, clock); // prettier-ignore
      if (since && hit && age < since) this.hear('golfhit', bay.at, id, undefined, out);
      out.seen.add('golf');
      out.added.push({
        kind: 'person',
        ...{ lng: place[0], lat: place[1], flap: 0, drawSeed: id, stays: true },
        people: [{ figure: 'adult', paint: shirtOf(id, 0), lateral: 0, back: 0, flap: 0 }],
        ahead: ground.lngLat(off(bay.at, bay.way, 1)),
        side: ground.lngLat(off(bay.at, bay.way, 0, 1)),
        fieldLabel: 'Golfer at the driving range (simulated)',
        ...this.said(id, 'person', 'golf'),
      });
      out.touches.push(this.touch(id, bay.at, club(bay.way, age < RANGE.every / 2 ? age : age - RANGE.every, false))); // prettier-ignore
    }
  } // prettier-ignore

  private flags({ bounds, wide, wind, time, sunAltitude }: WildScene, { holes }: Course, out: Out) {
    // In the dark nobody sees one from farther off than from beside it.
    if (wide > (sunAltitude < GOLFERS.dark ? FLAG.near : FLAG.far)) return;
    const [u, v] = wind?.dir ?? [1, 0];
    const blows = wind?.strength ?? 0;
    for (const [i, { green }] of holes.entries()) {
      const at: Spot = [green[0], green[1]];
      const place = this.ground.lngLat(at);
      if (!inside(bounds, place, 6)) continue;
      out.seen.add('golf');
      out.touches.push(this.touch(-0x5f000 - i, at, flag(unit([u, v]), blows, time + i * 1.7)));
    }
  }

  private ball(id: number, now: { at: Spot; up: number }, hit: Hit | undefined, age: number, out: Out) {
    const { at, up } = now;
    out.touches.push({ ...this.touch(id, at, flownBall(now, hit, age)), layer: up > 2 ? 'over' : 'flood', glides: true }); // prettier-ignore
  } // prettier-ignore
  private touch(id: number, at: Spot, draw: (pen: Pen) => void): LiveTouch {
    return { id, at: this.ground.lngLat(at), age: 0, seconds: Infinity, layer: 'flood', draw };
  }
  private hear(kind: WildCue['kind'], at: Spot, id: number, calm: true | undefined, out: Out) {
    const [lng, lat] = this.ground.lngLat(at);
    out.cues.push({ kind, id, lng, lat, ...(calm && { calm }) });
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.time = -Infinity;
    this.clicked.clear();
    this.hits.clear();
  }
}
type Told = { click: Spot | undefined; since: number };
type Out = { added: VisibleAgent[]; touches: LiveTouch[]; cues: WildCue[]; seen: Set<Seen> };

const shirtOf = (seed: number, nth: number) =>
  SHIRT_PAINTS[Math.floor(sample(seed, nth, Dice.shirt) * SHIRT_PAINTS.length)]!;
