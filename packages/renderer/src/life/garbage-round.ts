/**
 * The garbage round (SPEC.md §4 "Street works"): in the city's collection hours a truck comes by,
 * stops every few houses, and the neighbors hurry out with their bags. The crew that rides along
 * gets down and throws them in; then the truck drives on to the next few doors. How it gets through
 * the traffic is up to life/service-vehicles.ts, and how people get about to life/outings.ts.
 */
import { lngLatToTile, tileToLngLat, type RuntimeStreetWorks } from '@atlas/shared';
import { PARKED } from './config';
import type { Point } from './occupancy';
import type { Call, Outing, OutingState, Outings } from './outings';
import { drawSeedOf, hashString, sample } from './random';
import type { ServiceBody, ServiceRun, ServiceSpot, ServiceVehicles } from './service-vehicles';
import type { LifeEnv, VisibleAgent } from './simulate';
import { Paint, VEHICLES } from './vehicles';

export const ROUND = {
  craft: 'garbagetruck',
  /** Zoomed out further than this nobody could tell what it is there for. */
  zoom: 16,
  /** How many stops one makes, and for how long it looks for the next where there is none, s. */
  stops: [6, 10],
  patience: 24,
  /** When the first one comes, s, and the next: when one is done, or was left behind. */
  first: [2, 8],
  again: { done: [90, 180], lost: [4, 12], 'no-way': [2, 6] },
  /** It looks for a curb with houses by it so far ahead, m, every so many s, and stops where it has
   * at least so many m left to go. Where nobody lives it drives on for so many s. */
  ahead: [40, 75],
  looks: 0.5,
  least: 24,
  /** With none ahead for so many s it heads for one it knows of in view, and stops on its way there
   * at whichever comes ahead if it has more than so many m left. It goes somewhere else instead when
   * it finds no way there for so many s. */
  aims: 3,
  onTheWay: 110,
  noWay: 7,
  /** When the next one is farther off than this by road, m, it leaves, and comes in again nearer to
   * where it goes on. */
  far: 260,
  /** So near to a curb it is told of it stops there or nowhere, m. */
  there: 6,
  /** Nearer to where it has been, m, nobody has anything left to bring. */
  afresh: 30,
  nobody: 3,
  /** Neighbors come out once it has no more than this to go, m, one after another within so many s;
   * and in again if it still isn't there after so many. */
  near: 32,
  within: 7,
  late: 25,
  /** How many of them have something to bring, and at most. */
  share: 0.7,
  neighbors: 4,
  /** m/s: with a bag, over to the truck when it is their turn, and home again. */
  hurry: [1.9, 2.5],
  hand: 1.2,
  home: 1.2,
  /** How long it takes to put a bag down, and to throw it in after that, s. */
  puts: 1.1,
  throws: [1.6, 3],
  /** Below this zoom nobody sees one. */
  sacks: 17.5,
  /** Standing no further than this from where they were told to come, m, it stands so long at least
   * and at most, s, and then so long at most for its crew to get in. */
  off: 4.5,
  stands: [6, 28],
  boards: 7,
} as const;

/** Where things are, m: behind the rear of the truck, and to its right. */
const PLACE = {
  crew: { behind: 1.35, aside: 0.55 },
  /** Its rear corner by the curb, seen from the curb, and how far apart they wait along it. */
  corner: 0.7,
  apart: 0.95,
  /** From the curb to the middle of the truck. */
  hopper: 1.6,
  /** A bag on the ground, from whoever put it there toward the truck. */
  bag: 0.6,
} as const;
const HALF = VEHICLES[ROUND.craft].length / 2;
const PAINTS = [Paint.green, Paint.white, Paint.blue] as const;
const SALT = 0x67617262;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const over = ({ state }: OutingState) => state === 'over' || state === 'lost';

/** What a round needs of the world (life/simulate.ts `LifeWorld`). */
export type RoundWorld = {
  readonly service: Pick<
    ServiceVehicles,
    'send' | 'release' | 'bodyOf' | 'spotAhead' | 'wayLeft' | 'remove' | 'curbInView' | 'askAgain'
  >;
  readonly outings: Pick<Outings, 'send' | 'onward' | 'recall' | 'callOut'>;
};

/** Someone with a bag: when they come out, and whether it is, or was, their turn at the truck. */
type Neighbor = { from: Point; wait: number; how?: OutingState; served?: boolean; put?: boolean };
type Sack = { at: Point; seed: number; left: number };
/** The next stop, from when it is thought of until the truck drives on. */
type Stop = {
  spot: ServiceSpot;
  call: Call;
  /** The truck has been told to stop there. */
  told?: boolean;
  /** It isn't on its way as it is: the truck goes there from wherever it is. */
  aimed?: boolean;
  /** How long there has been no way to it, s. */
  noWay: number;
  neighbors?: Neighbor[] | undefined;
  /** How long they have been expecting it, s; and whether they no longer do. */
  expected: number;
  late?: boolean;
  /** It stands there. */
  stood?: boolean;
  crew: OutingState[];
  sacks: Sack[];
  /** The crew is at the back of the truck, and it is open. */
  ready?: boolean;
  /** How long the crew has been getting in again, s. */
  boarding?: number;
};
type Truck = {
  run: ServiceRun;
  /** Seconds until it looks again, and with no stop to go to, by now and when it last aimed at one. */
  wait: number;
  aimless: number;
  aimed: number;
  done?: boolean;
  /** It is a long way to the next one from here. */
  away?: boolean;
  /** A stop it comes by on its way to one farther on. */
  nearer?: Stop | undefined;
};

export class GarbageRound {
  private truck?: Truck | undefined;
  private stop?: Stop | undefined;
  /** The round under way, which the same truck goes on with if it was out of sight for a while: its
   * chances, how many stops are left, and where it has been. */
  private round?: { seed: number; stops: number; been: ServiceSpot['at'][] } | undefined;
  /** How often one has been sent, and seconds until the next time. */
  private sent = 0;
  private wait?: number;
  private open = false;

  constructor(
    private readonly config: NonNullable<RuntimeStreetWorks['collection']>,
    private readonly world: RoundWorld,
  ) {}

  step(dt: number, { today, minutes }: Pick<LifeEnv, 'today' | 'minutes'>, zoom = Infinity) {
    if (today === undefined || minutes === undefined) return this.clear();
    const { from, to } = this.config.hours;
    this.open = minutes >= from * 60 && minutes < to * 60;
    const { truck } = this;
    if (!truck) this.next(dt, today, zoom);
    else if (truck.run.over) this.gone(truck.run, truck.run.over);
    else if (truck.run.life) this.drive(truck, dt, today);
  }

  private between([least, most]: readonly [number, number], tag: number) {
    return least + (most - least) * sample(SALT, this.sent, tag);
  }

  /** It is out of sight. Unless its round is done, it goes on with it before long. */
  private gone({ made }: ServiceRun, over: NonNullable<ServiceRun['over']>) {
    const how = this.truck?.away ? 'lost' : over;
    this.skip();
    this.truck = undefined;
    if (how === 'done' || (this.round!.stops -= made) <= 0) this.round = undefined;
    this.wait = this.between(ROUND.again[this.round ? how : 'done'], 3);
  }

  /** Sends the next one, when it is time for that. */
  private next(dt: number, today: number, zoom: number) {
    this.wait ??= this.between(ROUND.first, 1);
    if (this.wait > 0) this.wait -= dt;
    if (!this.open || zoom < ROUND.zoom || this.wait > 0) return;
    const id = `garbage/${today}/${this.sent + 1}`;
    const { seed } = (this.round ??= this.start(hashString(id) >>> 0));
    // It comes in where it gets to somebody's door from, if there is one by a street in view.
    if (!this.stop && !this.aim()) {
      // It has been to all of them, or there is none here, though the visitor may move on.
      const all = this.round.been.length > 0;
      if (all) this.round = undefined;
      this.wait = this.between(ROUND.again[all ? 'done' : 'lost'], 3);
      return;
    }
    if (this.stop && !this.knock(this.stop)) return;
    this.sent++;
    const run = this.world.service.send({
      ...{ id, seed, craft: ROUND.craft },
      paint: PAINTS[Math.floor(sample(seed, 0, 1) * PAINTS.length)]!,
      next: (run) => this.where(run),
    });
    this.truck = { run, wait: 0, aimless: 0, aimed: 0 };
  }
  private start(seed: number) {
    const [least, most] = ROUND.stops;
    return { seed, stops: least + Math.floor(sample(seed, 0, 2) * (most - least + 1)), been: [] };
  }

  /** What the driver is told: on to the next stop once there is one. */
  private where(run: ServiceRun): ReturnType<Parameters<ServiceVehicles['send']>[0]['next']> {
    const { truck, stop, round } = this;
    if (!truck) return 'on';
    const over = !this.open || run.made >= round!.stops || truck.aimless > ROUND.patience;
    if (over || truck.away) {
      truck.done = true;
      if (over) truck.away = false;
      return 'done';
    }
    if (!stop?.call.doors?.length) return 'on';
    if (!stop.aimed && this.left(run, stop) < ROUND.least) {
      this.leave();
      return 'on';
    }
    stop.told = true;
    truck.aimless = truck.aimed = 0;
    const { at, hx, hy } = stop.spot;
    return { at, seconds: Infinity, within: ROUND.there, heading: [hx, hy] };
  }

  private drive(truck: Truck, dt: number, today: number) {
    const { run } = truck,
      { stop } = this,
      body = this.world.service.bodyOf(run);
    if (!body) return;
    if (run.standing !== undefined) {
      if (stop) this.stand(run, stop, body, run.standing, dt, today);
      // It was pulling over as its stop was given up.
      else this.world.service.release(run.id);
      return;
    }
    if (!stop?.told) truck.aimless += dt;
    if (!stop) {
      if (!truck.done) this.look(truck, dt);
    } else if (!stop.told) {
      if (stop.call.doors && !this.knock(stop) && !stop.aimed) truck.wait = ROUND.nobody;
    } else if (run.stop) {
      stop.noWay = this.world.service.wayLeft(run) === undefined ? stop.noWay + dt : 0;
      // Nobody else comes out once it is past the hours.
      if (stop.noWay > ROUND.noWay || !(this.open || stop.neighbors)) {
        this.skip();
        this.world.service.askAgain(run);
        return;
      }
      if (stop.aimed) this.passBy(truck, dt);
      if (this.stop === stop) this.expect(run, stop, dt, today);
    }
    // It couldn't stop there, or isn't coming any more.
    else this.skip();
  }

  /** Whether somebody lives by a stop, as far as is known by now. If nobody does, it isn't one. */
  private knock({ call: { doors } }: Stop): boolean {
    if (doors && !doors.length) this.skip();
    return !!doors?.length;
  }
  private stopAt(spot: ServiceSpot): Stop {
    const { x, y } = spot,
      back = HALF + PLACE.corner;
    const corner = { x: x - spot.hx * back, y: y - spot.hy * back };
    return {
      ...{ spot, call: this.world.outings.callOut(spot.life, corner) },
      ...{ noWay: 0, expected: 0, crew: [], sacks: [] },
    };
  }
  /** Heads for a curb in view that isn't on its way as it is, if there is one left. */
  private aim(truck?: Truck): boolean {
    const spot = this.world.service.curbInView(
      ROUND.craft,
      (spot) => this.beenAt(spot),
      truck?.run,
    );
    if (!spot || (truck && spot.ahead > ROUND.far)) {
      if (truck) truck.away = true;
      return false;
    }
    this.stop = { ...this.stopAt(spot), aimed: true };
    return true;
  }
  /** On its way to a stop far off it takes one that comes before that. */
  private passBy(truck: Truck, dt: number) {
    const { run, nearer } = truck,
      { service } = this.world;
    if (!nearer) {
      if ((truck.wait -= dt) > 0) return;
      truck.wait = ROUND.looks;
      if ((service.wayLeft(run) ?? 0) < ROUND.onTheWay) return;
      const spot = service.spotAhead(run, ...ROUND.ahead, (spot) => this.beenAt(spot));
      if (spot) truck.nearer = this.stopAt(spot);
      return;
    }
    const { doors } = nearer.call;
    if (!doors) return;
    truck.nearer = undefined;
    if (!doors.length) return void (truck.wait = ROUND.nobody);
    this.leave();
    this.stop = nearer;
    service.askAgain(run);
  }

  /** Those who live there come out as it comes near, but not to wait for one that is stuck. */
  private expect(run: ServiceRun, stop: Stop, dt: number, today: number) {
    if (!stop.late && (this.world.service.wayLeft(run) ?? Infinity) < ROUND.near)
      stop.neighbors ??= this.neighbors(stop, today);
    if (!stop.neighbors) return;
    this.comeOut(stop, dt);
    if ((stop.expected += dt) < ROUND.late) return;
    this.home(stop);
    stop.neighbors = undefined;
    stop.late = true;
  }

  /** How far it still is to a stop, m, as the crow flies: the truck may be in another tile yet. */
  private left(run: ServiceRun, { spot }: Stop): number {
    const { life } = spot,
      body = this.world.service.bodyOf(run);
    if (!body || !run.life) return Infinity;
    if (run.life === life) return dist(body, spot);
    const { perMeter: pm } = run.life;
    const place = tileToLngLat(run.life.tile, { x: body.x * pm, y: body.y * pm });
    const { x, y } = lngLatToTile(life.tile, ...place);
    return dist({ x: x / life.perMeter, y: y / life.perMeter }, spot);
  }

  private beenAt({ life, x, y }: ServiceSpot): boolean {
    return this.round!.been.some((at) => {
      const was = lngLatToTile(life.tile, ...at);
      const { perMeter } = life;
      return dist({ x: was.x / perMeter, y: was.y / perMeter }, { x, y }) < ROUND.afresh;
    });
  }

  /** Looks for the next curb with houses by it. */
  private look(truck: Truck, dt: number) {
    if ((truck.wait -= dt) > 0) return;
    truck.wait = ROUND.looks;
    const { service } = this.world;
    const spot = service.spotAhead(truck.run, ...ROUND.ahead, (spot) => this.beenAt(spot));
    if (spot) this.stop = this.stopAt(spot);
    else if (truck.aimless - truck.aimed > ROUND.aims) {
      truck.aimed = truck.aimless;
      this.aim(truck);
    }
  }

  /** Whose turn it is to bring something out today, by their doors. */
  private neighbors({ spot, call }: Stop, today: number): Neighbor[] {
    const { life } = spot,
      { perMeter } = life,
      seed = hashString(this.truck!.run.id) >>> 0;
    const wait = (i: number) => ROUND.within * sample(seed, this.truck!.run.made * 8 + i, 5);
    const some = call.doors!.filter(({ x, y }) => {
      const [lng, lat] = tileToLngLat(life.tile, { x: x * perMeter, y: y * perMeter });
      const door = hashString(`${lng.toFixed(5)}/${lat.toFixed(5)}`) >>> 0;
      return sample(door, today, 4) < ROUND.share;
    });
    return (some.length ? some : call.doors!.slice(0, 1))
      .slice(0, ROUND.neighbors)
      .map((from, i) => ({ from, wait: wait(i) }));
  }

  private comeOut({ spot, call, neighbors = [] }: Stop, dt: number) {
    const { outings } = this.world,
      { life, hx, hy } = spot,
      { at } = call;
    const truck = {
      x: spot.x - hx * HALF + hy * PLACE.hopper,
      y: spot.y - hy * HALF - hx * PLACE.hopper,
    };
    for (const [i, one] of neighbors.entries()) {
      if (one.how || (one.wait -= dt) > 0) continue;
      const seed = hashString(`${this.truck!.run.id}/${this.truck!.run.made}/${i}`) >>> 0;
      const back = i * PLACE.apart;
      const pace = ROUND.hurry[0] + (ROUND.hurry[1] - ROUND.hurry[0]) * sample(seed, i, 6);
      const bring = { facing: truck, bag: true } as const;
      const outing: Outing = {
        ...{ life, seed, from: one.from, pace: ROUND.home, who: 'neighbor', looks: [{}] },
        stops: [
          { ...bring, to: { x: at.x - hx * back, y: at.y - hy * back }, pace, stay: Infinity },
          { ...bring, to: at, pace: ROUND.hand, stay: ROUND.puts },
        ],
      };
      one.how = outings.send(outing);
    }
  }

  /** The crew gets down, takes one bag after another, and gets in again. */
  private stand(
    run: ServiceRun,
    stop: Stop,
    body: ServiceBody,
    standing: number,
    dt: number,
    today: number,
  ) {
    const { outings } = this.world,
      { crew, sacks, spot } = stop;
    if (!stop.stood) {
      // It had to stop somewhere else: nobody takes their bags that far.
      this.round!.been.push(spot.at);
      const across = body.hx * spot.hx + body.hy * spot.hy <= 0,
        [dx, dy] = [body.x - spot.x, body.y - spot.y];
      // Where cars are parked along the street it stands beside those.
      const along = Math.abs(dx * spot.hx + dy * spot.hy),
        beside = Math.abs(dy * spot.hx - dx * spot.hy) - PARKED.strip;
      if (run.life !== spot.life || across || Math.max(along, beside) > ROUND.off)
        return this.release(run);
      stop.stood = true;
    }
    // The ground here may be another tile's by now: then they have nobody to wait for.
    const here = run.life === stop.spot.life;
    if (here && !stop.boarding) {
      stop.neighbors ??= this.neighbors(stop, today);
      this.comeOut(stop, dt);
      if (!crew.length) crew.push(...this.getDown(run, body));
    }
    const ready = (stop.ready ||=
      crew.some(({ state }) => state === 'there') || standing > ROUND.stands[0]);
    // Open from when they get down until they are back on it.
    run.loading = (ready && stop.boarding === undefined) || !crew.every(over);
    const neighbors = stop.neighbors ?? [];
    for (const sack of [...sacks]) {
      if (ready) sack.left -= dt;
      if (sack.left <= 0) sacks.splice(sacks.indexOf(sack), 1);
    }
    for (const one of neighbors) {
      const { how } = one;
      if (!one.served || one.put || !how || how.bag || how.state === 'lost') continue;
      one.put = true;
      this.put(stop, body, how);
      for (const mate of crew) if (!mate.stop) outings.onward(mate);
    }
    const [least, most] = ROUND.stands;
    if (stop.boarding === undefined) {
      const busy = neighbors.some(
        ({ how, served }) => served && !over(how!) && how!.state !== 'home',
      );
      const waiting = neighbors.filter(({ how, served }) => !served && !(how && over(how)));
      const next =
        waiting.find(({ how }) => how?.state === 'there') ?? waiting.find(({ how }) => how);
      if (ready && next && !busy) {
        next.served = true;
        outings.onward(next.how!);
      }
      const done = here ? !waiting.length && !busy && !sacks.length : true;
      if (standing < least || (!done && standing < most)) return;
      // Whoever comes too late goes home with their bag.
      this.home(stop);
      for (const mate of crew) outings.recall(mate);
      stop.boarding = 0;
    }
    // Nor does it leave anyone behind whom the visitor holds.
    if (!crew.some(({ held }) => held)) stop.boarding += dt;
    if (crew.every(over) || stop.boarding >= ROUND.boards) this.release(run);
  }
  private release({ id }: ServiceRun) {
    this.world.service.release(id);
    this.leave();
  }

  /** Two of them, down from the back of the truck. */
  private getDown(run: ServiceRun, { x, y, hx, hy }: ServiceBody): OutingState[] {
    const at = (behind: number, aside: number): Point => ({
      x: x - hx * (HALF + behind) - hy * aside,
      y: y - hy * (HALF + behind) + hx * aside,
    });
    const { behind, aside } = PLACE.crew;
    return [-1, 1].map((side) => {
      const place = {
        ...{ to: at(behind, side * aside), facing: at(0, (side * aside) / 2) },
        ...{ pace: ROUND.home, stay: Infinity },
      };
      return this.world.outings.send({
        ...{ life: run.life!, seed: hashString(`${run.id}/${run.made}/crew/${side}`) >>> 0 },
        ...{ from: at(-0.3, side * aside), pace: ROUND.home, who: 'crew' },
        looks: [{ figure: 'adult', kind: 'crew', paint: Paint.orange }],
        label: 'Garbage collector (simulated)',
        // They have nothing to load until the first bag is there.
        stops: [place, { ...place, work: 'load' }],
      });
    });
  }

  /** A bag at the feet of whoever put it down, on the side of the truck. */
  private put(stop: Stop, { x, y, hx, hy }: ServiceBody, { x: px, y: py }: OutingState) {
    const rear = { x: x - hx * (HALF + 0.4), y: y - hy * (HALF + 0.4) },
      far = dist(rear, { x: px, y: py }) || 1,
      by = Math.min(PLACE.bag, far) / far;
    const seed = hashString(`${this.truck!.run.id}/${this.truck!.run.made}/sack/${px}`) >>> 0,
      [least, most] = ROUND.throws;
    stop.sacks.push({
      ...{ seed, at: { x: px + (rear.x - px) * by, y: py + (rear.y - py) * by } },
      left: least + (most - least) * sample(seed, 0, 7),
    });
  }

  /** Those who still have their bag take it home. */
  private home({ neighbors = [] }: Stop) {
    for (const { how, put } of neighbors) if (how && !put) this.world.outings.recall(how);
  }
  /** Nothing comes of that stop, now or later. */
  private skip() {
    if (this.stop) this.round!.been.push(this.stop.spot.at);
    this.leave();
  }
  /** Nothing comes of that stop any more, or it is over. */
  private leave() {
    const { stop, truck } = this;
    if (truck) truck.run.loading = false;
    if (truck) truck.nearer = undefined;
    if (!stop) return;
    this.stop = undefined;
    this.home(stop);
    for (const mate of stop.crew) this.world.outings.recall(mate);
  }

  /**
   * The bags that lie by the truck, once they are large enough to be drawn; everyone else is there
   * like anyone in the street.
   */
  show(admitted: VisibleAgent[], zoom: number) {
    const { stop } = this;
    if (!stop || zoom < ROUND.sacks) return;
    const { tile, perMeter } = stop.spot.life;
    for (const { at, seed } of stop.sacks) {
      const [lng, lat] = tileToLngLat(tile, { x: at.x * perMeter, y: at.y * perMeter });
      admitted.push({
        ...{ kind: 'person', lng, lat, ahead: [lng, lat], flap: 0, prop: 'works' },
        works: { kind: 'sack', length: 0.6, width: 0.5 },
        fieldLabel: 'Garbage bag (simulated)',
        drawSeed: drawSeedOf(seed, 0),
      });
    }
  }

  clear() {
    this.leave();
    if (this.truck) this.world.service.remove(this.truck.run.id);
    this.truck = this.round = this.wait = undefined;
  }
}
