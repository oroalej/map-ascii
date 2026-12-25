/**
 * What happens after two vehicles bump (SPEC.md §4 "Road accidents"), told from the first screech to
 * the last cone: the drivers get out and settle down, neighbors come to look, the police arrive with
 * their siren and wave the traffic past by turns, and once the one that still drives has left, a tow
 * truck backs up to the other and takes it away on its bed. Whoever is told about here is out of the
 * traffic meanwhile; what the rest of it does is up to life/narrows.ts.
 */
import type { WorldGroundGuard } from './world/shapes';
import type { DialogueWork, EmojiMood } from '@atlas/shared';
import { smooth } from '../math';
import { TOW_BED } from './crash-look';
import { Car, Someone, thingAgent, type Bubble, type Thing } from './crash-actors';
import {
  Bump,
  curve,
  Drive,
  rearOf,
  type CrashStreet,
  type Pace,
  type Pair,
  type Spot,
  type Stand,
} from './crash-street';
import { walkRound } from './crash-walk';
import type { Narrow, Narrows, NarrowState } from './narrows';
import type { Point } from './occupancy';
import { SHIRT_PAINTS } from './people';
import { drawSeedOf, sample } from './random';
import type { ServiceOrder, ServiceRun, ServiceStop, ServiceVehicles } from './service-vehicles';
import type { Mover, TileLife, VisibleAgent } from './simulate';
import { Paint, VEHICLES, type CraftType } from './vehicles';

export const SCENE = {
  /** How long all that is fenced off is, m, and how much wider than the tow truck toward the middle. */
  length: 24,
  room: 0.55,
  /**
   * Where things stand along it, m from its middle: the police car, askew and with its nose to those
   * who wait, as it comes from the other side; it turns in `from` there, no faster than `most` m/s; the
   * tow truck, and the cones.
   */
  police: { along: -12, turn: Math.PI - 0.14, from: -2.5, most: 2.6 },
  truck: 7.4,
  cones: { from: -16, to: 10.4, apart: 3.4 },
  /** From where to where the tow truck comes over to its place, m, by its rear wheels. */
  cutsIn: { by: 11, to: 23 },
  /** How the two ways take turns past it, s, and how long everyone hesitates before they are told to. */
  turns: { least: 7, most: 16 },
  shy: { waits: 10, goes: 40 },
  /** How long the police and the tow truck may take, s, before everyone helps themselves. */
  patience: { police: 120, truck: 130, other: 25 },
  /** One that is in the line already gets so much more, and so does one sent after another that got lost. */
  more: { line: 60, again: 130, times: 2 },
  /** The truck has no siren, m/s. */
  truckPace: 7,
  /**
   * From so near by, m, those before it in the line are let through first: whoever comes with a siren
   * is heard from farther away. From so near the stop the next in line has it for itself, and there it
   * is taken over.
   */
  line: { waved: 75, urgent: 140, near: 35, from: 2.5, to: -1.5 },
  /** How fast they maneuver: into their place, backward, and off again. */
  arrives: { most: 5.5, picksUp: 1.4, slows: 1.5 },
  passes: { most: 4, picksUp: 1, slows: 1.3 },
  reverses: { most: 1.9, picksUp: 0.6, slows: 0.7 },
  leaves: { most: 4.2, picksUp: 1.1, slows: 2, ends: 3.6 },
  /** So far beyond the fence, m, next to the street, those wait who took part in it. */
  verge: 0.25,
  /** The bed takes so long out or back, s, and the winch pulls so fast, m/s. */
  bed: 4.5,
  winch: 0.55,
  /** Over so many m of being pulled a car lines up with the bed. */
  linesUp: 2.2,
  /** How long marks and glass stay once all are gone, s, and how long they take to fade. */
  marks: [14, 10],
  /** A bubble shows for so long, s, and those who turn off show it so far apart. */
  bubble: 2.8,
  tells: 7,
  /** How far outside the view it is over, m, and after how long, s. */
  far: 90,
  lost: 12,
} as const satisfies Record<string, unknown> & {
  [k in 'arrives' | 'passes' | 'reverses' | 'leaves']: Pace;
};

export const LABELS = {
  driver: 'Driver (simulated)',
  officer: 'Police officer (simulated)',
  crew: 'Tow truck driver (simulated)',
  car: 'Damaged',
} as const;

/** What the scene needs of the world (life/simulate.ts `LifeWorld`). */
export type SceneWorld = {
  readonly narrows: Pick<Narrows, 'set' | 'get' | 'drop'>;
  readonly service: Pick<
    ServiceVehicles,
    'send' | 'cancel' | 'remove' | 'wayLeft' | 'thinkAgain' | 'goesElsewhere' | 'beyond'
  >;
  /** Takes a vehicle out of the traffic: from then on it is driven by whoever took it. */
  takeOver(life: TileLife, m: Mover): void;
  /** Puts it back into the traffic on a line, so many m along it; whether there is room. */
  handBack(
    life: TileLife,
    m: Mover,
    line: number,
    dir: 1 | -1,
    at: number,
    v: number,
    /** What keeps bodies apart in this step, for whoever has it at hand. */
    guard?: WorldGroundGuard,
  ): boolean;
  /** One that is out of it is gone for good. */
  forget(m: Mover): void;
  /** Has neighbors come to places beside the street, m in the tile, who look at `sight`. */
  gather(life: TileLife, places: readonly Point[], sight: Point, seed: number): Gathering;
};
/** The neighbors who came to look. */
export type Gathering = {
  /** Sends them on their way as soon as it is known who could come. */
  step(): void;
  /** Those who are there by now, as whoever they are drawn. */
  there(): object[];
  leave(): void;
};

type Task = Generator<void, void, void>;
type Wait<T = void> = Generator<void, T, void>;

/** Whose narrows theirs are (narrows.ts). */
export const CRASH = 'crash';
export type Fence = Pick<Narrow, 'id' | 'at' | 'heading' | 'length' | 'across'>;

export class CrashScene {
  /** Since they were taken over, s. */
  time = 0;
  readonly cars: Car[];
  people: Someone[] = [];
  things: Thing[] = [];
  gathering?: Gathering | undefined;
  private readonly tasks = new Set<Task>();
  private dt = 0;
  private readonly bump: Bump;
  private readonly lead: Car;
  private readonly rear: Car;
  private readonly runs: ServiceRun[] = [];
  /** For whom those who come the way they drove have to wait, and those who come against it. */
  private readonly holds = { own: new Set<unknown>(['crash']), others: new Set<unknown>() };
  /** What they say and show, by whoever does. */
  readonly bubbles = new Map<object, Bubble>();
  /** Whoever comes along behind it waits behind this one. */
  private behind?: Car | undefined;
  /** The same on the other side. */
  private against?: Car | undefined;
  private fenced = true;
  /** The police are there, and have the two ways take turns by now. */
  directed = false;
  /** The lane goes on for the tow truck once the first of them is gone. */
  private leadGone = false;
  private readonly lane: number;
  private readonly inner: number;
  private readonly curb: number;
  /** Where those who took part wait, beside the street. */
  private readonly verge: number;

  constructor(
    private readonly world: SceneWorld,
    readonly street: CrashStreet,
    readonly fence: Fence,
    lead: { mover: Mover; stand: Stand; speed: number },
    rear: { mover: Mover; stand: Stand; speed: number },
    notices: number,
    readonly seed: number,
  ) {
    this.lead = new Car(lead.mover, lead.stand);
    this.rear = new Car(rear.mover, rear.stand);
    this.cars = [this.lead, this.rear];
    const pair: Pair = {
      ...{ front: this.lead.tail, rear: this.rear.nose },
      ...{ frontSpeed: lead.speed, rearSpeed: rear.speed },
    };
    this.bump = new Bump(pair, notices);
    this.inner = fence.across[0];
    this.curb = fence.across[1];
    this.verge = this.curb + SCENE.verge;
    this.lane = street.lane('car', 0);
    this.run(this.story());
    this.fenceOff();
  }

  /** Whether one is out of the traffic for this. */
  has(m: Mover) {
    return this.cars.some(({ mover }) => mover === m);
  }
  /** Whether the street is free again. */
  get open() {
    return !this.fenced;
  }
  get state(): NarrowState | undefined {
    return this.world.narrows.get(this.fence.id);
  }

  /** What goes on in the next `dt` s; false once all of it is over. */
  step(dt: number): boolean {
    this.dt = dt;
    this.time += dt;
    for (const car of this.cars) {
      if (car.wreck) car.wreck.since += dt;
      car.step(dt, this.roomAhead(car));
    }
    for (const one of this.people) one.step(dt);
    this.gathering?.step();
    for (const task of [...this.tasks]) if (task.next().done) this.tasks.delete(task);
    for (const [who, { until }] of this.bubbles) if (this.time >= until) this.bubbles.delete(who);
    this.fenceOff();
    return this.tasks.size > 0;
  }
  /** Everyone and everything is gone at once. */
  clear() {
    this.tasks.clear();
    this.world.narrows.drop(CRASH);
    this.gathering?.leave();
    for (const { mover } of this.cars) this.world.forget(mover);
    for (const { id } of this.runs) this.world.service.remove(id);
  }
  private run(task: Task) {
    this.tasks.add(task);
  }

  // What the street does meanwhile ---------------------------------------------------------------

  private fenceOff() {
    if (!this.fenced) return this.world.narrows.set(CRASH, []);
    const { behind, against, state } = this,
      { own, others } = this.holds,
      [before, after] = state?.stops ?? [0, 0];
    // Whoever comes next stays clear of the one that has just been before them.
    const back = behind ? Math.max(0, 1.5 - before - behind.tail) : 0,
      over = against ? Math.max(0, 1.5 - after + against.tail) : 0;
    this.world.narrows.set(CRASH, [
      {
        ...this.fence,
        turns: SCENE.turns,
        ...((own.size || others.size) && {
          held: [own.size ? back : undefined, others.size ? over : undefined],
        }),
      },
    ]);
  }
  /** Nobody else sets off into it for the sake of `who`; or they may again. */
  private hold(who: unknown, ...ways: ('own' | 'others')[]) {
    for (const way of ['own', 'others'] as const)
      if (ways.includes(way)) this.holds[way].add(who);
      else this.holds[way].delete(who);
  }
  /** How far it is to whoever is ahead of one in its lane beyond all this, m. */
  private roomAhead(car: Car): number {
    if (!car.drive || car.backs) return Infinity;
    const { way } = car;
    let room = Infinity;
    for (const { m, along } of this.traffic(way)) {
      if ((along - car.stand.along) * way < 0) continue;
      room = Math.min(room, (along - car.nose) * way - VEHICLES[m.vehicle].length / 2 - 2);
    }
    return room;
  }

  /** Everyone who drives along there the way they did, or against it, and how far on they are, m. */
  private *traffic(
    way: 1 | -1 = 1,
  ): Generator<{ m: Mover & { vehicle: CraftType }; along: number }> {
    const { street } = this;
    for (const m of street.place.life.movers) {
      if (m.kind !== 'vehicle' || !m.vehicle) continue;
      const along = street.along(m, way);
      if (along !== undefined) yield { m: m as Mover & { vehicle: CraftType }, along };
    }
  }

  // Waiting ------------------------------------------------------------------------------------

  private *wait(seconds: number): Wait {
    for (let left = seconds; left > 0; left -= this.dt) yield;
  }
  /** Until something is so, but no longer than so many seconds; whether it is. */
  private *until(is: () => boolean, within = Infinity): Wait<boolean> {
    for (let left = within; !is(); left -= this.dt) {
      if (left <= 0) return false;
      yield;
    }
    return true;
  }
  /** On foot from place to place, round whatever stands in the way. */
  private *goes(one: Someone, ...way: Spot[]): Wait {
    const all = this.cars.flatMap(({ carried, stand, long, wide }) =>
      carried ? [] : [{ ...stand, long, wide }],
    );
    one.way = way.flatMap((to, i) => walkRound(way[i - 1] ?? one.at, to, all, this.inner));
    yield* this.until(() => !one.way.length);
  }
  private *drives(car: Car, to: Stand, pace: Pace, speed = 0): Wait {
    const path = curve(rearOf(car.stand, car.long), rearOf(to, car.long));
    car.drive = new Drive(path, pace, speed, car.way === -1);
    yield* this.until(() => !car.drive);
  }

  // Saying -------------------------------------------------------------------------------------

  private bubble(who: object | undefined, mood: EmojiMood, says?: DialogueWork) {
    if (!who) return;
    const id = `${this.fence.id}/${Math.round(this.time * 10)}`;
    this.bubbles.delete(who);
    this.bubbles.set(who, { id, mood, until: this.time + SCENE.bubble, ...(says && { says }) });
  }

  /** Somebody clicks on a vehicle there. */
  poked(owner: object): EmojiMood | undefined {
    const car = this.cars.find(({ mover }) => mover === owner);
    if (!car) return;
    const mood = car.wreck ? 'crying' : 'wave';
    this.bubble(owner, mood);
    return mood;
  }

  // The story ----------------------------------------------------------------------------------

  private *story(): Task {
    yield* this.crash();
    const { lead, rear } = this;
    yield* this.wait(1.1);
    lead.hazards = rear.hazards = lead.off = rear.off = true;
    this.run(this.steams());
    // From here on the traffic behind goes round them, as soon as those beside them are by.
    this.run(this.opens());
    this.gathers();
    this.run(this.gossips());
    this.run(this.jams());

    yield* this.wait(1.2);
    const first = this.driverOf(lead, 1),
      second = this.driverOf(rear, 2);
    this.people.push(first);
    yield* this.wait(0.7);
    this.people.push(second);
    yield* this.quarrel(first, second);

    const police = yield* this.comes(
      { craft: 'police', paint: Paint.white, siren: true },
      SCENE.patience.police,
      () => true,
      -1,
    );
    if (police) yield* this.policeAtWork(police, first, second);
    else yield* this.settles(first, second);
  }
  /** Whoever lives there comes to see what that was. */
  private gathers() {
    const { street, seed, curb, world } = this,
      count = 3 + Math.floor(sample(seed, 1, 5) * 3);
    const places = [-1.6, 5.2, -8, 7.2, 1.7].slice(0, count).map((along, k) =>
      street.inTile({
        along: along + 0.8 * sample(seed, k, 9),
        right: curb + 1.2 + 0.8 * sample(seed, k, 10),
      }),
    );
    const sight = street.inTile({ along: 0, right: this.lane });
    this.gathering = world.gather(street.place.life, places, sight, seed);
  }

  /** From the first touch of the brakes until both stand. */
  private *crash(): Wait {
    const { bump, lead, rear, seed } = this,
      { pair, notices } = bump;
    const [a, b] = [lead.stand, rear.stand],
      // The one behind still tries to get past on the side of the curb.
      aside = 0.22 + 0.12 * sample(seed, 2, 5);
    lead.brakes = true;
    while (!bump.over) {
      bump.step(this.dt);
      const { time, touched } = bump;
      rear.brakes = time > notices;
      rear.skids = bump.skids;
      if (touched !== undefined && !lead.wreck) {
        const since = time - touched;
        lead.wreck = { end: 'tail', since };
        rear.wreck = { end: 'nose', since };
        lead.label = `${LABELS.car} ${lead.craft} (simulated)`;
        rear.label = `${LABELS.car} ${rear.craft} (simulated)`;
        this.bubble(rear.mover, 'crash');
        this.shatter(pair.front);
      }
      // They are knocked askew by it, a little each.
      const swerves = smooth((time - notices) / 0.7),
        turned = touched === undefined ? 0 : smooth((time - touched) / 0.35);
      lead.stand = {
        along: pair.front + lead.long / 2,
        right: a.right - 0.08 * turned,
        turn: a.turn * (1 - swerves) - 0.055 * turned,
      };
      rear.stand = {
        along: pair.rear - rear.long / 2,
        right: b.right + aside * swerves,
        turn: b.turn * (1 - swerves) + 0.1 * hump((time - notices) / 0.9) + 0.05 * turned,
      };
      this.marks();
      if (!bump.over) yield;
    }
    // The last of the turn is done by the time they stand, or just after it.
    const [l, r] = [lead.stand, rear.stand],
      since = bump.time - (bump.touched ?? 0);
    for (let t = since; t < 0.4; t += this.dt) {
      yield;
      const done = smooth(t / 0.35);
      lead.stand = { ...l, turn: Math.min(l.turn, -0.055 * done), right: a.right - 0.08 * done };
      rear.stand = { ...r, turn: Math.max(r.turn, 0.05 * done) };
    }
    rear.skids = false;
  }
  /** The black marks grow behind the wheels of the one that brakes. */
  private marks() {
    const { rear, bump } = this,
      { skidFrom, pair } = bump;
    if (skidFrom === undefined) return;
    const wheels = 0.8,
      from = skidFrom - rear.long + wheels,
      to = pair.rear - wheels,
      mark = this.things.find(({ kind }) => kind === 'skid');
    const { right, turn } = rear.stand;
    const now: Thing = {
      ...{ kind: 'skid', along: (from + to) / 2, right: right - 0.05, turn: turn / 2 },
      ...{ length: to - from, width: rear.wide - 0.3, amount: 1 },
    };
    if (mark) Object.assign(mark, now);
    else this.things.push(now);
  }
  private shatter(along: number) {
    this.things.push({
      ...{ kind: 'shards', along, right: this.lane + 0.1, turn: 0 },
      ...{ length: 2.4, width: 3.1, amount: 1 },
    });
  }
  /** Steam comes out from under the hood, a lot at first and then less and less. */
  private *steams(): Task {
    const { wreck } = this.rear;
    if (!wreck) return;
    for (let t = 0; t < 110; t += this.dt) {
      wreck.steam = Math.min(1, t / 2.5) * (t < 25 ? 1 : Math.max(0.2, 1 - (t - 25) / 45));
      yield;
    }
    delete wreck.steam;
  }
  /**
   * Once it is fenced off, those who wait behind them get past in the other lane; until somebody
   * directs the traffic no more than one of them now and then dares to.
   */
  private *opens(): Task {
    const { waits, goes } = SCENE.shy;
    yield* this.until(() => !!this.state?.placed);
    while (this.fenced && !this.directed) {
      yield* this.until(() => this.directed || this.urged, waits);
      this.hold('crash');
      yield* this.until(() => this.directed || (!this.urged && !!this.state?.inside[0]), goes);
      if (!this.directed) this.hold('crash', 'own');
    }
    this.hold('crash');
  }

  /** One with a siren is stuck among those who wait behind them: then nobody hesitates any more. */
  private urged = false;

  // The drivers --------------------------------------------------------------------------------

  /** Where one gets out of a vehicle: on the left at the wheel, or on the right. */
  private door(car: Car, side: 1 | -1 = -1): Spot {
    const { along, right, turn } = car.stand,
      [c, s] = [Math.cos(turn), Math.sin(turn)];
    const seat = car.long > 5 ? car.long / 2 - 1.3 : 0.35,
      out = side * (car.wide / 2 + 0.32);
    return { along: along + seat * c - out * s, right: right + seat * s + out * c };
  }
  private driverOf(car: Car, k: number): Someone {
    const { seed } = this;
    const paint = SHIRT_PAINTS[Math.floor(sample(seed, k, 6) * SHIRT_PAINTS.length)]!;
    const one = new Someone(drawSeedOf(seed, k), { paint }, LABELS.driver, this.door(car));
    one.faces = -Math.PI / 2;
    return one;
  }
  private leaves(one: Someone) {
    this.people = this.people.filter((other) => other !== one);
  }

  /**
   * They meet where nobody drives, out of the steam and so far apart that both can be seen, are upset,
   * and call the police.
   */
  private *quarrel(first: Someone, second: Someone): Wait {
    const { lead, rear } = this,
      at = lead.tail;
    this.run(this.toTheCurb(lead, first, at + 3.2));
    yield* this.toTheCurb(rear, second, at + 0.9);
    yield* this.until(() => !first.way.length, 6);
    first.looksAt(rear.stand);
    second.looksAt(lead.stand);
    this.bubble(first, 'scared', 'bumped');
    yield* this.wait(SCENE.bubble + 0.4);
    first.looksAt(second.at);
    second.looksAt(first.at);
    first.pose = 'gesture';
    this.bubble(first, 'angry');
    yield* this.wait(2.2);
    second.pose = 'gesture';
    this.bubble(second, 'sorry', 'sorry');
    yield* this.wait(SCENE.bubble + 0.4);
    delete first.pose;
    // Somebody who looks on knows what to do.
    const [neighbor] = this.gathering?.there() ?? [];
    this.bubble(neighbor ?? second, 'scared', 'call-police');
    yield* this.wait(1.8);
    delete second.pose;
    first.work = 'phone';
    this.bubble(first, 'call');
    // And then they wait.
    yield* this.wait(0.8);
    this.run(this.goes(second, { along: -3.6, right: this.verge }));
    yield* this.wait(3.6);
    delete first.work;
    this.run(this.goes(first, { along: 2.2, right: this.verge }));
  }
  /** Round the free end of their vehicle to the side of the street. */
  private *toTheCurb(car: Car, one: Someone, along: number): Task {
    const front = car === this.lead,
      round = front ? car.nose + 0.7 : car.tail - 0.7,
      { right } = one.at,
      { verge } = this;
    yield* this.goes(one, { along: round, right }, { along: round, right: verge }, { along, right: verge }); // prettier-ignore
    one.faces = -Math.PI / 2;
  }
  /** Back from the side of the street to the wheel. */
  private *getsIn(car: Car, one: Someone): Task {
    const front = car === this.lead,
      round = front ? car.nose + 0.7 : car.tail - 0.7,
      door = this.door(car);
    yield* this.goes(
      one,
      ...[{ along: round, right: one.at.right }, { along: round, right: door.right }, door],
    );
    this.leaves(one);
  }

  /** The neighbors have something to look at. */
  private *gossips(): Task {
    const moods = ['gossip', 'scared', 'photo', 'confused', 'photo', 'gossip'] as const;
    for (let k = 0; this.gathering && k < 12; k++) {
      yield* this.wait(5 + 7 * sample(this.seed, k, 7));
      const there = this.gathering?.there().filter((one) => !this.bubbles.has(one)) ?? [];
      this.bubble(there[k % Math.max(1, there.length)], moods[k % moods.length]!);
    }
  }
  /** Once enough of them wait in line, one of those at the wheel has something to say about it. */
  private *jams(): Task {
    const waits = () => {
      const before = -(this.state?.stops[0] ?? Infinity);
      return [...this.traffic()].filter(
        ({ m, along }) =>
          !m.offRoad && along < before && along > before - 45 && (m.v ?? 0) < 0.1 * m.speed,
      );
    };
    yield* this.wait(9);
    if (!(yield* this.until(() => waits().length >= 3, 90))) return;
    const tired = waits()[1]?.m;
    this.bubble(tired, 'impatient', 'queued');
    // Another one honks at that, a single time.
    yield* this.wait(SCENE.bubble);
    this.bubble(waits().find(({ m }) => m !== tired)?.m, 'honk');
  }
  /** The car is up on the truck: from here on nobody else comes along for this. */
  clears = false;
  /** One who has seen the queue goes another way. */
  turnsOff(m: Mover) {
    if (this.time < this.tells) return;
    const first = this.tells === 0;
    this.tells = this.time + SCENE.tells;
    this.bubble(m, 'idea', first ? 'detour' : undefined);
  }
  private tells = 0;

  // Whoever is sent for -------------------------------------------------------------------------

  /**
   * Sends for a vehicle, and takes it over where it is next in line, as soon as it `may` come:
   * undefined if none does. Those behind it wait then until they are told otherwise.
   */
  private *comes(
    order: Pick<ServiceOrder, 'craft' | 'paint' | 'siren'> & { pace?: number },
    within: number,
    may: () => boolean,
    /** Along the street as the two drove, or against it. */
    way: 1 | -1 = 1,
  ): Wait<Car | undefined> {
    const { world, street, seed, fence } = this,
      { pace, ...rest } = order,
      [side, other] = way === 1 ? (['own', 'others'] as const) : (['others', 'own'] as const),
      [mine, theirs] = way === 1 ? ([0, 1] as const) : ([1, 0] as const),
      [hx, hy] = fence.heading,
      { craft } = order,
      { length } = VEHICLES[craft],
      { near: next, from, to } = SCENE.line,
      waved = SCENE.line[order.siren ? 'urgent' : 'waved'];
    const stop: ServiceStop = {
      ...{ at: fence.at, heading: [hx * way, hy * way], through: true, seconds: 0 },
    };
    const { more } = SCENE,
      stuck: { life?: TileLife | undefined; code?: number }[] = [];
    const send = () => {
      const before = [...stuck],
        times = before.length;
      const run = world.service.send({
        ...{ ...rest, id: `${fence.id}/${craft}${times ? `/${times}` : ''}`, seed: seed + times },
        next: ({ made }) => (made ? 'done' : stop),
      });
      if (pace !== undefined) run.pace = pace;
      // Not past the place on the wrong side first, and not to where the one before it got stuck.
      run.avoids = ({ life, code }) =>
        (life === street.place.life && code === street.code(way === 1 ? -1 : 1)) ||
        before.some((one) => one.life === life && one.code === code);
      this.runs.push(run);
      stuck.push({});
      return run;
    };
    let run = send();
    for (let left = within, waits = 0; left > 0; left -= this.dt) {
      yield;
      if (run.over && run.over !== 'done' && stuck.at(-1)!.life && stuck.length < more.times) {
        left = Math.max(left, more.again);
        this.urged = false;
        this.hold(craft);
        run = send();
      }
      if (run.over) break;
      const { mover, life } = run,
        { state } = this;
      if (!mover || !life) continue;
      Object.assign(stuck.at(-1)!, { life, code: mover.line * 2 + (mover.dir === 1 ? 0 : 1) });
      if (!state || life !== street.place.life) continue;
      const place = street.along(mover, way),
        // It has to turn round beyond it first, and is in the line on the other side until then.
        past = street.along(mover, way === 1 ? -1 : 1);
      const short = past === undefined ? 0 : past * way,
        urges = !!order.siren && short > 0 && short < waved;
      if (urges !== this.urged) this.hold(craft, ...(urges ? [side] : []));
      this.urged = urges;
      if (urges) continue;
      // Those before it in the line are let go first.
      const near = (world.service.wayLeft(run) ?? Infinity) < waved;
      if (near && waits < more.line) {
        waits += this.dt;
        left += this.dt;
      }
      if (may() && near) this.hold(craft, other);
      if (place === undefined) continue;
      const along = place * way,
        stops = -state.stops[mine],
        gap = stops - (along + length / 2);
      const first = ![...this.traffic(way)].some((one) => one.along * way > along && one.along * way < stops); // prettier-ignore
      if (gap > next || !first) continue;
      // It is the next one, and has it for itself then.
      this.hold(craft, may() ? other : side);
      if (!may() || gap > from || gap < to || state.turn === -way || state.inside[theirs]) continue; // prettier-ignore
      const car = new Car(mover, street.of(life.pose(mover)));
      car.comes = (mover.v ?? 0) / life.perMeter;
      car.flashes = true;
      world.takeOver(life, mover);
      this.cars.push(car);
      if (way === 1) this.behind = car;
      else this.against = car;
      this.hold(craft, 'own', 'others');
      return car;
    }
    this.hold(craft);
    this.urged = false;
    world.service.cancel(run.id);
    return undefined;
  }

  /** One drives off, back into the traffic, once nobody is beside it any more. */
  private *drivesOff(car: Car, pace: Pace = SCENE.leaves): Wait {
    const { street, world } = this,
      { way } = car;
    if (way === 1) this.hold(car, 'own');
    else this.hold(car, 'own', 'others');
    const beside = () => {
      const [own = 0, others = 0] = this.state?.inside ?? [];
      return own || (way === -1 && others);
    };
    yield* this.until(() => !beside(), SCENE.patience.other);
    car.hazards = car.off = false;
    yield* this.wait(0.5);
    // As far as whoever goes round it is back in their lane.
    const along = way * (Math.max(...(this.state?.stops ?? [22])) + car.long / 2 + 0.4),
      right = street.lane(car.craft, along, false, way);
    yield* this.drives(car, { along, right, turn: way === 1 ? 0 : Math.PI }, pace);
    for (let tries = 0; ; tries++) {
      const { life, line, dir, at } = street.place;
      const v = tries ? 0 : (pace.ends ?? 0);
      const length = life.lineLength(line) / life.perMeter;
      const back =
        way === 1
          ? world.handBack(life, car.mover, line, dir, at + along, v)
          : world.handBack(life, car.mover, line, dir === 1 ? -1 : 1, length - at - along, v);
      if (back) break;
      // Someone is right there: they wait until there is room.
      car.brakes = true;
      yield* this.wait(0.5);
      if (tries < 60) continue;
      world.forget(car.mover);
      break;
    }
    this.cars.splice(this.cars.indexOf(car), 1);
    this.hold(car);
  }

  // The police ----------------------------------------------------------------------------------

  private *policeAtWork(police: Car, first: Someone, second: Someone): Wait {
    const { lead, rear, seed } = this;
    yield* this.stopsAskew(police);
    police.off = true;
    this.against = undefined;
    this.hold('police');
    yield* this.wait(0.9);
    const officer = (k: number, side: 1 | -1) => {
      const one = new Someone(
        drawSeedOf(seed, k),
        { paint: Paint.blue, kind: 'officer' },
        LABELS.officer,
        this.door(police, side),
      );
      one.faces = (-side * Math.PI) / 2;
      this.people.push(one);
      return one;
    };
    const traffic = officer(11, 1);
    yield* this.wait(0.6);
    const notes = officer(12, -1);
    this.bubble(this.gathering?.there()[1] ?? second, 'relaxed', 'police-here');
    this.run(this.directs(traffic));
    // The tow truck is on its way from here on.
    const truck = { car: undefined as Car | undefined, over: false };
    this.run(this.truckComes(truck));

    // One of them hears what the two have to say.
    yield* this.goes(notes, { along: -5.9, right: this.verge });
    notes.looksAt(second.at);
    second.looksAt(notes.at);
    notes.work = 'note';
    this.bubble(notes, 'ticket');
    yield* this.wait(3.4);
    second.pose = 'gesture';
    this.bubble(second, 'relaxed', 'unhurt');
    yield* this.wait(3);
    delete second.pose;
    first.looksAt(notes.at);
    notes.looksAt(first.at);
    first.pose = 'gesture';
    yield* this.wait(2.6);
    delete first.pose;
    yield* this.wait(1.6);
    delete notes.work;
    this.bubble(notes, 'thumbs');
    // What still drives has to go.
    yield* this.getsIn(lead, first);
    yield* this.wait(0.8);
    yield* this.drivesOff(lead);
    this.leadGone = true;

    yield* this.until(() => !!truck.car || truck.over);
    if (truck.car) {
      yield* this.tows(truck.car, notes, second);
    } else {
      // None comes: it limps away by itself.
      this.clears = true;
      yield* this.getsIn(rear, second);
      yield* this.drivesOff(rear, { ...SCENE.leaves, most: 3, ends: 3 });
    }
    yield* this.clearsUp(notes, traffic, police);
  }
  /** By them in its own lane, and then across in front of those who wait. */
  private *stopsAskew(police: Car): Wait {
    const { along, turn, from, most } = SCENE.police,
      { street } = this,
      start = rearOf(police.stand, police.long),
      lane = (at: number) => street.lane('police', at, false, -1),
      off = start.right - lane(start.along);
    const there = rearOf({ along, right: this.lane + 0.08, turn }, police.long),
      across = curve({ along: from, right: lane(from), turn: Math.PI }, there);
    const path = {
      ...{ from: start.along, to: there.along },
      right: (at: number) =>
        at < from ? across.right(at) : lane(at) + off * (1 - smooth((start.along - at) / 6)),
    };
    police.drive = new Drive(path, { ...SCENE.arrives, bend: { from, most } }, police.comes, true);
    yield* this.until(() => !police.drive);
  }
  private *truckComes(truck: { car: Car | undefined; over: boolean }): Task {
    truck.car = yield* this.comes(
      { craft: 'towtruck', paint: Paint.white, pace: SCENE.truckPace },
      SCENE.patience.truck,
      () => this.leadGone,
    );
    truck.over = true;
  }

  /** One sets out the cones, and then has the two ways take turns. */
  private *directs(one: Someone): Task {
    const { inner, curb } = this,
      { from, to, apart } = SCENE.cones;
    const walks = inner + 0.36;
    this.directed = true;
    yield* this.goes(one, { along: from + 0.5, right: one.at.right });
    const slant: Spot[] = [0, 0.5, 1].map((share) => ({
      along: from + 1.2 * share,
      right: curb - 0.9 + (inner + 0.12 - curb + 0.9) * share,
    }));
    yield* this.goes(one, { along: from + 0.5, right: slant[0]!.right });
    for (const cone of slant) {
      yield* this.goes(one, { along: cone.along + 0.35, right: cone.right });
      yield* this.sets(cone);
    }
    const count = Math.floor((to - from - 1.2) / apart);
    for (let i = 1; i <= count; i++) {
      const cone = { along: from + 1.2 + i * apart, right: inner + 0.12 };
      yield* this.goes(one, { along: cone.along - 0.25, right: walks });
      yield* this.sets(cone);
    }
    const at = { along: -5.4, right: walks + 0.12 };
    yield* this.goes(one, { along: at.along, right: walks }, at);
    // Until all is over.
    while (this.leadsTraffic) {
      const { turn = 0, waiting = [0, 0], inside = [0, 0] } = this.state ?? {},
        // Whoever comes to help is waved through before everyone else.
        helps = !!this.behind?.drive && !this.behind.backs,
        others = !helps && (turn === -1 || (!turn && waiting[1] > waiting[0]));
      one.faces = others ? 0 : Math.PI;
      if (helps || turn) one.work = 'go';
      else if (waiting[0] + waiting[1] + inside[0] + inside[1]) one.work = 'stop';
      else delete one.work;
      yield;
    }
    delete one.work;
  }
  private leadsTraffic = true;
  private *sets(cone: Spot): Wait {
    yield* this.wait(0.35);
    this.things.push({ kind: 'cone', ...cone, turn: 0, length: 0.4, width: 0.4 });
    yield* this.wait(0.25);
  }
  // The tow truck -------------------------------------------------------------------------------

  private *tows(truck: Car, notes: Someone, second: Someone): Wait {
    const { street, rear, world, seed } = this,
      { slides, front, end } = TOW_BED;
    truck.tow = { bed: 0 };
    // Past them in the other lane, just as everyone else goes, and then in before them.
    const round = (along: number) => street.lane('towtruck', along, true),
      from = rearOf(truck.stand, truck.long),
      off = from.right - round(from.along),
      { by, to } = SCENE.cutsIn;
    const cutsIn = curve(
      { along: by, right: round(by), turn: Math.atan(round(by + 0.5) - round(by - 0.5)) },
      { along: to, right: street.lane('towtruck', to), turn: 0 },
    );
    truck.drive = new Drive(
      {
        ...{ from: from.along, to },
        right: (along) =>
          along > by
            ? cutsIn.right(along)
            : round(along) + off * (1 - smooth((along - from.along) / 6)),
      },
      SCENE.passes,
      truck.comes,
    );
    yield* this.until(() => !truck.drive);
    this.behind = undefined;
    this.hold('towtruck', 'own');
    truck.hazards = true;
    yield* this.wait(0.8);
    // And back into the lane before them.
    truck.backs = true;
    this.run(this.guides(notes, truck));
    const right = rear.stand.right - 0.1;
    yield* this.drives(truck, { along: SCENE.truck, right, turn: 0 }, SCENE.reverses);
    truck.backs = false;
    truck.off = true;
    this.hold('towtruck');
    delete notes.work;
    yield* this.wait(0.8);

    const crew = new Someone(
      drawSeedOf(seed, 21),
      { paint: Paint.orange, kind: 'crew' },
      LABELS.crew,
      this.door(truck, 1),
    );
    crew.faces = Math.PI / 2;
    this.people.push(crew);
    const side = truck.stand.right + truck.wide / 2 + 0.75,
      lever = { along: truck.stand.along - 0.6, right: side };
    yield* this.goes(crew, { along: crew.at.along, right: side }, lever);
    crew.faces = -Math.PI / 2;
    yield* this.slides(truck, 1);

    // The hook goes from the winch, over the bed, to the bumper.
    const hold = truck.stand.along - (end + slides) - 0.7;
    yield* this.goes(crew, { along: hold, right: side }, { along: hold, right: rear.stand.right + 0.45 }); // prettier-ignore
    crew.looksAt(rear.stand);
    crew.work = 'hook';
    const place = () => {
      const { along, right: at, turn } = rear.stand;
      return {
        back: truck.stand.along - along,
        right: at - truck.stand.right,
        turn: turn - truck.stand.turn,
      };
    };
    const winch = front + slides,
      nose = place().back - rear.long / 2;
    for (let t = 0; t < 2.2; t += this.dt) {
      const share = smooth(t / 1.6);
      truck.tow.hook = { back: winch + (nose - winch) * share, right: place().right * share };
      yield;
    }
    delete crew.work;
    yield* this.goes(crew, { along: hold, right: side }, lever);
    crew.faces = -Math.PI / 2;
    this.bubble(crew, 'working', 'towing');
    yield* this.wait(0.8);

    // Up it goes, and home with the bed.
    rear.hazards = false;
    const load = {
      ...{ vehicle: rear.craft, paint: rear.mover.paint, ...place() },
      ...(rear.look !== undefined && { look: rear.look }),
      ...(rear.wreck && { wreck: rear.wreck }),
    };
    truck.tow.load = load;
    truck.tow.winds = true;
    rear.carried = true;
    const middle = (front + end) / 2;
    let pace = 0;
    while (load.back > middle + slides + 0.01) {
      yield;
      const left = load.back - middle - slides;
      pace = Math.min(SCENE.winch, pace + 0.5 * this.dt, Math.sqrt(0.5 * left) + 0.02);
      const by = Math.min(left, pace * this.dt),
        rest = Math.exp(-by / SCENE.linesUp);
      load.back -= by;
      load.right *= rest;
      load.turn *= rest;
      truck.tow.hook = { back: load.back - rear.long / 2, right: load.right };
    }
    delete truck.tow.winds;
    delete truck.tow.hook;
    yield* this.wait(0.9);
    yield* this.slides(truck, 0, load);
    this.clears = true;
    this.bubble(crew, 'thumbs');
    yield* this.wait(0.6);

    // The driver rides along.
    this.run(this.boards(second, truck, side));
    yield* this.goes(crew, { along: this.door(truck, 1).along - 0.9, right: side }, this.door(truck, 1)); // prettier-ignore
    this.leaves(crew);
    yield* this.until(() => !this.people.includes(second), 12);
    this.leaves(second);
    yield* this.wait(0.6);
    this.cars.splice(this.cars.indexOf(rear), 1);
    world.forget(rear.mover);
    yield* this.drivesOff(truck);
  }
  private *guides(one: Someone, truck: Car): Task {
    yield* this.goes(one, { along: 1.6, right: this.verge });
    if (!truck.backs) return;
    one.looksAt(truck.stand);
    one.work = 'go';
  }
  private *boards(one: Someone, truck: Car, side: number): Task {
    const door = this.door(truck, 1);
    yield* this.goes(one, { along: door.along - 1.8, right: Math.max(side, one.at.right) }, { along: door.along - 0.4, right: door.right }); // prettier-ignore
    this.leaves(one);
  }
  /** The bed goes out, `to` 1, or home, 0, with whatever is on it. */
  private *slides(truck: Car, to: 0 | 1, load?: { back: number }): Wait {
    const tow = truck.tow!,
      from = tow.bed,
      back = load?.back ?? 0;
    for (let t = 0; t < SCENE.bed;) {
      yield;
      t += this.dt;
      tow.bed = from + (to - from) * smooth(t / SCENE.bed);
      if (load) load.back = back - (from - tow.bed) * TOW_BED.slides;
    }
    tow.bed = to;
  }

  // The end -------------------------------------------------------------------------------------

  /** Only the drivers are there: they agree among themselves, and go. */
  private *settles(first: Someone, second: Someone): Wait {
    const { lead, rear } = this;
    this.bubble(second, 'relaxed');
    yield* this.wait(1.5);
    this.bubble(first, 'thumbs');
    yield* this.wait(1.5);
    yield* this.getsIn(lead, first);
    yield* this.wait(0.8);
    yield* this.drivesOff(lead);
    this.clears = true;
    yield* this.getsIn(rear, second);
    yield* this.wait(0.8);
    yield* this.drivesOff(rear, { ...SCENE.leaves, most: 3, ends: 3 });
    yield* this.over();
  }
  private *clearsUp(notes: Someone, traffic: Someone, police: Car): Wait {
    const { lane } = this;
    yield* this.goes(notes, { along: 1.2, right: lane + 0.6 });
    notes.looksAt({ along: 0, right: lane });
    notes.work = 'sweep';
    const glass = this.things.find(({ kind }) => kind === 'shards');
    for (let t = 0; t < 6; t += this.dt) {
      if (glass) glass.amount = 1 - 0.85 * (t / 6);
      yield;
    }
    delete notes.work;
    this.things = this.things.filter((one) => one !== glass);
    this.leadsTraffic = false;
    yield;
    const side = this.things.filter(
      ({ kind, right }) => kind === 'cone' && right < this.inner + 0.2,
    );
    side.sort((a, b) => b.along - a.along);
    this.run(this.collects(notes, side.slice(0, Math.ceil(side.length / 2))));
    const rest = this.things.filter((one) => one.kind === 'cone' && !side.slice(0, Math.ceil(side.length / 2)).includes(one)); // prettier-ignore
    yield* this.collects(traffic, rest.sort((a, b) => a.along - b.along).reverse());
    yield* this.until(
      () => !notes.way.length && !this.things.some(({ kind }) => kind === 'cone'),
      30,
    );
    traffic.faces = Math.PI;
    traffic.work = 'go';
    this.bubble(traffic, 'thumbs', 'road-open');
    this.gathering?.leave();
    this.gathering = undefined;
    const door = this.door(police, -1);
    this.run(this.goes(notes, { along: police.tail + 0.5, right: this.verge }, { along: door.along + 0.6, right: this.verge }, door)); // prettier-ignore
    yield* this.wait(SCENE.bubble);
    delete traffic.work;
    yield* this.goes(traffic, this.door(police, 1));
    this.leaves(traffic);
    yield* this.until(() => !notes.way.length, 15);
    this.leaves(notes);
    yield* this.wait(0.6);
    police.flashes = false;
    yield* this.drivesOff(police);
    yield* this.over();
  }
  private *collects(one: Someone, cones: Thing[]): Task {
    for (const cone of cones) {
      yield* this.goes(one, { along: cone.along - 0.2, right: cone.right + 0.3 });
      yield* this.wait(0.3);
      this.things = this.things.filter((other) => other !== cone);
    }
  }
  /** The street is open again; what is left on it wears off. */
  private *over(): Wait {
    this.gathering?.leave();
    this.gathering = undefined;
    this.fenced = false;
    const [stay, fades] = SCENE.marks;
    yield* this.wait(stay);
    for (let t = 0; t < fades; t += this.dt) {
      for (const one of this.things) one.amount = 1 - t / fades;
      yield;
    }
    this.things = [];
  }

  /** All there is to see of it, from the ground up; `near`: whoever is on foot shows as well. */
  *agents(clock: number, near: boolean): Generator<{ owner: object; agent: VisibleAgent }> {
    const { street, seed } = this;
    for (const [i, thing] of this.things.entries()) {
      if (!near && thing.kind !== 'skid') continue;
      const own = thing.kind === 'cone' ? 40 + Math.round((thing.along + 20) * 10) : 30 + i;
      yield { owner: thing, agent: thingAgent(street, thing, seed, own) };
    }
    for (const car of this.cars)
      if (!car.carried) yield { owner: car.mover, agent: car.agent(street, clock) };
    if (near) for (const one of this.people) yield { owner: one, agent: one.agent(street) };
  }
  /** One was seen like this: it looks the same on the bed of a truck. */
  seen(m: Mover, look: number | undefined) {
    const car = this.cars.find(({ mover }) => mover === m);
    if (car && look !== undefined) car.look = look;
  }
}

/** Up and down again between 0 and 1. */
const hump = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2);
