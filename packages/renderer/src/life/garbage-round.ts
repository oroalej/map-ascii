/**
 * The garbage round (SPEC.md §4 "Street works"): in the city's collection hours a truck comes by,
 * stops every few houses, and the neighbors hurry out with their bags. The crew that rides along
 * gets down and throws them in; then the truck drives on to the next few doors. How it gets through
 * the traffic is up to life/service-vehicles.ts, and how people get about to life/outings.ts.
 */
import { lngLatToTile, tileToLngLat, type RuntimeStreetWorks } from '@atlas/shared';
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
  /** How many stops one makes, and for how long it looks for the next, s. */
  stops: [6, 10],
  patience: 120,
  /** When the first one comes, s, and the next: when one is done, or was left behind. */
  first: [2, 8],
  again: { done: [90, 180], lost: [4, 12], 'no-way': [20, 40] },
  /** It looks for a curb with houses by it so far ahead, m, every so many s, and stops where it has
   * at least so many m left to go. Where nobody lives it drives on for so many s. */
  ahead: [40, 75],
  looks: 0.5,
  least: 24,
  nobody: 3,
  /** Neighbors come out once it is this near, m, one after another within so many s. */
  near: 32,
  within: 7,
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
  /** It stands so long at least and at most, s, and then so long at most for its crew to get in. */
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
    'send' | 'cancel' | 'release' | 'bodyOf' | 'spotAhead' | 'remove'
  >;
  readonly outings: Pick<Outings, 'send' | 'onward' | 'recall' | 'callOut' | 'room'>;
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
  neighbors?: Neighbor[];
  crew: OutingState[];
  sacks: Sack[];
  /** The crew is at the back of the truck, and it is open. */
  ready?: boolean;
  /** How long the crew has been getting in again, s. */
  boarding?: number;
};
type Truck = { run: ServiceRun; seed: number; stops: number; idle: number; wait: number };

export class GarbageRound {
  private truck?: Truck | undefined;
  private stop?: Stop | undefined;
  /** How many there have been, and seconds until the next. */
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
    else if (truck.run.over) {
      this.leave();
      this.truck = undefined;
      this.wait = this.between(ROUND.again[truck.run.over], 3);
    } else if (truck.run.life) this.drive(truck, dt, today);
  }

  private between([least, most]: readonly [number, number], tag: number) {
    return least + (most - least) * sample(SALT, this.sent, tag);
  }

  /** Sends the next one, when it is time for that. */
  private next(dt: number, today: number, zoom: number) {
    this.wait ??= this.between(ROUND.first, 1);
    if (this.wait > 0) this.wait -= dt;
    if (!this.open || zoom < ROUND.zoom || this.wait > 0) return;
    const id = `garbage/${today}/${++this.sent}`,
      seed = hashString(id) >>> 0;
    const run = this.world.service.send({
      ...{ id, seed, craft: ROUND.craft },
      paint: PAINTS[Math.floor(sample(seed, 0, 1) * PAINTS.length)]!,
      next: (run) => this.where(run),
    });
    const [least, most] = ROUND.stops;
    const stops = least + Math.floor(sample(seed, 0, 2) * (most - least + 1));
    this.truck = { run, seed, stops, idle: 0, wait: 0 };
  }

  /** What the driver is told: on to the next stop once there is one. */
  private where(run: ServiceRun): ReturnType<Parameters<ServiceVehicles['send']>[0]['next']> {
    const { truck, stop } = this;
    if (!truck || !this.open || run.made >= truck.stops || truck.idle > ROUND.patience)
      return 'done';
    // It couldn't stop where it was told to.
    if (stop?.told) this.leave();
    if (!this.stop?.call.doors?.length) return 'on';
    if (this.left(run, stop!) < ROUND.least) {
      this.leave();
      return 'on';
    }
    stop!.told = true;
    return { at: stop!.spot.at, seconds: Infinity };
  }

  private drive(truck: Truck, dt: number, today: number) {
    const { run } = truck,
      { stop } = this,
      body = this.world.service.bodyOf(run);
    if (!body) return;
    if (run.standing !== undefined && stop) {
      truck.idle = 0;
      this.stand(truck, stop, body, run.standing, dt);
      return;
    }
    truck.idle += dt;
    if (!stop) this.look(truck, dt);
    else if (!stop.told) {
      if (stop.call.doors?.length !== 0) return;
      this.stop = undefined;
      truck.wait = ROUND.nobody;
    } else {
      if (this.left(run, stop) < ROUND.near)
        stop.neighbors ??= this.neighbors(stop, truck.seed, today);
      this.comeOut(stop, dt);
    }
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

  /** Looks for the next curb with houses by it. */
  private look(truck: Truck, dt: number) {
    if ((truck.wait -= dt) > 0) return;
    truck.wait = ROUND.looks;
    const { service, outings } = this.world;
    const spot = service.spotAhead(truck.run, ...ROUND.ahead);
    if (!spot) return;
    const { x, y } = spot,
      back = HALF + PLACE.corner;
    const corner = { x: x - spot.hx * back, y: y - spot.hy * back };
    const call = outings.callOut(spot.life, corner);
    this.stop = { spot, call, crew: [], sacks: [] };
  }

  /** Whose turn it is to bring something out today, by their doors. */
  private neighbors({ spot, call }: Stop, seed: number, today: number): Neighbor[] {
    const { life } = spot,
      { perMeter } = life;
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
  private stand(truck: Truck, stop: Stop, body: ServiceBody, standing: number, dt: number) {
    const { outings, service } = this.world,
      { run } = truck,
      { crew, sacks } = stop;
    // The ground here may be another tile's by now: then they have nobody to wait for.
    const here = run.life === stop.spot.life;
    if (here && !stop.boarding) {
      stop.neighbors ??= [];
      this.comeOut(stop, dt);
      if (!crew.length) crew.push(...this.getDown(truck, body));
    }
    const ready = (stop.ready ||=
      crew.some(({ state }) => state === 'there') || standing > ROUND.stands[0]);
    run.loading = ready && stop.boarding === undefined;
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
    stop.boarding += dt;
    if (!crew.every(over) && stop.boarding < ROUND.boards) return;
    service.release(run.id);
    this.leave();
  }

  /** Two of them, down from the back of the truck. */
  private getDown({ run }: Truck, { x, y, hx, hy }: ServiceBody): OutingState[] {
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
  /** Nothing comes of that stop any more, or it is over. */
  private leave() {
    const { stop, truck } = this;
    if (truck) truck.run.loading = false;
    if (!stop) return;
    this.stop = undefined;
    this.home(stop);
    for (const mate of stop.crew) this.world.outings.recall(mate);
  }

  /** The bags that lie by the truck; everyone else is there like anyone in the street. */
  show(admitted: VisibleAgent[], maxAgents: number) {
    const { stop } = this;
    if (!stop) return;
    const { tile, perMeter } = stop.spot.life;
    for (const { at, seed } of stop.sacks) {
      if (admitted.length >= maxAgents) return;
      const [lng, lat] = tileToLngLat(tile, { x: at.x * perMeter, y: at.y * perMeter });
      admitted.push({
        ...{ kind: 'person', lng, lat, ahead: [lng, lat], flap: 0, prop: 'works' },
        works: { kind: 'sack', length: 0.6, width: 0.5 },
        drawSeed: drawSeedOf(seed, 0),
      });
    }
  }

  clear() {
    this.leave();
    if (this.truck) this.world.service.remove(this.truck.run.id);
    this.truck = this.wait = undefined;
  }
}
