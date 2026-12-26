/**
 * Where trucks are unloaded behind a store or before a warehouse (SPEC.md §4 "Loading yards"): one
 * comes in off the street, backs into a bay, forklifts take what it brings in under the roof, or
 * bring out what it leaves with, and it drives off again. On the streets it is a service vehicle (life/service-vehicles.ts). All of it is
 * made up, and nothing says whose it is. Only in today's city, and only near the view.
 */
import { bandVisibility, type DialogueWork, type EmojiMood, type LoadingYard } from '@atlas/shared';
import type { Pose } from '../../fields/way';
import { Bubbles, type Talk } from '../bubbles';
import { LIFE_ZOOM } from '../config';
import { approach, blocks, boxOf, farFrom, GATE, inReach, laneAt, leaving, METERS_PER_DEGREE, passing, rejoins, roomAt, turnsOff, type YardWorld } from '../gate'; // prettier-ignore
import type { LngLatBounds } from '../procession';
import { drawSeedOf, hashString, sample } from '../random';
import type { DrivingRun, ServiceRun } from '../service-vehicles';
import type { LifeEnv, VisibleAgent } from '../simulate';
import type { TapReply } from '../tap';
import { Paint, VEHICLES } from '../vehicles';
import { Forklift } from './forklift';
import { Lorry, LORRY } from './lorry';
import { Plan, type Bay } from './plan';

export const DOCKS = {
  ...GATE,
  /** The yard is at work from so far out of view on, m, and all of it is over after so long, s. */
  near: 60,
  gone: 12,
  /** Zoomed out further than this no truck is sent. */
  zoom: 16,
  /** How many of its bays have a truck as one comes there, by day and by night, 0-1. */
  taken: [0.8, 0.5],
  /** The same before a factory, whose own trucks stand there in a line. */
  lined: 0.95,
  /** So many pallets each brings, and so long after one was sent the next one is, s. */
  pallets: [4, 9],
  every: [20, 55],
  /** Where a street runs along the wall a forklift goes over it while nobody drives nearer than this, m. */
  crosses: 20,
  /** One says or shows something as often as this, 0-1. */
  says: 0.6,
  dust: 0.5,
} as const;
const LABELS = (loads?: true) => {
  const done = loads ? 'loaded' : 'unloaded';
  return {
    in: `coming to be ${done}`,
    backs: `backing up to be ${done}`,
    stands: `being ${done}`,
    idle: `waiting to be ${done}`,
    done: loads ? done : 'empty',
    starts: 'starting its engine',
    waits: 'waiting to leave',
    out: 'leaving',
    gone: 'leaving',
  };
};
const NAMES = { container: 'Container truck', truck: 'Delivery truck' } as const;

/** One on the streets, on its way there or off again. */
type Trip = { id: string; paint: number; run: ServiceRun; bay?: Bay | undefined };

export class DocksWork {
  private readonly plan: Plan;
  private readonly box: LngLatBounds;
  private readonly seed: number;
  private readonly bubbles: Bubbles;
  private readonly labels: ReturnType<typeof LABELS>;
  private near = false;
  /** Whether somebody of it is in the way of the traffic. */
  private blocking = false;
  private time = 0;
  private gone = 0;
  private sent = 0;
  private wait = 0;
  private joining = 0;
  private tried = 0;
  private trips: Trip[] = [];
  private lorries: Lorry[] = [];
  private forklifts: Forklift[] = [];
  /** Those that have a street between them and their truck. */
  private crossing = new Set<Forklift>();

  constructor(
    private readonly yard: LoadingYard,
    private readonly world: YardWorld,
  ) {
    this.plan = new Plan(yard);
    this.seed = hashString(`docks/${yard.id}`) >>> 0;
    this.bubbles = new Bubbles(`docks/${yard.id}`);
    this.labels = LABELS(yard.loads);
    this.box = boxOf([yard.row.from, yard.row.to, ...(yard.bare ?? [])]);
  }

  step(
    dt: number,
    { today, minutes, windPreset }: Pick<LifeEnv, 'today' | 'minutes' | 'windPreset'>,
    zoom = Infinity,
  ) {
    if (today === undefined || minutes === undefined) return this.clear();
    this.time += dt;
    const near = inReach(this.world.view(), this.box, DOCKS.near);
    this.gone = near ? 0 : this.gone + dt;
    const [from, to] = this.yard.hours;
    const works = minutes >= from * 60 && minutes < to * 60 && windPreset !== 'storm';
    if (near && !this.near) this.opens(works);
    else if (!near && this.near && this.gone > DOCKS.gone) this.shut();
    this.trips = this.trips.filter(({ run }) => !run.over);
    if (!this.near) return;
    if (works && zoom >= DOCKS.zoom) this.sends(dt);
    for (const trip of [...this.trips]) this.comes(trip);
    this.unloads(dt, works);
    this.drives(dt);
    this.blocks();
  }
  private roll(tag: number, [least, most]: readonly [number, number] = [0, 1]) {
    return least + (most - least) * sample(this.seed, this.sent, tag);
  }
  private pallets() {
    return Math.round(this.roll(3, DOCKS.pallets));
  }
  private paint() {
    const { craft, paint } = this.yard,
      { paints } = VEHICLES[craft];
    return paint ? Paint[paint] : paints[Math.floor(this.roll(4) * paints.length)]!;
  }
  /** As one comes there they are at it: some bays are taken, and what stands there is half done. */
  private opens(works: boolean) {
    const { plan, yard, seed } = this;
    this.near = true;
    const share = yard.loads ? DOCKS.lined : DOCKS.taken[works ? 0 : 1];
    // One bay at least is taken, and one is free for the next truck.
    const { length } = plan.bays,
      first = Math.floor(this.roll(5) * length),
      free = (first + 1 + Math.floor(this.roll(11) * (length - 1))) % length;
    for (const bay of plan.bays) {
      this.sent++;
      if (bay.at !== first && (bay.at === free || this.roll(6) > share)) continue;
      const left = Math.ceil(this.pallets() * (0.3 + 0.7 * this.roll(7)));
      const id = `${seed}/${this.sent}`,
        paint = this.paint();
      this.lorries.push(new Lorry(id, paint, plan, bay, left, this.driver(id, paint)));
    }
    this.forklifts = Array.from({ length: yard.forklifts }, (_, i) => new Forklift(plan, seed + i));
    this.wait = this.roll(8, [2, 12]);
  }

  // On the streets ----------------------------------------------------------------------------

  /** The next truck, once there is a bay for it that nobody has. */
  private sends(dt: number) {
    if ((this.wait -= dt) > 0) return;
    this.wait = this.roll(9, DOCKS.every);
    const bay = !this.trips.some(({ bay }) => bay) && this.freeBay();
    if (!bay) return;
    this.sent++;
    const { world, plan, yard } = this,
      id = `docks/${this.seed}/${this.sent}`,
      paint = this.paint();
    const trip: Trip = {
      ...{ id, paint, bay },
      run: world.service.send({
        ...{ id, paint, craft: yard.craft, seed: hashString(id) >>> 0 },
        next: ({ made }) => (made || !this.near ? 'done' : { ...passing(world, plan.lngLat(plan.in.at), plan.in.way), leaves: true }), // prettier-ignore
      }),
    };
    this.trips.push(trip);
  }
  private freeBay(): Bay | undefined {
    const taken = new Set(this.lorries.map(({ bay }) => bay));
    const free = this.plan.bays.filter((bay) => !taken.has(bay));
    return free[Math.floor(this.roll(10) * free.length)];
  }
  /** One that gets there turns off the street once there is room. */
  private comes(trip: Trip) {
    const { bay, run } = trip,
      { world, plan } = this;
    if (!run.life || !run.mover) return;
    if (this.yard.craft === 'truck')
      run.mover.hauls = !bay === !!this.yard.loads ? 'crates' : 'nothing';
    if (!bay) return;
    run.pace = GATE.pace;
    const there = approach(world, plan, run as DrivingRun);
    const from = there && turnsOff(world, plan, run as DrivingRun, there, !this.moving);
    if (!from) return;
    this.trips = this.trips.filter((one) => one !== trip);
    this.lorries.push(new Lorry(trip.id, trip.paint, plan, bay, this.pallets(), run.mover, from));
  }
  /** The traffic waits as one of them turns there, or a forklift goes over a street. */
  private blocks() {
    const { length: long, width: wide } = VEHICLES[this.yard.craft],
      { lorries, plan, world } = this;
    const turning = lorries.filter(({ part }) => part !== 'stands' && part !== 'starts' && part !== 'waits'); // prettier-ignore
    const { length, width } = VEHICLES.forklift;
    const there = [
      ...turning.map(({ pose }) => ({ pose, long, wide })),
      // The street is held where it goes over, until it is in again.
      ...this.forklifts.flatMap((one) => {
        if (one.part === 'inside' || !this.crossing.has(one)) return [];
        const pose = { at: plan.between(one.bay), way: one.bay.pose.way };
        return [{ pose, long: 2 * length, wide: width }];
      }),
    ];
    if (!there.length && !this.blocking) return;
    this.blocking = !!there.length;
    blocks(world, this, plan, there);
  }
  private get moving() {
    return this.lorries.some(({ moves }) => moves);
  }

  /** One that stands in the yard, as it is on the streets later; none where they aren't there yet. */
  private driver(id: string, paint: number) {
    const { world, plan, yard } = this,
      lane = laneAt(world, plan.lngLat(plan.out.at), plan.out.way);
    return lane && leaving(lane, { id, paint, craft: yard.craft, pace: GATE.pace });
  }

  // In the yard -------------------------------------------------------------------------------

  private unloads(dt: number, works: boolean) {
    for (const forklift of this.forklifts) {
      if (forklift.part === 'inside' && !forklift.lorry) {
        const next = this.lorries.find((lorry) => lorry.part === 'stands' && lorry.left > 0 && this.isFree(lorry)); // prettier-ignore
        if (next && works) forklift.serves(next);
      }
      if (works && forklift.isDue(dt) && !this.mayCross(forklift)) continue;
      const { lorry } = forklift;
      if (!forklift.step(dt, works) || !lorry) continue;
      lorry.since = 0;
      this.remark(lorry, 'thumbs', this.yard.loads ? undefined : 'emptied');
    }
  }
  /** Whether nobody comes along the street between the wall and the trucks, if there is one. */
  private mayCross(forklift: Forklift) {
    const { world, plan, crossing } = this,
      [x, y] = plan.on,
      at = plan.lngLat(plan.between(forklift.bay));
    const street = laneAt(world, at, [x, y]) ?? laneAt(world, at, [-x, -y]);
    crossing[street ? 'add' : 'delete'](forklift);
    return !street || roomAt(world, at, DOCKS.crosses);
  }
  /** Whether no other forklift is at it, or at the ones beside it, whose doors are the same. */
  private isFree({ bay }: Lorry) {
    return this.forklifts.every((one) => !one.lorry || Math.abs(one.lorry.bay.at - bay.at) > 1);
  }
  private drives(dt: number) {
    const { lorries, world, plan } = this;
    for (const lorry of lorries) {
      const was = lorry.part;
      lorry.step(dt);
      if (lorry.part === 'backs' && was !== 'backs') this.remark(lorry, 'slowly', 'backing-up');
    }
    const out = plan.lngLat(plan.out.at);
    const empty = lorries.find(({ part, left, since }) => part === 'stands' && !left && since > LORRY.rests); // prettier-ignore
    if (empty && !this.moving && !this.forklifts.some(({ lorry }) => lorry === empty)) {
      const mover = empty.mover ?? this.driver(empty.id, empty.paint);
      if (mover) empty.starts(mover);
    }
    const next = lorries.find(({ part }) => part === 'waits');
    const yields = this.trips.some(({ bay, run }) => bay && run.life && run.mover && farFrom(plan, run as DrivingRun) < GATE.yields); // prettier-ignore
    if (next && !this.moving && !yields && roomAt(world, out, GATE.joins)) next.leave();
    this.joins(dt);
  }
  /** One that is at the street goes on among the traffic, out of view. */
  private joins(dt: number) {
    const lorry = this.lorries.find(({ part }) => part === 'gone');
    if (!lorry) this.tried = 0;
    if (!lorry?.mover || (this.joining -= dt) > 0) return;
    this.joining = GATE.retry;
    const { world, plan, yard } = this,
      { id, paint, mover } = lorry;
    const back = rejoins(world, plan, `${id}/off`, mover, lorry.v);
    if (back === false && ++this.tried < GATE.stuck) {
      lorry.v = 0;
      return;
    }
    this.lorries = this.lorries.filter((one) => one !== lorry);
    if (!back) return world.forget(mover);
    const order = { id: `${id}/off`, paint, craft: yard.craft, seed: hashString(id) >>> 0 };
    this.trips.push({ id: order.id, paint, run: world.service.send({ ...order, next: () => 'done' }, back) }); // prettier-ignore
  }

  // What there is to see ----------------------------------------------------------------------

  private remark(owner: Lorry, mood: EmojiMood, says?: DialogueWork) {
    if (sample(this.seed, Math.round(this.time * 10), 8) < DOCKS.says)
      this.bubbles.give(owner, this.time, mood, says);
  }
  /** Somebody clicks on one of them: its driver waves, or who is in the forklift has their hands full. */
  tapped(owner: object): TapReply | undefined {
    const { lorries, forklifts } = this;
    const lorry = lorries.find((one) => one === owner || one.mover === owner),
      forklift = forklifts.find((one) => one === owner);
    const one = lorry ?? forklift;
    if (!one) return undefined;
    const mood = forklift?.full ? 'working' : 'wave';
    this.bubbles.give(one, this.time, mood, undefined, true);
    return { mood, temper: 0 };
  }

  /** Adds all there is to see of it. `present` has whoever is there be there for a click. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    present: (owner: object, agent: VisibleAgent) => VisibleAgent,
    talk?: Talk,
  ) {
    this.bubbles.pass(this.time);
    if (!this.near || bandVisibility(LIFE_ZOOM.vehicle, zoom) < 1) return;
    const { plan, yard, seed, bubbles } = this,
      { craft, bare } = yard;
    const [west, south, east, north] = bounds ?? [-180, -90, 180, 90],
      margin = 12 / METERS_PER_DEGREE;
    const add = (owner: Lorry | Forklift, as: object, { at, way: [x, y] }: Pose, more: Omit<Partial<VisibleAgent>, 'kind'>) => {
      const [lng, lat] = plan.lngLat(at);
      if (lng < west - margin || lng > east + margin) return;
      if (lat < south - margin || lat > north + margin) return;
      const [ahead, side] = [plan.lngLat([at[0] + x, at[1] + y]), plan.lngLat([at[0] - y, at[1] + x])];
      const agent: VisibleAgent = { ...{ lng, lat, ahead, side, flap: 0, kind: 'vehicle' }, ...more };
      bubbles.dress(owner, agent, talk);
      admitted.push(present(as, agent));
    }; // prettier-ignore
    for (const lorry of this.lorries) {
      const { part, pose, paint, left, laden, v, mover, id } = lorry,
        served = this.forklifts.some((one) => one.lorry === lorry);
      const label = this.labels[part !== 'stands' || served ? part : left ? 'idle' : 'done'];
      add(lorry, mover ?? lorry, pose, {
        ...{ vehicle: craft, paint, drawSeed: drawSeedOf(seed, hashString(id)) },
        ...(part === 'stands' && { parked: true }),
        ...(part === 'starts' && { starts: true }),
        ...(part === 'backs' && { backs: true }),
        ...(craft === 'truck' && { hauls: laden ? 'crates' : 'nothing' }),
        ...(bare && v > 1 && { dusty: DOCKS.dust }),
        fieldLabel: `${NAMES[craft]} ${label} (simulated)`,
      });
    }
    for (const [i, forklift] of this.forklifts.entries()) {
      const { pose, part, full, bay } = forklift;
      if (part === 'inside' || !plan.isOut(bay, pose.at)) continue;
      const { paints } = VEHICLES.forklift;
      add(forklift, forklift, pose, {
        ...{ vehicle: 'forklift', paint: paints[i % paints.length]!, drawSeed: drawSeedOf(seed, i) }, // prettier-ignore
        ...(full && { hauls: 'crates' }),
        fieldLabel: `Forklift ${this.yard.loads ? 'loading a truck' : full ? 'taking a pallet in' : 'unloading a truck'} (simulated)`,
      });
    }
  }
  /** Nobody looks: whoever comes there turns round, and the next time all of it is as if one had just come. */
  private shut() {
    this.near = false;
    for (const { mover } of this.lorries) if (mover) this.world.forget(mover);
    this.lorries = [];
    this.forklifts = [];
    this.crossing.clear();
    this.blocks();
    for (const trip of this.trips) {
      if (trip.bay) this.world.service.cancel(trip.id);
      trip.bay = undefined;
    }
  }
  clear() {
    this.shut();
    for (const { id } of this.trips) this.world.service.remove(id);
    this.trips = [];
    this.bubbles.clear();
  }
}
