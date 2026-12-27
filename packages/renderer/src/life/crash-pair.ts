/**
 * Two of those who drive about nearby come to where a visitor wants an accident (life/crash-called.ts):
 * a car that stops there in its lane, and whoever comes right behind it and brakes too late. Both are
 * in the traffic all the while, only that the first one stops where nobody else would (`paces`), and
 * the other one drives up to its bumper instead of keeping its distance (`rams`). Where nobody is
 * around they come in from outside the view.
 */
import { tileToLngLat } from '../raster/tile-space';
import { CrashStreet } from './crash-street';
import { Car } from './crash-actors';
import { Emerging, GATES, newCar } from './crash-gates';
import { besideStreet, type CrashPlace, type PlacesWorld, type Way } from './crash-places';
import type { SceneWorld } from './crash-scene';
import { approach } from './motion';
import type { PedestrianView } from './pedestrians';
import { hashString, sample } from './random';
import type { ServiceRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

export const PAIR = {
  /** From so far away they may come, m, as the crow flies; and by a way that counts so much at most. */
  near: 260,
  way: 420,
  /** So many ways are looked for in a step, and so many vehicles are asked at all. */
  asks: 2,
  most: 10,
  /** So far behind the first one the other one has to come at least, m. */
  behind: 7,
  /** How fast they come, m/s, and how fast the first of them rolls on where nobody can bump into it yet. */
  pace: 8,
  rolls: 4.5,
  /** How gently the first one stops there, m/s². */
  brakes: 2.2,
  /** Whoever is so near behind it, m, and at least so fast, m/s, does not brake in time. */
  sees: 32,
  fast: 2.6,
  /** Whoever stands behind it and isn't: it goes on so far, m, for them to pick up speed, but no farther than so. */
  again: 13,
  farthest: 40,
  stands: 1.2,
  /** Side by side in their lane they are no farther apart than this, m. */
  lane: 0.9,
  /** They touch where so much is left between them, m; and there one still drives so fast, m/s. */
  touch: 0.32,
  /** Or so much along a street that bends there: their corners touch first, and it stops dead. */
  nearly: 1.6,
  hits: 3.2,
  /** How hard the one behind brakes at last, m/s². */
  skids: 6,
  /** One that can't get into its lane for so long, s, isn't one of them. */
  keeps: 4,
  /** The other one has so much farther to go to its lane than the first one, m, or waits. */
  later: 4,
  /**
   * After so long, s, another two come out of the same garages, so many times in all; or else another
   * two of those who drive about are asked. And after so long none come at all.
   */
  tries: [26, 45],
  goes: 3,
  within: 110,
  /** Where there are no garages it waits longer for two to come along. */
  waits: 240,
} as const;
/** Where one is before it has a place. */
const HERE = { along: 0, right: 0, turn: 0 };
/** Who can bump into it: whoever nobody has to worry about. */
const REARS: ReadonlySet<CraftType> = new Set(['car', 'jeepney', 'tricycle', 'truck', 'bus']);

export type PairWorld = {
  readonly tiles: ReadonlyMap<string, TileLife>;
  readonly service: Pick<ServiceVehicles, 'send' | 'cancel' | 'wayFor'>;
  owns(life: TileLife, p: { x: number; y: number }): boolean;
  /** One that anyone could see, and that is up to nothing but driving along. */
  free(life: TileLife, m: Mover): boolean;
  /** Puts one into the traffic on a line, so many m along it; whether there is room. */
  handBack: SceneWorld['handBack'];
  clear: PlacesWorld['clear'];
};
/** How fast somebody may drive just now, m/s; and who runs into whom. */
export type Hold = { paces: Map<Mover, number>; rams: Map<Mover, Mover> };
export type Bumped = {
  street: CrashStreet;
  lead: Mover;
  rear: Mover;
  /** The first of them goes where it is told to from now on. */
  run: ServiceRun;
  duty: Duty;
  /** Over how much of the street the one behind leaves its marks, m. */
  skid: number;
};

/** What somebody is told when they ask where to go next (`ServiceOrder.next`). */
export type Duty = { next: ServiceStop | 'on' | 'done' };

type Asked = { life: TileLife; mover: Mover; way: Way; cost: number };

export class CrashPair {
  time = 0;
  lead?: ServiceRun;
  rear?: ServiceRun;
  private readonly ways: readonly Way[];
  private way: Way;
  street: CrashStreet;
  /** How far past the place the first one is to stop, m. */
  private on = 0;
  private asking?: Generator<void, readonly Asked[], void> | undefined;
  private since = 0;
  private tries = 0;
  private stuck = 0;
  private duty: Duty = { next: 'on' };
  private rammed?: { m: Mover; from: number } | undefined;

  constructor(
    private readonly world: PairWorld,
    private readonly hold: Hold,
    private readonly id: string,
    /** The street there, with its garages, and the other way along it, if that will do as well. */
    { gates, other, ...way }: CrashPlace,
    private readonly seed: number,
  ) {
    this.ways = other ? [way, other] : [way];
    this.way = way;
    this.street = new CrashStreet(way.place);
    this.garages = gates;
    this.begins();
  }

  /** Those who are on their way out of a garage. */
  get cars(): readonly Car[] {
    return this.gates.map(({ out }) => out.car);
  }
  private kept = 0;
  /** Who came out second, and drives on as fast as it has to. */
  private second?: Mover | undefined;
  private gates: { name: 'lead' | 'rear'; out: Emerging }[] = [];
  /** Where they come out of, for another go. */
  private readonly garages: CrashPlace['gates'];
  private begins() {
    if (this.garages && this.tries < PAIR.goes) this.comeOut(this.garages);
    else this.asking = this.asks();
  }
  /** They stand in two garages beside the street, and come out one after the other. */
  private comeOut({ lead, rear }: NonNullable<CrashPlace['gates']>) {
    const lane = this.street.lane('car', 0),
      car = (name: 'lead' | 'rear') =>
        new Car(newCar(this.way.place, hashString(`${this.id}/${name}/${this.tries}`)), HERE);
    this.gates = [
      { name: 'lead', out: new Emerging(car('lead'), lead, lane) },
      { name: 'rear', out: new Emerging(car('rear'), rear, lane, PAIR.pace) },
    ];
  }
  private comesOut(dt: number, people: PedestrianView) {
    const { street, world, hold } = this,
      { life, line, dir, at } = street.place;
    this.gates = this.gates.filter((one) => {
      const { out, name } = one;
      // Never before the one that is to be in front of it.
      const first = name === 'rear' && this.gates.find((other) => other.name === 'lead')?.out;
      if (first && out.left < first.left + PAIR.later) return true;
      if (!out.step(dt, () => this.free(out), street, people)) return true;
      const { mover } = out.car;
      if (!world.handBack(life, mover, line, dir, at + out.lane, out.speed)) {
        // It waits for room, but not for ever: somebody else comes along behind the first one then.
        if ((this.kept += dt) < PAIR.keeps) return true;
        if (name === 'rear') this.rear = this.send('rear', this.tries);
        return false;
      }
      if (name === 'lead') this.lead = this.send('lead', this.tries, { life, mover });
      else {
        this.second = mover;
        hold.paces.set(mover, PAIR.pace);
      }
      return false;
    });
  }
  /** Whether nobody comes along who would have to brake for it. */
  private free(out: Emerging): boolean {
    const { street } = this,
      { life } = street.place;
    const { clear, across } = GATES,
      lane = out.lane;
    return life.movers.every((m) => {
      if (m.kind !== 'vehicle' || !m.vehicle) return true;
      const along = street.along(m);
      if (along !== undefined) return along > lane + 3 || along < lane - clear;
      const other = street.along(m, -1);
      return other === undefined || -other > lane + across || -other < lane - 12;
    });
  }

  /** What they do in the next `dt` s, past those on foot: nothing yet, they have bumped, or nobody ever comes. */
  step(dt: number, people: (life: TileLife) => PedestrianView): Bumped | 'none' | undefined {
    this.time += dt;
    // None vanishes from before somebody who doesn't let it out.
    if (!this.gates.some(({ out }) => out.waits)) this.since += dt;
    if (this.time > (this.garages ? PAIR.within : PAIR.waits)) return 'none';
    if (this.gates.length) this.comesOut(dt, people(this.street.place.life));
    if (this.asking) {
      const { done, value } = this.asking.next();
      if (!done) return;
      this.asking = undefined;
      this.cast(value);
    }
    if (this.over(this.lead) || this.since > PAIR.tries[this.garages ? 0 : 1]) {
      this.clear();
      this.tries++;
      this.begins();
      this.since = 0;
      return;
    }
    return this.drives();
  }
  private over(run?: ServiceRun) {
    return !!run?.over;
  }
  /** Whoever was to come second and didn't drives on. */
  parts(rear: Mover) {
    const { rear: run, second } = this;
    if (run && run.mover !== rear) this.world.service.cancel(run.id);
    if (second && second !== rear) this.hold.paces.delete(second);
  }
  /** Whoever was about to run into it doesn't any more. */
  private letsGo() {
    if (this.rammed) this.hold.rams.delete(this.rammed.m);
  }
  /** Nobody is held any more. */
  clear() {
    for (const run of [this.lead, this.rear]) if (run) this.world.service.cancel(run.id);
    if (this.lead?.mover) this.hold.paces.delete(this.lead.mover);
    if (this.second) this.hold.paces.delete(this.second);
    this.letsGo();
    delete this.second;
    delete this.lead;
    delete this.rear;
    this.gates = [];
    this.on = this.stuck = this.kept = 0;
  }

  /** How long the way there is of those who drive about, a few in every step; the nearest first. */
  private *asks(): Generator<void, readonly Asked[], void> {
    const { world, ways } = this,
      found: Asked[] = [],
      { place } = ways[0]!,
      { life: own } = place;
    const middle = new CrashStreet(place).pose({ along: 0, right: 0, turn: 0 }),
      east = 111_320 * Math.cos((middle.lat * Math.PI) / 180);
    const all = [...world.tiles.values()].flatMap((life) =>
      life.movers.flatMap((mover) => {
        if (mover.kind !== 'vehicle' || !REARS.has(mover.vehicle!) || mover.service) return [];
        const { x, y } = life.pose(mover),
          [lng, lat] = tileToLngLat(life.tile, { x, y }),
          far = Math.hypot((lng - middle.lng) * east, (lat - middle.lat) * 111_320);
        return far < PAIR.near && world.free(life, mover) ? [{ life, mover, far }] : [];
      }),
    );
    all.sort((a, b) => a.far - b.far);
    // As many cars as others, as one of them has to be a car.
    const cars = all.filter(({ mover }) => mover.vehicle === 'car').slice(0, PAIR.most),
      others = all.filter(({ mover }) => mover.vehicle !== 'car').slice(0, PAIR.most / 2);
    let asked = 0;
    for (const { life, mover } of [...cars, ...others])
      for (const way of ways) {
        if (![...world.tiles.values()].includes(own)) return [];
        if (++asked % PAIR.asks === 0) yield;
        if (!life.movers.includes(mover) || !world.free(life, mover)) break;
        const cost = world.service.wayFor(life, mover, way.stop);
        if (cost !== undefined && cost < PAIR.way) found.push({ life, mover, way, cost });
      }
    return found;
  }
  /** The two who are there first, one behind the other; whoever is missing comes in from outside. */
  private cast(found: readonly Asked[]) {
    const { ways, world, seed } = this,
      k = this.tries++;
    let best: { lead?: Asked; rear?: Asked; cost: number; way: Way } | undefined;
    for (const way of ways) {
      const here = found.filter((one) => one.way === way && world.free(one.life, one.mover));
      for (const lead of here) {
        if (lead.mover.vehicle !== 'car' || lead.cost < PAIR.behind) continue;
        const rear = here
          .filter(({ cost, mover }) => mover !== lead.mover && cost > lead.cost + PAIR.behind)
          .sort((a, b) => a.cost - b.cost)[0];
        // One that comes from outside takes about as long as the longest way.
        const cost = rear?.cost ?? PAIR.way;
        if (!best || cost < best.cost) best = { lead, ...(rear && { rear }), cost, way };
      }
    }
    this.way = best?.way ?? ways[Math.floor(sample(seed, k, 3) * ways.length)]!;
    this.street = new CrashStreet(this.way.place);
    this.lead = this.send('lead', k, best?.lead);
    this.rear = this.send('rear', k, best?.rear, !best?.lead);
  }
  private send(
    name: 'lead' | 'rear',
    k: number,
    from?: { life: TileLife; mover: Mover },
    behind = false,
  ): ServiceRun {
    const id = `${this.id}/${name}/${k}`,
      own = hashString(id),
      { paints } = VEHICLES.car,
      { stop } = this.way,
      duty: Duty = { next: stop };
    if (name === 'lead') this.duty = duty;
    const run = this.world.service.send(
      {
        ...{ id, craft: 'car' as const, seed: own, soon: true, party: this.id },
        paint: paints[Math.floor(sample(own, 0, 1) * paints.length)]!,
        // Once it has been there it goes on for a while, or stands where it was bumped into.
        next: ({ made }) => (made && duty.next === stop ? 'on' : duty.next),
        ...(behind && { behind: `${this.id}/lead/${k}` }),
      },
      from,
    );
    run.pace = PAIR.pace;
    return run;
  }

  /** How far they are, once they are on that street. */
  private drives(): Bumped | undefined {
    const { lead: run, street, hold } = this,
      lead = run?.mover;
    if (!run || !lead) return;
    const { life } = street.place,
      { perMeter: pm } = life;
    const along = run.life === life ? street.along(lead) : undefined;
    if (along === undefined) return;
    const half = VEHICLES[lead.vehicle!].length / 2,
      tail = along - half;
    // Its rear bumper is where they are to meet.
    const left = this.on + half - along;
    hold.paces.set(lead, Math.min(PAIR.pace, approach(left, 0, PAIR.brakes)));
    const next = this.next(lead, along);
    if (!next) return void this.letsGo();
    const { m, gap } = next,
      v = (m.v ?? 0) / pm;
    // Whoever came for this drives up to it, and isn't held any more from here on.
    if (hold.rams.get(m) === lead) {
      if (gap <= PAIR.touch || (v <= 0.8 && gap <= PAIR.nearly)) return this.bumped(lead, m, tail);
      if (v > 0.8 || gap > PAIR.sees) return;
      // It was held up after all.
      this.letsGo();
    }
    // Neither before the first one stands there, or nearly, nor from a standstill.
    if (REARS.has(m.vehicle!) && gap < PAIR.sees && left < 12 && v >= PAIR.fast) {
      this.letsGo();
      hold.rams.set(m, lead);
      this.rammed = { m, from: tail - gap };
      return;
    }
    this.stuck = v < 0.5 && gap < 12 && left < 1 ? this.stuck + 1 : 0;
    // It rolls on a little, and those behind it follow.
    if (this.stuck > 10 && this.on < PAIR.farthest && this.fitsAt(this.on + PAIR.again)) {
      this.on += PAIR.again;
      this.stuck = 0;
    }
    return;
  }
  /** Whether it can still be towed so much farther along, if it can be here. */
  private fitsAt(on: number): boolean {
    const { street, world } = this,
      at = (by: number) => new CrashStreet({ ...street.place, at: street.place.at + by });
    return !!besideStreet(at(on), world.clear) || !besideStreet(at(this.on), world.clear);
  }
  /** Whoever is right behind the first one in its lane, and how far, m. */
  private next(lead: Mover, along: number): { m: Mover; gap: number } | undefined {
    const { street } = this,
      { life } = street.place,
      side = street.of(life.pose(lead)).right;
    let found: { m: Mover; gap: number } | undefined;
    for (const m of life.movers) {
      if (m === lead || m.kind !== 'vehicle' || !m.vehicle || m.offRoad) continue;
      const there = street.along(m);
      if (there === undefined || there >= along || there < along - PAIR.sees - 12) continue;
      if (Math.abs(street.of(life.pose(m)).right - side) > PAIR.lane) continue;
      const gap = along - there - (VEHICLES[m.vehicle].length + VEHICLES[lead.vehicle!].length) / 2;
      if (!found || gap < found.gap) found = { m, gap };
    }
    return found;
  }
  /** They stand where they met, and that is the middle of all that follows. */
  private bumped(lead: Mover, rear: Mover, tail: number): Bumped {
    const { hold, street, rammed } = this,
      { place } = street;
    this.letsGo();
    hold.paces.set(lead, 0);
    hold.paces.set(rear, 0);
    const from = Math.max(rammed?.from ?? tail, tail - 9);
    return {
      street: new CrashStreet({ ...place, at: place.at + tail }),
      ...{ lead, rear, skid: tail - from, run: this.lead!, duty: this.duty },
    };
  }
}

/** How fast one drives up to the other whose bumper is so far away, m: it brakes, but too late. */
export const rams = (gap: number) =>
  Math.sqrt(PAIR.hits ** 2 + 2 * PAIR.skids * Math.max(0, gap - PAIR.touch));
