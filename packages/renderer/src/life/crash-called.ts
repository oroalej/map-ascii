/**
 * A road accident that a visitor calls to a street with a click (SPEC.md §4 "Set off"). Unlike the one
 * that comes about by itself (life/crash.ts) it can be in any street: nobody fences anything off, so
 * those who have bumped stay in the traffic, which queues behind them, or goes round them where it can.
 * Once the police have been there, the car that was hit rolls over to the curb, the street is free
 * again, and a tow truck stops right ahead of that car and takes it away on its bed.
 */
import type { DialogueWork, EmojiMood } from '@atlas/shared';
import { beaconOf, Car, type Someone } from './crash-actors';
import type { Bumped, Duty, Hold } from './crash-pair';
import { CrashPlay, LABELS, PLAY, type PlayWorld, type Task, type Wait } from './crash-play';
import { besideStreet, PLACES, wayAt, type PlacesWorld } from './crash-places';
import type { SceneWorld } from './crash-scene';
import { curve, Drive, type Spot } from './crash-street';
import { hazard } from './lamps';
import { approach } from './motion';
import type { Point } from './occupancy';
import type { Outings, OutingState } from './outings';
import type { PedestrianView } from './pedestrians';
import type { ServiceRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { Mover, TileLife, VisibleAgent } from './simulate';
import type { StreetWork } from './street-works';
import { Paint, VEHICLES } from './vehicles';

export const CALLED = {
  /** How far its curb is from the middle of their lane at most, m. */
  curb: 0.7,
  /** So long after the bump the police are called, s, and so long they may take before nobody waits for them. */
  police: { after: 1.5, within: 75, near: [35, 70, 110], aside: 24 },
  /**
   * The tow truck comes a little later, s, and waits its turn like all others. Once the car that it
   * comes for is out of the way it may take so long, s. How hard it brakes for that, m/s².
   */
  truck: { after: 6, within: 80, brakes: 1.8, tries: 4 },
  /** How the car that was hit rolls over to the side of the street. */
  rolls: { most: 2.6, picksUp: 0.9, slows: 0.9 },
  /** How fast the truck comes, m/s: it has no siren. */
  truckPace: 7.5,
  /** How long an officer walks at most before the others go on without them, s. */
  walks: 14,
  /** How long marks and glass stay once all are gone, s, and how long they take to fade. */
  marks: [12, 8],
} as const;

export type CalledWorld = PlayWorld & {
  readonly service: Pick<ServiceVehicles, 'send' | 'cancel' | 'remove' | 'release' | 'couldStop'>;
  takeOver: SceneWorld['takeOver'];
  handBack: SceneWorld['handBack'];
  clear: PlacesWorld['clear'];
  readonly outings: Pick<Outings, 'send' | 'whoIs' | 'onward' | 'recall' | 'dismiss'>;
  readonly tiles: ReadonlyMap<string, TileLife>;
};

/** An officer who got out of the police car. */
type Officer = OutingState | undefined;

export class CalledScene extends CrashPlay {
  private readonly runs: ServiceRun[] = [];
  private police?: ServiceRun;
  /** The car that was hit goes where it is told to. */
  private readonly towed: ServiceRun;
  private readonly duty: Duty;
  private readonly officers: OutingState[] = [];
  /** Where the car that was hit is to stand at last. */
  private readonly aside: Spot | undefined;
  private truck?: ServiceRun | undefined;

  constructor(
    private readonly world: CalledWorld,
    private readonly hold: Hold,
    id: string,
    { street, lead, rear, run, duty, skid }: Bumped,
    seed: number,
  ) {
    const { life } = street.place;
    const two = [lead, rear].map((m) => new Car(m, street.of(life.pose(m)))) as [Car, Car];
    const { span } = life.directionalLanes(street.place.line),
      half = life.geo.oneway?.[street.place.line] ? span / 2 : span;
    super(world, id, street, -Infinity, half + CALLED.curb, ...two, seed);
    this.towed = run;
    this.duty = duty;
    duty.next = 'on';
    this.runs.push(run);
    for (const [i, car] of two.entries()) {
      car.wreck = { end: i ? 'nose' : 'tail', since: 0 };
      car.label = `${LABELS.car} ${car.craft} (simulated)`;
    }
    this.bubble(rear, 'crash');
    this.shatter(0);
    if (skid > 1)
      this.things.push({
        ...{ kind: 'skid', along: -two[1].long + 0.8 - skid / 2, turn: 0, amount: 1 },
        ...{ right: two[1].stand.right, length: skid, width: two[1].wide - 0.3 },
      });
    this.aside = besideStreet(street, world.clear);
    this.tasks.add(this.story());
  }

  /** What goes on in the next `dt` s, past those on foot; false once all of it is over, or its street is out of reach. */
  step(dt: number, people: (life: TileLife) => PedestrianView): boolean {
    this.dt = dt;
    this.time += dt;
    for (const car of this.cars) {
      if (car.wreck) car.wreck.since += dt;
      if (car === this.lead && this.own)
        car.step(dt, car.room(dt, this.street, people(this.street.place.life)));
      if (car.carried || (car === this.lead && this.own)) continue;
      if (!this.keepsUp(car)) return false;
    }
    return this.goesOn(dt);
  }
  /** Where one is by now, as the traffic has it; whether it is still about. */
  private keepsUp(car: Car): boolean {
    const { street, world } = this,
      { mover } = car,
      { life: own } = street.place;
    for (const life of world.tiles.values()) {
      if (!life.movers.includes(mover)) continue;
      const p = life.pose(mover);
      if (life !== own) {
        const at = this.across(life, p);
        car.stand = street.of({ ...at, hx: p.hx, hy: p.hy });
      } else car.stand = street.of(p);
      return true;
    }
    return false;
  }
  /** A place of one tile in the units of the one that this is told in. */
  private across(from: TileLife, p: Point): Point {
    const { tile } = this.street.place.life,
      scale = 2 ** (tile.z - from.tile.z),
      size = 4096;
    return {
      x: (from.tile.x * scale - tile.x) * size + p.x * scale,
      y: (from.tile.y * scale - tile.y) * size + p.y * scale,
    };
  }
  clear() {
    this.tasks.clear();
    this.gathering?.leave();
    const { truck } = this;
    for (const m of [...this.cars.map(({ mover }) => mover), truck?.mover])
      if (m) this.hold.paces.delete(m);
    if (this.own) this.world.forget(this.lead.mover);
    for (const how of this.officers) this.world.outings.recall(how);
    for (const { id } of this.runs) this.world.service.cancel(id);
  }

  // What happens ---------------------------------------------------------------------------------

  private *story(): Task {
    const { lead, rear } = this;
    yield* this.wait(1);
    lead.hazards = rear.hazards = true;
    this.run(this.steams());
    this.gathers();
    this.run(this.gossips());
    const police = { there: false, over: false };
    this.run(this.policeComes(police));
    if (this.aside) this.run(this.sendsTruck(this.aside));
    yield* this.wait(0.9);
    const first = this.driverOf(lead, 1),
      second = this.driverOf(rear, 2);
    this.people.push(first);
    yield* this.wait(0.7);
    this.people.push(second);
    yield* this.quarrel(first, second);
    yield* this.until(() => police.there || police.over);
    if (police.there) yield* this.hears(first, second);
    else {
      // Nobody comes: they agree among themselves.
      this.bubble(second, 'relaxed');
      yield* this.wait(1.5);
      this.bubble(first, 'thumbs');
      yield* this.wait(1.5);
    }
    this.run(this.follows(second));
    const aside = yield* this.toTheSide(first);
    // The police car may be in the way of the truck.
    if (police.there && !this.truckIsThere) this.run(this.policeLeave());
    const truck = aside && (yield* this.truckComes());
    if (truck) yield* this.tows(truck);
    else yield* this.limpsOn();
    yield* this.clearsUp();
  }

  /** The other one drives on once there is nobody ahead of it any more. */
  private *follows(second: Someone): Task {
    const { rear, lead } = this;
    yield* this.until(() => this.own && !lead.drive, 20);
    yield* this.getsIn(rear, second);
    yield* this.wait(0.6);
    this.drivesOn(rear);
  }
  /** It is one of the traffic again, with what has happened to it. */
  private drivesOn(car: Car) {
    car.hazards = false;
    this.hold.paces.delete(car.mover);
    this.cars.splice(this.cars.indexOf(car), 1);
    if (car === this.lead) {
      this.duty.next = 'done';
      this.world.service.cancel(this.towed.id);
    }
  }

  /** The car that was hit rolls there, out of the traffic; whether it stands there. */
  private *toTheSide(first: Someone): Wait<boolean> {
    const { lead, aside, world, towed, street, hold } = this;
    yield* this.getsIn(lead, first);
    yield* this.wait(0.5);
    const { life } = street.place;
    if (!aside || !life.movers.includes(lead.mover)) return false;
    world.takeOver(life, lead.mover);
    world.service.remove(towed.id);
    hold.paces.delete(lead.mover);
    this.own = true;
    lead.drive = new Drive(curve(lead.stand, { ...aside, turn: 0 }), CALLED.rolls);
    yield* this.until(() => !lead.drive);
    lead.off = true;
    yield* this.wait(0.6);
    this.people.push(first);
    first.at = this.door(lead, 1);
    this.run(this.goes(first, { along: lead.tail - 0.8, right: aside.right + 1.6 }));
    this.lets = first;
    return true;
  }
  /** The car that was hit is out of the traffic by now. */
  private own = false;
  private lets?: Someone;
  /** Nobody came for it: it drives on as well as it can. */
  private *limpsOn(): Wait {
    const { lead, lets, world, street } = this,
      { life, line, dir, at } = street.place;
    if (!this.own) return this.drivesOn(lead);
    if (lets) yield* this.getsIn(lead, lets);
    lead.off = false;
    const along = lead.stand.along + 14;
    lead.drive = new Drive(curve(lead.stand, { along, right: this.lane, turn: 0 }), CALLED.rolls);
    yield* this.until(() => !lead.drive);
    const back = () => world.handBack(life, lead.mover, line, dir, at + along, 1);
    if (!(yield* this.until(back, 30))) world.forget(lead.mover);
    this.cars.splice(this.cars.indexOf(lead), 1);
  }

  // The police -----------------------------------------------------------------------------------

  /** A place beside the street, as a stop for somebody who comes to help. */
  private stopBy(spot: Spot): Pick<ServiceStop, 'at'> {
    const { lng, lat } = this.street.pose({ ...spot, turn: 0 });
    return { at: [lng, lat] };
  }
  private *policeComes(police: { there: boolean; over: boolean }): Task {
    const { world, seed } = this,
      { after, within, near } = CALLED.police;
    yield* this.wait(after);
    const by = this.stopBy({ along: 0, right: this.lane });
    let run: ServiceRun | undefined;
    for (const reach of near) {
      const { aside } = this,
        // Not where the other two are to stand.
        off = aside && {
          ...{ from: CALLED.police.aside, to: Infinity },
          of: this.stopBy(aside).at,
        };
      const stop: ServiceStop = { ...by, within: reach, seconds: Infinity, ...(off && { off }) };
      if (!world.service.couldStop(stop, 'police')) continue;
      const sent = world.service.send({
        ...{ id: `${this.id}/police/${reach}`, craft: 'police', paint: Paint.white, seed },
        ...{ siren: true, soon: true, party: this.id },
        next: ({ made }) => (made ? 'done' : stop),
      });
      this.police = run = sent;
      this.runs.push(sent);
      yield* this.until(() => sent.standing !== undefined || !!sent.over, within);
      // Without a way there it may stop farther off.
      if (sent.over !== 'no-way') break;
    }
    if (run?.standing === undefined || !run.life || !run.mover) {
      police.over = true;
      if (run) world.service.cancel(run.id);
      return;
    }
    yield* this.wait(0.8);
    const notes = this.officer(run.life, run.mover, -1, { along: -1.2, right: this.verge });
    this.notes = notes;
    this.officer(run.life, run.mover, 1, { along: -7.5, right: this.verge }, 'stop');
    yield* this.until(() => notes?.state !== 'going', CALLED.walks);
    police.there = true;
  }
  private notes: Officer;
  /** One of them gets out and walks to a place beside the two. */
  private officer(life: TileLife, car: Mover, side: 1 | -1, to: Spot, work?: StreetWork): Officer {
    const { street, world, seed, officers } = this,
      own = street.place.life,
      p = life.pose(car),
      at = life === own ? p : this.across(life, p),
      out = VEHICLES.police.width / 2 + 0.5,
      { perMeter: pm } = own;
    const how = world.outings.send({
      ...{ life: own, seed: seed + 31 + side, who: 'crew', pace: 1.5, busy: true },
      from: {
        x: at.x / pm + p.hx * 0.35 - p.hy * out * side,
        y: at.y / pm + p.hy * 0.35 + p.hx * out * side,
      },
      looks: [{ paint: Paint.blue, kind: 'officer' }],
      label: LABELS.officer,
      stops: [
        {
          ...{ to: street.inTile(to), facing: street.inTile({ along: 0, right: this.lane }) },
          ...{ pace: 1.9, near: 2.5, stay: Infinity },
          ...(work && { work }),
        },
      ],
    });
    officers.push(how);
    return how;
  }
  private who(how: Officer): object | undefined {
    return how && !how.held ? this.world.outings.whoIs(how)?.person : undefined;
  }
  private tells(how: Officer, mood: EmojiMood, says?: DialogueWork) {
    this.bubble(this.who(how), mood, says);
  }

  /** One of them hears what the two have to say. */
  private *hears(first: Someone, second: Someone): Wait {
    const { notes } = this;
    this.bubble(this.gathering?.there()[1] ?? second, 'relaxed', 'police-here');
    yield* this.wait(1.4);
    this.tells(notes, 'ticket');
    yield* this.wait(PLAY.bubble);
    second.pose = 'gesture';
    this.bubble(second, 'relaxed', 'unhurt');
    yield* this.wait(3);
    delete second.pose;
    first.pose = 'gesture';
    yield* this.wait(2);
    delete first.pose;
    this.tells(notes, 'thumbs');
    yield* this.wait(1);
  }

  // The tow truck --------------------------------------------------------------------------------

  /**
   * It is called right away, and drives by like anyone else, but stops in its lane right ahead of the
   * car that it comes for, once that is out of the way.
   */
  private *sendsTruck({ along }: Spot): Task {
    const { world, seed, street, hold } = this,
      { after, brakes, tries } = CALLED.truck;
    yield* this.wait(after);
    const { life, line, dir, at } = street.place,
      on = along + PLACES.truck;
    const { stop } = wayAt({ life, line, dir, at: at + on });
    for (let k = 0; k < tries && !this.towedAway; k++) {
      const run = (this.truck = world.service.send({
        ...{ id: `${this.id}/truck/${k}`, craft: 'towtruck', paint: Paint.white },
        ...{ seed: seed + 1 + k, soon: true, party: this.id },
        next: ({ made }) => (made ? 'on' : stop),
      }));
      run.pace = CALLED.truckPace;
      this.runs.push(run);
      while (!run.over && !this.towedAway) {
        const there = run.life === life && run.mover ? street.along(run.mover) : undefined;
        if (there !== undefined && there < on + 1) {
          hold.paces.set(run.mover!, Math.min(CALLED.truckPace, approach(on - there, 0, brakes)));
          this.truckIsThere ||= on - there < 0.4 && (run.mover!.v ?? 0) < 0.1 * life.perMeter;
        }
        yield;
      }
      if (run.mover) hold.paces.delete(run.mover);
      // From where it came in there was no way here: from somewhere else there may be.
      if (run.over !== 'no-way') break;
    }
    this.noTruck = true;
  }
  private truckIsThere = false;
  /** None comes any more. */
  private noTruck = false;
  private towedAway = false;
  private *truckComes(): Wait<Car | undefined> {
    const { lead, world } = this;
    yield* this.until(() => this.truckIsThere || this.noTruck, CALLED.truck.within);
    const { truck: run } = this;
    if (!this.truckIsThere || !run?.mover) {
      this.towedAway = true;
      if (run) world.service.cancel(run.id);
      return;
    }
    const truck = new Car(run.mover, lead.stand);
    this.cars.push(truck);
    this.keepsUp(truck);
    return truck;
  }
  private *tows(truck: Car): Wait {
    const { lead, world, lets } = this;
    truck.hazards = true;
    yield* this.wait(0.8);
    yield* this.loads(truck, lead, lets);
    yield* this.wait(0.4);
    truck.hazards = false;
    this.cars.splice(this.cars.indexOf(truck), 1);
    this.towedAway = true;
    world.service.cancel(this.truck!.id);
  }
  // The end --------------------------------------------------------------------------------------

  /** All is told and noted: they get in and drive on. */
  private *policeLeave(): Wait {
    const { world, officers, notes, police } = this;
    if (this.policeDone) return;
    this.policeDone = true;
    this.tells(notes, 'thumbs', 'road-open');
    yield* this.wait(1.6);
    for (const how of officers)
      if (how.state === 'there') world.outings.onward(how);
      else world.outings.recall(how);
    yield* this.until(() => officers.every(({ out }) => !out), 25);
    if (police) world.service.release(police.id);
  }
  private policeDone = false;

  private *clearsUp(): Wait {
    this.gathering?.leave();
    this.gathering = undefined;
    yield* this.policeLeave();
    const [stay, fades] = CALLED.marks;
    yield* this.wait(stay);
    for (let t = 0; t < fades; t += this.dt) {
      for (const one of this.things) one.amount = 1 - t / fades;
      yield;
    }
    this.things = [];
  }

  // What there is to see -------------------------------------------------------------------------

  /** What can be seen of it on somebody who is in the traffic. */
  dress(m: Mover, agent: VisibleAgent, clock: number) {
    const car = this.cars.find(({ mover, carried }) => mover === m && !carried);
    if (!car) return;
    const seed = m.routing?.seed ?? 0;
    car.dress(agent);
    this.seen(m, agent.inspectionId ?? agent.drawSeed);
    if (car.hazards) agent.lamps = hazard(clock, seed);
    if (car.off) agent.dim = true;
    if (car.craft === 'towtruck') agent.beacon = beaconOf('towtruck', seed, clock);
  }
  private clock = 0;
  *agents(near: boolean, clock: number): Generator<{ owner: object; agent: VisibleAgent }> {
    this.clock = clock;
    yield* this.extras(near);
    if (this.own && !this.lead.carried && this.cars.includes(this.lead))
      yield { owner: this.lead.mover, agent: this.lead.agent(this.street, this.clock) };
    if (near) for (const one of this.people) yield { owner: one, agent: one.agent(this.street) };
  }
  /** Somebody clicks on a vehicle there. */
  poked(owner: object): EmojiMood | undefined {
    const car = this.cars.find(({ mover }) => mover === owner);
    if (!car) return;
    this.bubble(owner, 'crying');
    return 'crying';
  }
}
