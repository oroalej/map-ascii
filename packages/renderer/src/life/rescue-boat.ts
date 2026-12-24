/**
 * The boat that fetches people out of a flooded street (SPEC.md §4 "Storms"). It goes up and down the
 * middle of one street that is under water, at a walk. By a house on the way it pulls over to the
 * curb, where one or two have waded out and get in; where its way ends they get off and go in
 * at a door, and it turns round for others. There is one at most, near the view, and without a storm
 * and enough water nothing here runs. Places are in meters of the tile, unless they say otherwise.
 */
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { WADE } from './flood';
import { bodiesOverlap, BODY_KIND, type Body, type Point } from './occupancy';
import type { Call, Outings, OutingState } from './outings';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import { channelIn, CHANNEL, lengthOf, placeOn, type Channel } from './rescue-route';
import type { Voices } from './say';
import type { LifeEnv, Mover, TileLife, VisibleAgent } from './simulate';
import type { TapReply, TapSources } from './tap';
import { Paint, VEHICLES } from './vehicles';

export const RESCUE = {
  /** From which zoom on there is one. */
  zoom: 17,
  /** How deep the water has to be for it, m, and how deep at the deepest of its way. */
  draws: 0.13,
  deep: 0.28,
  /** It looks for a street every so many s; how far around the view its way may go, m, and how far
   * from the view that may be before it is given up. */
  looks: 2,
  around: 60,
  far: 30,
  /** How far it still is from the middle of a view when that is first seen, m. */
  before: 9,
  /** How fast it goes, m/s, gets going, m/s², and turns, rad/s, and how soon it turns so fast, rad/s². */
  pace: 1,
  pull: 0.4,
  turn: 0.55,
  spins: 0.35,
  /**
   * How fast it moves aside, as a share of its pace, its bow turned that way; how fast where it lies or
   * turns round, m/s; and how soon, m/s².
   */
  aside: 0.36,
  shoved: [0.12, 0.25],
  shoves: 0.2,
  /** How often a second the two at the poles push, and how long it takes to come and go in view, s. */
  strokes: 0.45,
  fades: 2,
  /** What it keeps clear all in all to its sides, m, the water between it and the curb where it lies,
   * for somebody to stand in; and how far ahead it stops for whoever is there. */
  room: 0.2,
  curb: 0.9,
  beside: 0.5,
  ahead: 1.4,
  /** It makes way for a vehicle that is so near ahead of it, or behind it, m. */
  oncoming: 26,
  behind: 12,
  /** After so many s behind somebody who doesn't move it turns round, where nobody is within so many
   * m of its ends. */
  patience: 14,
  swings: 0.5,
  /** How far on its way it calls at houses, as shares of it, and how far those are at most, m. */
  calls: [0.22, 0.4, 0.58, 0.74],
  reach: 26,
  /** It begins to pull over so far from them, m, and so much further for each m to the side; and waits
   * there for so many s at most. */
  pulls: [5, 2.5],
  waits: 45,
  /** They call out to it as they come out, from so far, m, but not when it is as near as that; and every
   * so many s while something is in its way. */
  heard: 24,
  hails: [9, 13],
  sees: 9,
  /** How fast they wade, m/s, before the water slows them. */
  walk: 1.2,
  /** How many it takes; how near they get to their place in it, m, before they sit down, and where that
   * is for the first of them and for the next, m ahead of its middle, and for those without an umbrella;
   * after how many s they begin to get off, how many s apart, and how long it stays there after. */
  seats: 4,
  climbs: 0.6,
  places: [1.1, -1.7],
  middle: -0.5,
  lets: 3,
  apart: 2.2,
  rests: 3,
  /** How long they wave back, s. */
  waves: 3,
} as const;

/** Who sits in it: their shirt, and their umbrella if they have one. */
export type Seat = { shirt: number; canopy?: number };
/** What there is to see of it, with `vehicle: 'rescueboat'`. */
export type RescueLook = {
  /** Those between the two who row it, from the bow to the stern. */
  seats: readonly Seat[];
  /** The rain has their umbrellas up. */
  rains?: true;
  /** They wave at the visitor. */
  waves?: true;
  /** How far through a push the two at the poles are, 0-1. */
  stroke: number;
  /** How much of it there is while it comes and goes in view, 0-1. */
  shown?: number;
};

/** What it asks of the world. */
export type RescueWorld = {
  tiles(): Iterable<TileLife>;
  /** Whether there is room for something so wide in the street: no wall, ditch or track. */
  open(life: TileLife, at: Point, side: number, street: true): boolean;
  /** What stands about, m. */
  fixed(life: TileLife): readonly Body[];
  /** What a storm has brought down into the street, and where it is dug up, m. */
  fallen(life: TileLife): readonly Body[];
  /** Whether a vehicle or somebody on foot is out and about. */
  out(life: TileLife, m: Mover): boolean;
  outings: Pick<Outings, 'callOut' | 'send' | 'onward' | 'recall' | 'dismiss' | 'follow'>;
  voices: Pick<Voices, 'says' | 'hush'>;
};
type Weather = Pick<LifeEnv, 'storms' | 'flood' | 'rain'>;

/** Which side of the street, as its way runs: the right (1) or the left. */
type Side = 1 | -1;
const sideOf = (right: boolean): Side => (right ? 1 : -1);
/** People who are to get in, and where: so far along its way. */
type Pickup = {
  far: number;
  side: Side;
  seats: Seat[];
  outing: OutingState;
  /** They have been told to come. */
  told?: true;
  /** When they call out to it next (`RescueBoat.clock`). */
  hails: number;
};
type Boat = {
  life: TileLife;
  channel: Channel;
  seed: number;
  /** How far along its way it is, m, which way it goes, how fast, and how far to the right of the
   * middle of the street as that runs. */
  far: number;
  dir: Side;
  v: number;
  off: number;
  /** How fast it moves to that side, m/s. */
  side: number;
  /** Which way its bow points, rad; how fast it turns, rad/s; and whether it turns round just now. */
  heading: number;
  spin: number;
  swings: boolean;
  stroke: number;
  shown: number;
  /** At which curb it lies at the end of its way, as that way runs. */
  berth: Side;
  /** It `goes`, waits for people to get in (`boards`), or lets them off (`lands`). */
  phase: 'goes' | 'boards' | 'lands';
  /** There is too little water for it to go on. */
  aground: boolean;
  /** For how long, s, and for how long somebody has been in its way. */
  since: number;
  blocked: number;
  /** How many ways it has made, and at which of `RESCUE.calls` it asks next, on either side of the
   * street in turn; -1: at the end of its way nobody lives on the one side. */
  trips: number;
  asked: number;
  /** How many have come together to it so far. */
  parties: number;
  seats: Seat[];
  /** The last of them, once they are to get off. */
  leaves?: OutingState;
  call?: Call & { far: number; side: Side };
  pickup?: Pickup;
};

const { length: LONG, width: WIDE } = VEHICLES.rescueboat;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** Whether two views have nothing in common. */
const apart = (a: LngLatBounds, b: LngLatBounds) =>
  a[0] > b[2] || b[0] > a[2] || a[1] > b[3] || b[1] > a[3];
/** `ahead` of a place and to its right, m. */
const from = ({ x, y }: Point, heading: Point, ahead: number, right: number): Point => ({
  x: x + heading.x * ahead - heading.y * right,
  y: y + heading.y * ahead + heading.x * right,
});
const wayOf = (heading: number): Point => ({ x: Math.cos(heading), y: Math.sin(heading) });
/** The way from one angle to another, the short way round. */
const between = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const toward = (was: number, to: number, by: number) =>
  Math.abs(to - was) <= by ? to : was + Math.sign(to - was) * by;

export class RescueBoat {
  private boat?: Boat;
  /** Who is on their way home from it, whatever becomes of the boat. */
  private landed: OutingState[] = [];
  /** The last who got off, until they have thanked the crew. */
  private thankful?: OutingState;
  /** Whoever clicks on it means this. */
  private readonly owner = {};
  private bounds?: LngLatBounds;
  private clock = 0;
  /** Seconds until it looks for a street again, and whether anyone has seen the view without it. */
  private wait = 0;
  private fresh = true;
  private rains = false;
  private wavesUntil = -Infinity;
  private count = 0;

  constructor(private readonly world: RescueWorld) {}

  step(dt: number, { storms, flood, rain }: Weather, zoom: number = RESCUE.zoom) {
    if (this.landed.length) this.landed = this.landed.filter((how) => !this.isHome(how));
    if (!storms || zoom < RESCUE.zoom - 0.5) return this.clear();
    this.clock += dt;
    if (!flood) {
      // The last of the water is gone, and so is it.
      if (!this.boat || (this.boat.shown -= dt / RESCUE.fades) <= 0) this.clear();
      return;
    }
    this.rains = rain > 0.1;
    if (this.thankful?.out) {
      this.world.voices.says(this.thankful, { profile: 'rescue', act: 'thanks' }, 'happy');
      this.thankful = undefined;
    }
    if (this.boat) {
      const { life, channel } = this.boat;
      if ([...this.world.tiles()].includes(life) && channel.some(this.view(life, RESCUE.far)))
        return this.goesOn(this.boat, dt);
      this.drop();
    }
    if ((this.wait -= dt) > 0 || zoom < RESCUE.zoom || !this.bounds) return;
    this.wait = RESCUE.looks;
    for (const life of this.world.tiles()) if (this.setOut(life)) break;
    this.fresh = false;
  }

  /** The upper left and the lower right corner of the view, m of the tile. */
  private corners({ tile, perMeter }: TileLife): [Point, Point] {
    const [west, south, east, north] = this.bounds!;
    const at = (lng: number, lat: number) => {
      const { x, y } = lngLatToTile(tile, lng, lat);
      return { x: x / perMeter, y: y / perMeter };
    };
    return [at(west, north), at(east, south)];
  }
  private middle(life: TileLife): Point {
    const [a, b] = this.corners(life);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  /** Whether a place is in the view, or so many m from it. */
  private view(life: TileLife, more: number) {
    const [a, b] = this.corners(life);
    return ({ x, y }: Point) =>
      x > a.x - more && x < b.x + more && y > a.y - more && y < b.y + more;
  }
  /** How deep a street is under water, m. */
  private depth({ wading, perMeter }: TileLife, { x, y }: Point) {
    return wading?.depth(x * perMeter, y * perMeter) ?? -1;
  }

  /** Whether it has room to lie somewhere, whoever drives and walks there. */
  private fits(life: TileLife, at: Point, heading: Point, fixed: readonly Body[]) {
    const body = { ...at, hx: heading.x, hy: heading.y, length: LONG, width: WIDE };
    return (
      [-0.34, 0, 0.34].every((end) => {
        // Nor on a track: no train comes by there.
        return this.world.open(life, from(at, heading, end * LONG, 0), WIDE, true);
      }) && !fixed.some((other) => bodiesOverlap(body, other, RESCUE.room))
    );
  }
  /** Looks for a street in a tile, and puts it there. */
  private setOut(life: TileLife): boolean {
    if (!life.wading) return false;
    const near = this.view(life, RESCUE.around),
      seen = this.view(life, 0);
    let fixed: readonly Body[] | undefined;
    const channel = channelIn(life.geo, life.perMeter, {
      floats: (at) => this.depth(life, at) >= RESCUE.draws,
      deep: (at) => this.depth(life, at) >= RESCUE.deep,
      fits: (at, heading) => this.fits(life, at, heading, (fixed ??= this.about(life))),
      ...{ near, seen },
    });
    if (!channel) return false;
    const long = lengthOf(channel),
      seed = Math.round(channel[0]!.x * 8 + channel[0]!.y * 13);
    // From the end that is out of sight, or else either; a view nobody has seen yet has it on its way
    // already, with people in it, and soon in the middle.
    const [first, last] = [channel[0]!, channel.at(-1)!];
    const dir = seen(first) === seen(last) ? (sample(seed, 0, 171) < 0.5 ? 1 : -1) : seen(last) ? 1 : -1; // prettier-ignore
    let far = dir === 1 ? 0 : long;
    if (this.fresh) {
      const middle = this.middle(life);
      const nearest = channel.reduce((a, b) => (dist(b, middle) < dist(a, middle) ? b : a));
      const there = channel.indexOf(nearest) * CHANNEL.step - dir * RESCUE.before;
      far = Math.min(long, Math.max(0, there));
    }
    const boat: Boat = {
      ...{ life, channel, seed: seed + 1009 * ++this.count, dir, v: 0, off: 0, side: 0, spin: 0 },
      ...{ phase: 'goes', since: 0, blocked: 0, trips: 0, asked: 0, parties: 0 },
      ...{ far, heading: 0, swings: false, aground: false, berth: 1, seats: [], stroke: 0 },
      // Nobody sees where it comes from, or it comes bit by bit.
      shown: +(this.fresh || !seen(dir === 1 ? first : last)),
    };
    boat.berth = this.berthOf(boat);
    if (this.fresh) {
      boat.seats.push(...this.party(boat, 2));
      boat.v = RESCUE.pace;
    }
    boat.heading = this.courseOf(boat);
    if (this.meets(boat, this.bodyOf(boat, 1))) return false;
    this.boat = boat;
    return true;
  }
  /** Those who come together, one of them with an umbrella. */
  private party(boat: Boat, many: number): Seat[] {
    const { seed } = boat,
      first = 2 * boat.parties++;
    return Array.from({ length: many }, (_, i) => {
      const pick = (of: readonly number[], tag: number) =>
        of[Math.floor(sample(seed, first + i, tag) * of.length)]!;
      const shirt = pick(SHIRT_PAINTS, 172);
      return i ? { shirt } : { shirt, canopy: pick(UMBRELLA_PAINTS.slice(3), 173) };
    });
  }

  /** The way it is to point, rad: along the street, the way it goes. */
  private courseOf({ channel, far, dir }: Boat) {
    const { heading } = placeOn(channel, far);
    return Math.atan2(heading.y * dir, heading.x * dir);
  }
  private poseOf({ channel, far, off }: Boat): Point {
    const at = placeOn(channel, far);
    return from(at, at.heading, 0, off);
  }
  private bodyOf(boat: Boat, room = 0): Body {
    const { x: hx, y: hy } = wayOf(boat.heading);
    return { ...this.poseOf(boat), hx, hy, length: LONG + room, width: WIDE + room };
  }
  /** What nobody walks or drives into, and drivers brake for; undefined while there is none. */
  body(): { owner: object; life: TileLife; body: Body } | undefined {
    const { boat, owner } = this;
    if (!boat) return;
    const { swings } = boat;
    // Nobody comes so near while it turns that it couldn't.
    const body = {
      ...this.bodyOf(boat, RESCUE.room),
      ...(swings && { width: LONG + RESCUE.room }),
    };
    return { owner, life: boat.life, body: { ...body, kind: BODY_KIND.human } };
  }

  /** Whether it is so near to a place, m. */
  near(life: TileLife, at: Point, reach: number): boolean {
    const { boat } = this;
    return boat?.life === life && dist(this.poseOf(boat), at) < reach + LONG / 2;
  }

  /** Whether somebody out and about is within a body. */
  private meets({ life }: Boat, body: Body): boolean {
    const reach = body.length / 2 + 12;
    const meets = (who: Parameters<TileLife['groundBodies']>[0]) =>
      dist({ x: who.x / life.perMeter, y: who.y / life.perMeter }, body) < reach &&
      life.groundBodies(who).some((other) => bodiesOverlap(body, other, 0));
    return (
      life.movers.some((m) => this.world.out(life, m) && meets(m)) || life.gatherers.some(meets)
    );
  }
  /**
   * To which side of the street, as its way runs, it makes room for a vehicle that comes from ahead or
   * behind, or waits there to get by.
   */
  private yields({ life, channel, far, dir }: Boat): Side | 0 {
    const at = placeOn(channel, far),
      { x, y } = at.heading;
    let [near, side]: [number, Side | 0] = [1, 0];
    for (const m of life.movers) {
      if (m.kind !== 'vehicle' || !this.world.out(life, m)) continue;
      const [dx, dy] = [m.x / life.perMeter - at.x, m.y / life.perMeter - at.y];
      const [ahead, right] = [dx * x + dy * y, dy * x - dx * y];
      const away = Math.abs(ahead) / (ahead * dir > 0 ? RESCUE.oncoming : RESCUE.behind);
      if (away > near || Math.abs(right) > at.half + 2) continue;
      // Away from the side it keeps to.
      [near, side] = [away, life.offsetOf(m) * (m.hx * x + m.hy * y) > 0 ? -1 : 1];
    }
    return side;
  }

  private goesOn(boat: Boat, dt: number) {
    boat.since += dt;
    boat.shown = Math.min(1, boat.shown + dt / RESCUE.fades);
    // They push while it moves at all, and stop with both their poles in the water.
    const { v, spin, side, stroke } = boat;
    if (Math.max(v, 3 * Math.abs(spin), 3 * Math.abs(side)) > 0.1 || stroke % 0.5 > 0.12)
      boat.stroke = (stroke + dt * RESCUE.strokes) % 1;
    switch (boat.phase) {
      case 'goes':
        this.asks(boat);
        this.moves(boat, dt);
        this.hails(boat);
        return;
      case 'boards':
        this.boards(boat, dt);
        return;
      case 'lands':
        this.lands(boat);
        return;
    }
  }
  /** Whoever has got to their door goes in; at first they only get down into the water. */
  private isHome(how: OutingState) {
    const goes = how.state === 'going' || (how.state === 'there' && !how.stop);
    if (!goes) this.world.outings.dismiss(how);
    return !goes;
  }
  private becomes(boat: Boat, phase: Boat['phase']) {
    Object.assign(boat, { phase, since: 0, v: 0, side: 0, spin: 0 });
  }

  /** Beside a place on its way, on one side: at the curb, or right at the boat once it lies there. */
  private beside({ channel }: Boat, far: number, side: Side, curb: boolean): Point {
    const at = placeOn(channel, far);
    const out = curb ? at.half + 0.7 : this.moored(at.half) + WIDE / 2 + RESCUE.beside;
    return from(at, at.heading, 0, side * out);
  }
  /** How far from the middle of the street it lies when it has pulled over, m. */
  private moored(half: number) {
    return Math.max(0, half - WIDE / 2 - RESCUE.curb);
  }

  /** Asks at one house after the other whether somebody wants to come along. */
  private asks(boat: Boat) {
    const { channel, dir, far, seats, life, call } = boat;
    if (boat.pickup || boat.aground || seats.length > RESCUE.seats - 2) return;
    const left = (at: number) => (at - far) * dir;
    if (call) {
      if (!call.doors) return;
      const [door] = call.doors;
      boat.call = undefined;
      if (!door || left(call.far) < 6) return;
      const { far: there, side } = call;
      const came = this.party(boat, sample(boat.seed, boat.trips, 174) < 0.7 ? 2 : 1);
      const at = this.beside(boat, there, side, false);
      const lies = placeOn(channel, there);
      boat.pickup = {
        ...{ far: there, side, seats: came, hails: 0 },
        outing: this.world.outings.send({
          ...{ life, seed: boat.seed + boat.trips, from: door, pace: RESCUE.walk, who: 'crew' },
          looks: this.looksOf(came),
          label: 'Waiting for the rescue boat (simulated)',
          hails: true,
          // They wave from the curb until it is there, and wade out to it.
          stops: [
            { to: call.at, facing: lies, pace: RESCUE.walk, stay: Infinity, pose: 'wave' },
            { to: at, facing: lies, pace: RESCUE.walk, stay: Infinity },
          ],
        }),
      };
      return;
    }
    const long = lengthOf(channel);
    const next = boat.asked++;
    const share = RESCUE.calls[next >> 1];
    if (share === undefined) return;
    const there = dir === 1 ? share * long : (1 - share) * long;
    if (left(there) < 12) return;
    const right = sample(boat.seed, boat.trips, 175) < 0.5;
    const side = sideOf(right === !(next & 1));
    if (!this.lies(boat, there, side)) return;
    const curb = this.beside(boat, there, side, true);
    boat.call = Object.assign(this.world.outings.callOut(life, curb, RESCUE.reach), {
      ...{ far: there, side },
    });
  }
  /** Whoever wants to get in calls out to it as they come out, and again while it is held up. */
  private hails(boat: Boat) {
    const { pickup, phase, seed } = boat;
    if (phase !== 'goes' || !pickup?.outing.out || this.clock < pickup.hails) return;
    const far = dist(this.poseOf(boat), pickup.outing);
    const first = !pickup.hails && far > RESCUE.sees && far < RESCUE.heard;
    if (!first && !boat.blocked) return;
    const [least, most] = RESCUE.hails;
    pickup.hails = this.clock + least + (most - least) * sample(seed, Math.floor(this.clock), 177);
    this.world.voices.says(pickup.outing, { profile: 'rescue', act: 'call' }, 'wave');
  }
  /** All that stands or lies in the streets, m. */
  private about(life: TileLife): readonly Body[] {
    return [...this.world.fixed(life), ...this.world.fallen(life)];
  }
  /** Whether it can pull over there: nothing is parked or lies at that curb. */
  private lies({ life, channel }: Boat, far: number, side: Side) {
    const at = placeOn(channel, far);
    const place = from(at, at.heading, 0, side * this.moored(at.half));
    return this.fits(life, place, at.heading, this.about(life));
  }
  private looksOf(seats: readonly Seat[]) {
    const both = seats.length > 1;
    return seats.map(({ shirt, canopy }, i) => ({
      ...{ lateral: both ? i - 0.5 : 0, back: 0, paint: shirt },
      ...(this.rains && canopy !== undefined && { figure: 'umbrella' as const, paint: canopy }),
    }));
  }

  /** On along its way: to those who wait for it, or to its end. */
  private moves(boat: Boat, dt: number) {
    const { channel, dir, pickup } = boat;
    // The water sinks, too: then it gets to nobody any more.
    boat.aground = this.shallow(boat, dir);
    if (boat.aground && pickup) this.world.outings.recall(pickup.outing);
    const lost = pickup && !pickup.told && ['lost', 'home', 'over'].includes(pickup.outing.state);
    if (lost || boat.aground) boat.pickup = undefined;
    // To the curb that is nearer.
    if (boat.aground && Math.abs(boat.off) > 0.3) boat.berth = sideOf(boat.off > 0);
    const goal = boat.pickup?.far ?? (dir === 1 ? lengthOf(channel) : 0);
    const left = Math.max(0, (goal - boat.far) * dir);
    const astray = between(boat.heading, this.courseOf(boat));
    const turns = Math.abs(astray) > (boat.swings ? 0.25 : 0.6);
    // It turns on the spot before it sets off, in the middle, as soon as nobody is near.
    boat.swings = turns && (boat.swings || !this.meets(boat, this.swing(boat)));

    const { half } = placeOn(channel, boat.far);
    const berth = (boat.pickup?.side ?? boat.berth) * this.moored(half);
    const [least, more] = RESCUE.pulls;
    const near = left < least + more * Math.abs(berth - boat.off);
    let aside = 0;
    if (boat.pickup && near) aside = berth;
    else if (!boat.swings) {
      const side = this.yields(boat);
      // Whoever wants by needs all the room there is.
      if (side) aside = side * (half - WIDE / 2 - RESCUE.room);
      else if (turns) aside = boat.off;
      else if (near || boat.aground) aside = boat.berth * this.moored(half);
    }
    const was = boat.off;
    this.shoves(boat, aside, dt);
    const stuck = boat.off !== was && this.held(boat, 0);
    if (stuck) Object.assign(boat, { off: was, side: 0 });
    this.turns(boat, astray, turns, dt);

    const ahead = !turns && this.held(boat, RESCUE.ahead);
    const most = turns || ahead || boat.aground ? 0 : Math.min(RESCUE.pace, Math.sqrt(2 * RESCUE.pull * left) + 0.02); // prettier-ignore
    boat.v = toward(boat.v, most, RESCUE.pull * dt * (most < boat.v ? 1.5 : 1));
    boat.far += dir * Math.min(left, boat.v * dt);

    // At the end of its way either curb will do.
    const there = (left < 0.01 || (boat.aground && boat.v < 0.1)) && Math.abs(astray) < 0.06,
      lies = boat.pickup
        ? Math.abs(boat.off - aside) < 0.05
        : Math.abs(boat.off) > this.moored(half) - 0.05;
    // Somebody may be right where it is to lie, too.
    boat.blocked = ahead || (there && !lies && stuck) ? boat.blocked + dt : 0;
    if (there && lies) {
      if (!boat.pickup) boat.berth = sideOf(boat.off > 0);
      this.becomes(boat, boat.pickup ? 'boards' : 'lands');
    } else if (boat.blocked > RESCUE.patience) {
      if (boat.pickup) this.world.outings.recall(boat.pickup.outing);
      if (there && !boat.pickup) this.becomes(boat, 'lands');
      else this.turnsRound(boat);
    }
  }
  /** Over to one side of the street, `dt` seconds more: it eases into that and out of it. */
  private shoves(boat: Boat, aside: number, dt: number) {
    const left = aside - boat.off;
    const [lies, turns] = RESCUE.shoved;
    const most = boat.swings ? turns : Math.max(lies, RESCUE.aside * boat.v);
    const to = Math.min(most, Math.sqrt(2 * RESCUE.shoves * Math.abs(left)), Math.abs(left) / dt);
    boat.side = toward(boat.side, Math.sign(left) * to, 2 * RESCUE.shoves * dt);
    boat.off += boat.side * dt;
  }
  /** Its bow comes round to the way it goes, and a little to the side it moves over to. */
  private turns(boat: Boat, astray: number, round: boolean, dt: number) {
    const { off, side, dir, v } = boat;
    const lean = round || !v ? 0 : Math.atan2(side * dir, v) * Math.min(1, 2 * v);
    let left = astray + lean;
    // From the curb its bow turns out into the street.
    const out = Math.sign(off * dir);
    if (Math.abs(left) > 2.4 && Math.sign(left) === -out) left += out * 2 * Math.PI;
    const far = Math.abs(left);
    const to = round && !boat.swings ? 0 : Math.min(RESCUE.turn, Math.sqrt(2 * RESCUE.spins * far), far / dt); // prettier-ignore
    boat.spin = toward(boat.spin, Math.sign(left) * to, 2 * RESCUE.spins * dt);
    boat.heading += boat.spin * dt;
  }
  /** All the room it takes to turn round, in the middle of the street. */
  private swing(boat: Boat): Body {
    const side = LONG + 2 * RESCUE.swings;
    return { ...this.bodyOf({ ...boat, off: 0 }), length: side, width: side };
  }
  /** Whether there is too little water for it to go on, that way along its street. */
  private shallow({ life, channel, far }: Boat, dir: Side) {
    return this.depth(life, placeOn(channel, far + dir * (LONG / 2))) < 0.6 * RESCUE.draws;
  }
  /** Whether somebody is where it is, or so far ahead of it, m, or something it can't pass. */
  private held(boat: Boat, ahead: number): boolean {
    // On along the street, whichever side its bow turns to just now.
    const heading = ahead ? this.courseOf(boat) : boat.heading;
    const body = this.bodyOf({ ...boat, heading }, RESCUE.room);
    const way = { x: body.hx, y: body.hy };
    // What it has beside it doesn't hold it up.
    const room = ahead ? { length: 1 + ahead, middle: LONG / 2 + (ahead - 1) / 2 } : { length: LONG, middle: 0 }; // prettier-ignore
    const there = { ...body, ...from(body, way, room.middle, 0), length: room.length };
    if (this.meets(boat, there)) return true;
    if (this.world.fallen(boat.life).some((other) => bodiesOverlap(there, other, 0))) return true;
    if (ahead) return false;
    return !this.fits(boat.life, body, way, this.world.fixed(boat.life));
  }
  private turnsRound(boat: Boat) {
    Object.assign(boat, {
      ...{ dir: -boat.dir, trips: boat.trips + 1, asked: 0, blocked: 0 },
      ...{ call: undefined, pickup: undefined, swings: false },
    });
    boat.berth = this.berthOf(boat);
    this.becomes(boat, 'goes');
  }
  /** The curb where it is to lie at the end of its way: either, where nothing is parked. */
  private berthOf(boat: Boat): Side {
    const side = sideOf(sample(boat.seed, boat.trips, 176) < 0.5);
    const end = boat.dir === 1 ? lengthOf(boat.channel) : 0;
    return this.lies(boat, end, side) || !this.lies(boat, end, -side as Side)
      ? side
      : (-side as Side);
  }

  /** It lies at the curb until they are in it, or don't come. */
  private boards(boat: Boat, dt: number) {
    const { outing, seats, told } = boat.pickup!;
    const { outings } = this.world;
    if (!told && (outing.state === 'there' || outing.state === 'going')) {
      outings.onward(outing);
      this.world.voices.hush(outing);
      boat.pickup!.told = true;
      return;
    }
    if (outing.state === 'there' && outing.stop === 1) {
      // Over its side.
      const place = RESCUE.places[+!!boat.seats.length]!;
      const at = from(this.poseOf(boat), wayOf(boat.heading), place, 0),
        far = dist(at, outing);
      if (far > RESCUE.climbs && !outing.held && boat.since < RESCUE.waits) {
        const to = { hx: (at.x - outing.x) / far, hy: (at.y - outing.y) / far };
        outings.follow(outing, { ...at, ...to }, dt / 2);
        return;
      }
      outings.dismiss(outing);
      boat.seats.push(...seats);
    } else {
      const comes = outing.state === 'going' || outing.state === 'there';
      if (comes && boat.since < RESCUE.waits) return;
      if (comes) outings.recall(outing);
    }
    boat.pickup = boat.call = undefined;
    // Enough for this way.
    boat.asked = 2 * RESCUE.calls.length;
    this.becomes(boat, 'goes');
  }
  /** At the end of its way they get off, one after the other, and go in at a door where it is dry. */
  private lands(boat: Boat) {
    const { life, channel, dir, call, seats, far } = boat;
    const { outings } = this.world;
    // Where the water has sunk behind it, too, it lies until there is some again.
    const back = !this.shallow(boat, -dir as Side);
    const { leaves } = boat;
    if (leaves) {
      // In their seat until they are out of it.
      if (leaves.state === 'going' && !leaves.out) return;
      seats.pop();
      Object.assign(boat, { leaves: undefined, since: seats.length ? RESCUE.lets - RESCUE.apart : 0 }); // prettier-ignore
    }
    if (!seats.length || boat.since > RESCUE.waits) {
      // Its stern swings round to where they got off.
      const at = this.poseOf(boat);
      const clear = this.landed.every((how) => dist(how, at) > LONG / 2 + 2 * RESCUE.swings);
      if (boat.since >= RESCUE.rests && back && clear) this.turnsRound(boat);
      return;
    }
    const near = Math.min(lengthOf(channel), Math.max(0, far));
    if (!call) {
      const side = boat.asked < 0 ? (-boat.berth as Side) : boat.berth;
      const curb = this.beside(boat, near, side, true);
      const asked = outings.callOut(life, curb, RESCUE.reach + 8);
      boat.call = Object.assign(asked, { far: near, side });
      return;
    }
    if (!call.doors) return;
    if (!call.doors.length) {
      // Nobody lives on this side; and where nobody lives at all they stay aboard.
      if (boat.asked >= 0) Object.assign(boat, { asked: -1, call: undefined });
      else if (back) this.turnsRound(boat);
      return;
    }
    if (boat.since < RESCUE.lets) return;
    const dry = [...call.doors].sort(
      (a, b) =>
        Number(this.depth(life, a) > WADE.light) - Number(this.depth(life, b) > WADE.light) ||
        a.way - b.way,
    );
    // The last to come first, so that nobody has to move up.
    const last = seats.length - 1,
      one = seats[last]!;
    const canopies = seats.slice(0, last).filter(({ canopy }) => canopy !== undefined).length;
    const place = one.canopy === undefined ? RESCUE.middle : RESCUE.places[canopies]!;
    const [at, heading] = [this.poseOf(boat), wayOf(boat.heading)];
    const door = dry[(last >> 1) % dry.length]!;
    const home = outings.send({
      ...{ life, seed: boat.seed + 7 * boat.trips + last, who: 'crew' },
      ...{ from: from(at, heading, place, 0), looks: this.looksOf([one]), pace: RESCUE.walk },
      label: 'Just off the rescue boat (simulated)',
      // Over its side first.
      stops: [from(at, heading, place, dir * call.side * (WIDE / 2 + RESCUE.beside)), door].map(
        (to) => ({ to, pace: RESCUE.walk, stay: 0 }),
      ),
    });
    this.landed.push(home);
    boat.leaves = home;
    if (!last) this.thankful = home;
  }

  /** Whoever is clicked on waves back. */
  wave(owner: object): TapReply | undefined {
    if (owner !== this.owner || !this.boat) return;
    this.wavesUntil = this.clock + RESCUE.waves;
    return { mood: 'wave', temper: 0 };
  }

  /** Adds it to what there is to see; and whose it is, for a click. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
    taps?: Pick<TapSources, 'present'>,
  ) {
    const was = this.bounds;
    // A visitor who has gone elsewhere hasn't seen the street there without one.
    if (was && bounds && apart(was, bounds)) this.fresh = true;
    this.bounds = bounds ?? was;
    const { boat } = this;
    if (!boat || zoom < RESCUE.zoom - 0.5 || admitted.length >= maxAgents) return;
    if (bounds && !this.view(boat.life, LONG)(this.poseOf(boat))) return;
    const agent = this.agentOf(boat);
    taps?.present(this.owner, agent);
    admitted.push(agent);
  }
  private agentOf(boat: Boat): VisibleAgent {
    const { life, seats, seed, v, stroke, shown } = boat;
    const at = this.poseOf(boat),
      heading = wayOf(boat.heading);
    const lngLat = ({ x, y }: Point): [number, number] =>
      tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
    const [lng, lat] = lngLat(at);
    return {
      ...{ kind: 'vehicle', vehicle: 'rescueboat', paint: Paint.orange, lng, lat, flap: 0 },
      ahead: lngLat(from(at, heading, 1, 0)),
      side: lngLat(from(at, heading, 0, 1)),
      speed: v,
      drawSeed: drawSeedOf(seed, 0),
      rescue: {
        seats: seats.map((seat) => ({ ...seat })),
        stroke,
        ...(shown < 1 && { shown }),
        ...(this.rains && { rains: true }),
        ...(this.clock < this.wavesUntil && { waves: true }),
      },
    };
  }

  private drop() {
    const { boat } = this;
    if (!boat) return;
    if (boat.pickup) this.world.outings.recall(boat.pickup.outing);
    this.boat = undefined;
  }
  clear() {
    this.drop();
    this.thankful = undefined;
    this.wait = 0;
    this.fresh = true;
  }
}
