/**
 * How two vehicles that meet on a narrow street get by each other (SPEC.md §4). Lanes make room for
 * each other as far as the street allows (`giveRoom` in lane-clearance.ts), so most just pass. On a
 * stretch where two still don't fit side by side they take turns: whoever is in there goes, then
 * whoever can't wait, has waited or is there first, and the other stops where the first gets out past
 * it. Whoever drives over the middle for a moment has such a stretch to itself.
 *
 * It is worked out anew each step from where everyone is. All that is remembered is who has the right
 * of way and who waits since when, so whoever is turned round or lifted out can't upset it.
 */
import { FOLLOW, kinematicsOf, MEET, ROAD_AVOID } from './config';
import type { LifeDiagnostics } from './diagnostics';
import { emergencyParked, isUrgent } from './emergency';
import { LifeLine } from './geometry';
import type { Movement } from './junctions';
import { bendAt, LANE_BEND, laneSweep } from './lane-clearance';
import { steerLength, steerLimits } from './lane-steer';
import { approach, type MotionLimit } from './motion';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';
import type { Swept } from './wide-turns';

/** 0 for whoever goes the way the line runs, 1 for whoever comes against it. */
type Side = 0 | 1;

/** How a kind of vehicle drives along a line one way. */
type Course = {
  /** How far left it reaches over each metre of the line, its own way (`laneSweep`). */
  left: Float32Array;
  /** The furthest left it reaches anywhere. */
  least: number;
  /** Its lane without the bends, and with them. */
  base: number;
  bend: Float32Array | undefined;
};

/** One on a line or about to drive into it. Places are metres along the line, the way it runs. */
type Driver = {
  m: Mover;
  side: Side;
  course: Course;
  half: number;
  /** m/s. */
  v: number;
  /** From its end that comes first along the line to the other. */
  lo: number;
  hi: number;
  /** How far left of its lane it is now, below 0, and for how much further than its nose, m. */
  aside: number;
  still: number;
  /** What is left of the first of these until it is as far over as it means to go, m. */
  pending: number;
  /** It isn't on the line yet, and whether it can still wait elsewhere. */
  outside: boolean;
  committed: boolean;
  /** It has driven out of a junction, but its tail is still in there. */
  leaving: boolean;
  /** It stands at a junction, or is about to, for want of room beyond it. */
  knocks: boolean;
  /** It stays where it is for a while and wants nothing. */
  stands: boolean;
  /** It is out to overtake, and looked itself whether there is time before anyone comes. */
  passes: boolean;
  /** How far left it reaches where it turns out of this line, and where it turned into it. */
  leaves?: Swept;
  enters?: Swept;
};

/** A stretch between two who come at each other where they don't fit side by side. */
type Stretch = { a: Driver; b: Driver; from: number; to: number };

type Span = { from: number; to: number };
type Right = Span & {
  side: Side;
  since: number;
  stood: number;
  step: number;
  /** Who stood and waited for it to come through. */
  waited?: Mover;
};
type Wait = { since: number; seen: number };
type Retreat = {
  line: number;
  side: Side;
  since: number;
  step: number;
  /** The way back is ours, and nobody else's idea. */
  backs: boolean;
};
/** Two who wait for each other: since when, and whether it is this one that gives in. */
type Lock = { since: number; step: number; gives: boolean };
type Knock = { m: Mover; at: number; aside: number; enters?: Swept };

/** One line's traffic both ways, for a step. */
type Street = { line: number; total: number; drivers: Driver[]; stretches: Stretch[] };

/**
 * What is remembered of a vehicle on a line. It can be on two at once: before it is out of one
 * street it asks for its turn in the next, and places on one mean nothing on the other.
 */
class PerLine<T> {
  private readonly lines = new Map<number, Map<Mover, T>>();
  get(line: number, m: Mover): T | undefined {
    return this.lines.get(line)?.get(m);
  }
  set(line: number, m: Mover, value: T): void {
    let known = this.lines.get(line);
    if (!known) this.lines.set(line, (known = new Map<Mover, T>()));
    known.set(m, value);
  }
  delete(line: number, m: Mover): void {
    this.lines.get(line)?.delete(m);
  }
  /** Forget a vehicle on every line. */
  forget(m: Mover): void {
    for (const known of this.lines.values()) known.delete(m);
  }
  drop(stale: (value: T, m: Mover) => boolean): void {
    for (const [line, known] of this.lines) {
      for (const [m, value] of known) if (stale(value, m)) known.delete(m);
      if (!known.size) this.lines.delete(line);
    }
  }
}

const overlap = (a: Span, b: Span) => a.from < b.to && b.from < a.to;
const exitOf = (m: Mover) => m.routing?.plan?.exit ?? m.next;

/** Who gives way to whom in the streets of one tile. */
export class Oncoming {
  private readonly courses = new Map<CraftType, Map<number, Course>>();
  private readonly limits = new Map<Mover, number>();
  /** Road ahead until someone has to give way, m. */
  private readonly rooms = new Map<Mover, number>();
  private readonly rights = new PerLine<Right>();
  private readonly waits = new PerLine<Wait>();
  private readonly retreats = new Map<Mover, Retreat>();
  /** Who keeps someone out of the street it wants into, as they stand where it comes round. */
  private readonly keptOut = new Map<Mover, { by: Set<Mover>; step: number }>();
  /** Who stands and lets someone come out of the stretch ahead first. */
  private readonly awaits = new Map<Mover, Set<Mover>>();
  /** Those who wait for one who waits for them, and who of the two gives in. */
  private readonly locked = new Map<Mover, Map<Mover, Lock>>();
  /** Those at a junction who want into a line that is taken, by the line and direction. */
  private readonly knocks = new Map<number, Knock[]>();
  private readonly streets = new Map<number, Street>();
  /** Until when a vehicle goes on as if there were nobody, or asks for nothing, s. */
  private readonly free = new WeakMap<Mover, number>();
  private readonly passed = new WeakMap<Mover, number>();
  /** Since when one that backs out finds no room, and when it gave that up. */
  private readonly failed = new WeakMap<Mover, number>();
  /** Since when one that is out to overtake stands there, by step so far, s. */
  private readonly stuck = new Map<Mover, { since: number; step: number }>();
  private step = 0;

  constructor(private readonly life: TileLife) {}

  /** What stands by the streets has changed, so lanes run differently. */
  reground(): void {
    this.courses.clear();
  }

  /** Once per step, when everyone's place on their line is known. */
  prepare(): void {
    this.step++;
    this.limits.clear();
    this.rooms.clear();
    this.streets.clear();
    this.awaits.clear();
    this.gather();
    for (const list of this.knocks.values()) list.length = 0;
    for (const street of this.streets.values()) this.arbitrate(street);
    const { step } = this;
    this.rights.drop((right, m) => {
      if (right.step === step) return false;
      this.thank(m, right);
      return true;
    });
    // Whoever waits for a light or the junction as well doesn't ask every time, but keeps its place.
    this.waits.drop((wait) => this.life.time - wait.seen > MEET.lapse);
    for (const [m, retreat] of this.retreats) {
      if (retreat.step === step) continue;
      this.retreats.delete(m);
      // Nobody is left to make way for.
      if (retreat.backs) m.roadBackoff = undefined;
    }
    for (const [m, { step: last }] of this.stuck) if (last !== step) this.stuck.delete(m);
    for (const [m, { step: last }] of this.keptOut) if (last < step - 1) this.keptOut.delete(m);
    this.unlock();
  }

  /**
   * Two may wait at either end of a corner where they don't fit past each other, each for the street
   * or the junction that the other stands in, and neither can back out of it. After a while one of
   * them turns back, or the other where that one has no room to.
   */
  private unlock() {
    const { step, life } = this;
    const waitsFor = (m: Mover, other: Mover) =>
      !!this.keptOut.get(m)?.by.has(other) ||
      !!this.awaits.get(m)?.has(other) ||
      !!life.junctionTable?.waitsFor(m, other);
    for (const [m, { by }] of this.keptOut)
      for (const other of by) {
        if (!waitsFor(other, m)) continue;
        const gives = this.givesIn(m, other);
        for (const [one, two] of [
          [m, other],
          [other, m],
        ] as const) {
          let locks = this.locked.get(one);
          if (!locks) this.locked.set(one, (locks = new Map<Mover, Lock>()));
          const since = locks.get(two)?.since ?? life.time;
          locks.set(two, { since, step, gives: gives === (one === m) });
        }
      }
    for (const [m, locks] of this.locked) {
      for (const [other, { step: last }] of locks) if (last < step) locks.delete(other);
      if (!locks.size) this.locked.delete(m);
      // Nobody turns round in a junction: it backs out of there first.
      else if (this.gaveUp(m) && this.inJunction(m)) life.askBack(m);
    }
  }
  private inJunction(m: Mover): boolean {
    return [...(this.life.junctionTable?.holds(m) ?? [])].some((hold) => hold.inside);
  }
  /** Of two, whoever has room to, is not in the junction yet, is shorter, or came later. */
  private givesIn(m: Mover, other: Mover): boolean {
    if (isUrgent(m) || m.service) return false;
    if (isUrgent(other) || other.service) return true;
    const cornered = (one: Mover) =>
      this.life.time - (this.failed.get(one) ?? -Infinity) < MEET.retry;
    return (
      (Number(cornered(m)) - Number(cornered(other)) ||
        Number(this.inJunction(m)) - Number(this.inJunction(other)) ||
        VEHICLES[m.vehicle!].length - VEHICLES[other.vehicle!].length ||
        m.rank - other.rank) < 0
    );
  }
  /** Whether one has waited long enough for somebody who waits for it too. */
  private gaveUp(m: Mover): boolean {
    return !m.maneuver && !m.service && !isUrgent(m) && !!this.givesUpFor(m);
  }
  private givesUpFor(m: Mover): Mover | undefined {
    const locks = this.locked.get(m);
    if (locks)
      for (const [other, { since, gives }] of locks)
        if (this.life.time - since >= MEET.locked * (gives ? 1 : 2)) return other;
    return undefined;
  }
  /** Whether one turns back just now, as soon as there is room. */
  turnsBack(m: Mover): boolean {
    return this.gaveUp(m) && !this.inJunction(m);
  }
  /** It has: whoever wanted to come through may thank it. */
  turned(m: Mover): void {
    const other = this.givesUpFor(m);
    if (!other) return;
    this.locked.delete(m);
    this.keptOut.delete(m);
    this.life.overtakes.turn(other, m);
  }

  /** Has a vehicle slow down and stop where it gives way. Returns whether it stands held there. */
  vehicleLimit(m: Mover, dt: number, out: MotionLimit, diagnostics?: LifeDiagnostics): boolean {
    const stop = this.limits.get(m);
    // Who was asked to back up where it stands does so.
    if (stop === undefined || m.roadBackoff !== undefined) return false;
    const { perMeter: pm } = this.life;
    out.target = Math.min(out.target, approach(stop * pm, 0, kinematicsOf(m.vehicle).brake * pm));
    out.cap = Math.min(out.cap, (stop * pm) / dt);
    if (!this.holds(m)) return false;
    diagnostics?.hold(m, 'narrow');
    return true;
  }
  /** Whether it waits for someone to come out, which is nothing to turn round for. */
  holds(m: Mover): boolean {
    return (this.limits.get(m) ?? Infinity) <= MEET.held;
  }

  /** Whether it stops for someone before a place so far ahead, m: it can't use a junction there. */
  holdsBefore(m: Mover, ahead: number): boolean {
    return (this.limits.get(m) ?? Infinity) < ahead;
  }

  /** Road ahead of a vehicle until it has to give way or take a turn, m. */
  room(m: Mover): number {
    return this.rooms.get(m) ?? Infinity;
  }

  /**
   * Whether `m` must wait short of a junction: whoever comes against it beyond the exit doesn't fit
   * past it there, and there is no room to wait before that. It is among those who want to go, so it
   * gets its turn too, also when it is `held` at an earlier junction, as it can't wait in between.
   */
  entryBlocked(m: Mover, movement: Movement, held = false): boolean {
    const { exit, junction, ahead } = movement;
    const street = this.streets.get(exit.line);
    if (!street || !m.vehicle) return false;
    const side: Side = exit.out === 1 ? 0 : 1;
    const { perMeter: pm } = this.life,
      along = exit.along / pm,
      half = VEHICLES[m.vehicle].length / 2;
    const course = this.courseOf(m, exit.line, exit.out);
    const enters = this.entering(m, movement);
    // Right after the junction, as it would wait there.
    const room = junction.radius / pm + half + FOLLOW.minGap;
    const ghost: Driver = {
      m,
      side,
      course,
      half,
      v: 0,
      lo: along - half,
      hi: along + half,
      // Round a corner it swings out over its first metres.
      enters,
      aside:
        !enters && movement.inHx * movement.outHx + movement.inHy * movement.outHy < MEET.straight
          ? -MEET.swing
          : 0,
      still: 2 * half,
      pending: 0,
      outside: true,
      committed: false,
      leaving: false,
      knocks: false,
      stands: false,
      passes: false,
    };
    let taken = false;
    const by = new Set<Mover>();
    for (const other of street.drivers) {
      if (other.side === side || other.m === m) continue;
      const stretch =
        side === 0 ? this.scan(street, ghost, other, 1) : this.scan(street, other, ghost, -1);
      if (!stretch || this.waitBefore(exit.line, ghost, stretch) >= room) continue;
      taken = true;
      if (this.inside(other, stretch)) by.add(other.m);
    }
    if (by.size) this.keptOut.set(m, { by, step: this.step });
    if (!taken || (this.free.get(m) ?? 0) > this.life.time) return false;
    const allowed = this.rights.get(exit.line, m)?.side === side;
    if (!held && ahead / pm > this.notice(m, Math.max(0, (m.v ?? m.speed) / pm))) return !allowed;
    const at = Math.hypot((exit.x ?? junction.x) - m.x, (exit.y ?? junction.y) - m.y) / pm;
    const key = exit.line * 2 + (exit.out === 1 ? 1 : 0);
    const list = this.knocks.get(key) ?? [];
    list.push({ m, at: along - exit.out * at, aside: ghost.aside, enters });
    this.knocks.set(key, list);
    return !allowed;
  }

  /** How far left one reaches over the street it turns into at a junction. */
  private entering(m: Mover, { line, dir, exit }: Movement): Swept | undefined {
    return this.life.turnSweep(m, line * 2 + (dir === 1 ? 1 : 0), exit.line * 2 + (exit.out === 1 ? 0 : 1))?.out; // prettier-ignore
  }

  /** Whether a line is one that vehicles share both ways, and nothing else rules there. */
  private shared(line: number): boolean {
    const { life } = this;
    if (line < 0 || life.geo.oneway?.[line] || life.geo.kinds[line]! > LifeLine.roadMinor)
      return false;
    const middle = life.lineLength(line) / 2;
    return !life.narrows?.near(line, middle, middle);
  }

  private courseOf(m: Mover, line: number, dir: 1 | -1): Course {
    const { life } = this,
      vehicle = m.vehicle!,
      lanes = VEHICLES[vehicle].curb ? 1 : life.directionalLanes(line).count,
      preference = m.chosenLane ?? m.lane,
      lane = Math.min(lanes - 1, Math.floor(preference * lanes));
    const key = line * 2 + (dir === 1 ? 1 : 0) + lane / (lanes + 1);
    let known = this.courses.get(vehicle);
    if (!known) this.courses.set(vehicle, (known = new Map<number, Course>()));
    let course = known.get(key);
    if (!course) {
      const { lane: spec, bend } = life.laneOn(vehicle, line, dir, preference);
      const samples =
        Math.floor(life.lineLength(line) / life.perMeter / LANE_BEND.sampleM + 1e-9) + 1;
      const left = bend
        ? laneSweep(spec, bend)
        : new Float32Array(samples).fill(spec.base - spec.width / 2);
      course = { left, least: Math.min(...left), base: spec.base, bend };
      known.set(key, course);
    }
    return course;
  }

  /** Everyone on the lines that have traffic both ways, and those about to drive into them. */
  private gather() {
    const { life } = this,
      { perMeter: pm, movers } = life;
    const add = (
      line: number,
      dir: 1 | -1,
      m: Mover,
      at: number,
      outside = false,
      committed = false,
    ): Driver => {
      let street = this.streets.get(line);
      if (!street) {
        street = { line, total: life.lineLength(line) / pm, drivers: [], stretches: [] };
        this.streets.set(line, street);
      }
      const half = VEHICLES[m.vehicle!].length / 2;
      const driver: Driver = {
        m,
        side: dir === 1 ? 0 : 1,
        course: this.courseOf(m, line, dir),
        half,
        v: Math.max(0, (m.v ?? m.speed) / pm),
        lo: at - half,
        hi: at + half,
        aside: 0,
        still: 0,
        pending: 0,
        outside,
        committed,
        leaving: false,
        knocks: false,
        passes: false,
        stands: m === life.inspected || emergencyParked(m) || life.scenes.held(m),
      };
      street.drivers.push(driver);
      return driver;
    };
    for (const group of life.trafficGroups.values())
      for (const i of group) {
        const m = movers[i]!;
        if (m.kind !== 'vehicle' || !m.vehicle) continue;
        if (this.shared(m.line)) {
          const at = life.alongLine(m) / pm;
          const driver = add(m.line, m.dir, m, at),
            own = m.dir === 1 ? at : life.lineLength(m.line) / pm - at,
            next = exitOf(m);
          this.setAside(driver, life.offsets[i]!, m, at);
          for (const { inside } of life.junctionTable?.holds(m) ?? []) driver.leaving ||= inside;
          if (next !== undefined && next >= 0 && life.lineLength(m.line) / pm - own < MEET.look)
            driver.leaves = life.turnSweep(m, m.line * 2 + (m.dir === 1 ? 1 : 0), next)?.in;
          if (m.came !== undefined && m.came >= 0 && own < MEET.queue)
            driver.enters = life.turnSweep(m, m.came, m.line * 2 + (m.dir === 1 ? 0 : 1))?.out;
        }
        // On its way in: past the junction's stop line it can't wait any more.
        let known = false;
        for (const hold of life.junctionTable?.holds(m) ?? []) {
          const { exit, junction } = hold.movement;
          if (exit.line === (exitOf(m) ?? -1) >> 1) known = true;
          if (exit.line === m.line || (!hold.inside && hold.since === undefined)) continue;
          if (!this.shared(exit.line)) continue;
          const at = Math.hypot((exit.x ?? junction.x) - m.x, (exit.y ?? junction.y) - m.y) / pm;
          const driver = add(exit.line, exit.out, m, exit.along / pm - exit.out * at, true, hold.inside); // prettier-ignore
          driver.enters = this.entering(m, hold.movement);
        }
        const code = exitOf(m);
        if (known || code === undefined || code < 0 || code >> 1 === m.line) continue;
        const left = (m.dir === 1 ? life.lineLength(m.line) - life.alongLine(m) : life.alongLine(m)) / pm; // prettier-ignore
        if (left > MEET.look / 2 || !this.shared(code >> 1)) continue;
        const vertex = life.geo.starts[m.line + (m.dir === 1 ? 1 : 0)]! - (m.dir === 1 ? 1 : 0),
          entry = life.directedExit(code, vertex);
        // One that is in the junction already, as it drove in from another tile, can't wait either.
        const x = life.geo.coords[vertex * 2]!,
          y = life.geo.coords[vertex * 2 + 1]!,
          committed = [...(life.junctionTable?.holds(m) ?? [])].some(
            ({ inside, movement: { junction } }) =>
              inside && Math.hypot(junction.x - x, junction.y - y) <= junction.radius,
          );
        const driver = add(code >> 1, entry.dir, m, entry.along / pm - entry.dir * left, true, committed); // prettier-ignore
        driver.enters = life.turnSweep(m, m.line * 2 + (m.dir === 1 ? 1 : 0), code)?.out;
      }
    const total = (line: number) => life.lineLength(line) / pm;
    for (const [key, list] of this.knocks) {
      const line = key >> 1;
      if (!list.length || !this.shared(line)) continue;
      for (const { m, at, aside, enters } of list) {
        const there =
          this.streets.get(line)?.drivers.find((d) => d.m === m) ??
          add(line, key & 1 ? 1 : -1, m, at, true);
        there.knocks = true;
        there.enters ??= enters;
        if (!aside || there.aside) continue;
        // As far as it swings out where it comes in.
        there.aside = aside;
        there.still = 2 * there.half + (key & 1 ? Math.max(0, -at) : Math.max(0, at - total(line)));
      }
    }
  }

  /** How far out of its lane one is, and how much road it needs to be back in it. */
  private setAside(driver: Driver, offset: number, m: Mover, at: number) {
    const { course, side } = driver,
      { life } = this;
    const own = side === 0 ? at : life.lineLength(m.line) / life.perMeter - at;
    const lane = course.base + (course.bend ? bendAt(course.bend, own) : 0);
    const aside = offset - lane;
    const back = life.passing.back(m);
    if (back !== undefined) {
      const shift = m.maneuver?.kind === 'pass' ? (m.maneuver.shift ?? 0) : 0;
      driver.passes = true;
      driver.aside = Math.min(aside, shift);
      driver.pending = aside - driver.aside;
      driver.still = Math.max(0, back - own - driver.half);
    } else if (Math.abs(aside) > MEET.noise) {
      driver.aside = aside;
      driver.still = aside < 0 ? MEET.back : 0;
    }
  }

  /** How far left one reaches at a place on the line, m right of the middle its own way. */
  private reach(d: Driver, i: number, n: number): number {
    const { left } = d.course,
      own = Math.max(0, Math.min(left.length - 1, d.side === 0 ? i : n - 1 - i));
    const at = Math.min(
      left[own]!,
      d.enters?.left[own] ?? Infinity,
      d.leaves?.left[left.length - 1 - own] ?? Infinity,
    );
    if (!d.aside) return at;
    const place = i * LANE_BEND.sampleM;
    const out =
      d.side === 0
        ? place >= d.lo - 1 && place <= d.hi + d.still
        : place <= d.hi + 1 && place >= d.lo - d.still;
    return out ? at + d.aside : at;
  }

  /** The furthest left one reaches anywhere on the line. */
  private leastOf(d: Driver): number {
    const { leaves, enters } = d;
    return Math.min(
      d.course.least + Math.min(0, d.aside),
      leaves?.least ?? Infinity,
      enters?.least ?? Infinity,
    );
  }

  /** So near a stretch or a junction, m, someone asks for its turn there. */
  private notice(m: Mover, v: number): number {
    return (v * v) / (2 * kinematicsOf(m.vehicle).brake) + v * MEET.notice + MEET.near;
  }

  /** Whether two that come at each other aren't past yet, and may not fit side by side somewhere. */
  private meet(a: Driver, b: Driver): boolean {
    return b.hi > a.lo && this.leastOf(a) + this.leastOf(b) < MEET.gap;
  }

  /**
   * The stretch between `a`, who goes the way the line runs, and `b` against it where they don't fit
   * side by side: the first from `a` (1) or from `b` (-1), or after a place on their way. Where one
   * can't wait between two of them they count as one.
   */
  private scan(
    street: Street,
    a: Driver,
    b: Driver,
    way: 1 | -1,
    after = way === 1 ? a.lo : b.hi,
  ): Stretch | undefined {
    if (!this.meet(a, b)) return;
    const n = a.course.left.length;
    const first = Math.max(0, Math.ceil(way === 1 ? after : a.lo)),
      last = Math.min(n - 1, Math.floor(way === 1 ? b.hi : after));
    const pocket = 2 * Math.max(a.half, b.half) + 2 * MEET.clear;
    let from = -1,
      to = -1;
    for (let i = way === 1 ? first : last; i >= first && i <= last; i += way) {
      if (this.reach(a, i, n) + this.reach(b, i, n) >= MEET.gap) {
        if (from >= 0 && Math.abs(i - to) >= pocket) break;
        continue;
      }
      if (from < 0) from = i;
      to = i;
    }
    if (from < 0) return;
    return { a, b, from: Math.min(from, to) - 0.5, to: Math.max(from, to) + 0.5 };
  }

  /** From the nose of a driver to where a span begins for it, and to where it ends, m. */
  private before = (d: Driver, s: Span) => (d.side === 0 ? s.from - d.hi : d.lo - s.to);
  private inside = (d: Driver, s: Span) =>
    this.before(d, s) < -MEET.past && (d.side === 0 ? d.lo < s.to : d.hi > s.from);

  /**
   * How far a driver has to where it can wait before a span, m: at the stop before the rails if it
   * would stand on them otherwise, which is less than nothing where it is past that already.
   */
  private waitBefore(line: number, d: Driver, s: Span): number {
    const nose = d.side === 0 ? s.from - MEET.clear : s.to + MEET.clear,
      at = this.life.railCrossings.waitingPlace(line, d.side === 0 ? 1 : -1, nose, 2 * d.half);
    return d.side === 0 ? at - d.hi : d.lo - at;
  }

  private arbitrate(street: Street) {
    const { drivers, stretches } = street;
    // Where even the two that reach over furthest fit side by side there is nothing to settle.
    const least = [Infinity, Infinity];
    for (const d of drivers) least[d.side] = Math.min(least[d.side]!, this.leastOf(d));
    if (least[0]! + least[1]! >= MEET.gap + 1e-6) return;
    const sides = [0, 1].map((side) => drivers.filter((d) => d.side === side)) as [
      Driver[],
      Driver[],
    ];
    const now = this.life.time;
    const own = new Map<Driver, Stretch[]>();
    for (const a of sides[0])
      for (const b of sides[1]) {
        // Two who both wait at a junction to turn in would stand there for good, however far apart.
        const far = b.lo - a.hi > MEET.look && !(a.knocks && b.knocks);
        if (a.m === b.m || far || !this.meet(a, b)) continue;
        for (const way of [1, -1] as const) {
          const d = way === 1 ? a : b;
          let next = this.scan(street, a, b, way);
          while (next) {
            stretches.push(next);
            (own.get(d) ?? own.set(d, []).get(d)!).push(next);
            // Out of the one it is in, it comes to the next.
            if (!this.inside(d, next)) break;
            next = this.scan(street, a, b, way, way === 1 ? next.to + 1 : next.from - 1);
          }
        }
      }
    if (!stretches.length) return;
    // Whoever can't go round the corner before someone who waits there has gone lets that one out.
    const letsOut = (d: Driver) => {
      const by = this.keptOut.get(d.m)?.by;
      return (
        !!by &&
        !d.committed &&
        (own.get(d) ?? []).some((s) => {
          const other = s.a === d ? s.b : s.a;
          return other.knocks && by.has(other.m) && !this.inside(d, s);
        })
      );
    };
    for (const d of drivers) if (letsOut(d)) this.rights.delete(street.line, d.m);
    this.keepRights(street, now);
    // Two that are in there from both ends: one goes back out.
    const facing = stretches.filter(
      (s) => !s.a.passes && !s.b.passes && this.inside(s.a, s) && this.inside(s.b, s),
    );
    if (facing.length) this.partWays(street, facing, sides, now);
    for (const s of stretches)
      if ((s.a.passes || s.b.passes) && this.inside(s.a, s) && this.inside(s.b, s))
        this.letIn(street, s, now);

    /** What a driver has to have for itself next, all of it that it can't wait in. */
    const blockOf = (d: Driver, list: readonly Stretch[]) => {
      let block: Span | undefined;
      const sorted = [...list].sort((s, t) => this.before(d, s) - this.before(d, t));
      for (const s of sorted) {
        if (this.inside(d, s)) continue;
        if (!block) block = { from: s.from, to: s.to };
        else if (
          this.waitBefore(street.line, d, s) <
          (d.side === 0 ? block.to - d.hi : d.lo - block.from) + 2 * d.half + MEET.clear
        ) {
          block.from = Math.min(block.from, s.from);
          block.to = Math.max(block.to, s.to);
        }
      }
      return block;
    };
    type Ask = {
      d: Driver;
      list: Stretch[];
      block: Span;
      ahead: number;
      waited: number;
      late: boolean;
      had: boolean;
    };
    const asks: Ask[] = [];
    for (const [d, list] of own) {
      this.rooms.set(
        d.m,
        Math.max(0, Math.min(...list.map((s) => (this.inside(d, s) ? 0 : this.before(d, s))))),
      );
      const block = blockOf(d, list);
      if (!block) continue;
      const ahead = this.waitBefore(street.line, d, block) + MEET.clear,
        brake = kinematicsOf(d.m.vehicle).brake,
        right = this.rights.get(street.line, d.m);
      const late = (d.v * d.v) / (2 * brake * MEET.hardBrake) > ahead + MEET.past;
      if (
        d.stands ||
        (this.free.get(d.m) ?? 0) > now ||
        (this.passed.get(d.m) ?? 0) > now ||
        this.retreats.has(d.m) ||
        (!d.knocks && ahead > this.notice(d.m, d.v))
      )
        continue;
      const wait = this.waits.get(street.line, d.m);
      const waited = wait ? now - wait.since : 0;
      asks.push({ d, list, block, ahead, waited, late, had: !!right });
    }
    const patient = (ask: Ask) => (ask.waited >= MEET.patience ? ask.waited : 0);
    asks.sort(
      (x, y) =>
        Number(y.had) - Number(x.had) ||
        Number(isUrgent(y.d.m)) - Number(isUrgent(x.d.m)) ||
        Number(y.d.committed) - Number(x.d.committed) ||
        Number(y.late) - Number(x.late) ||
        patient(y) - patient(x) ||
        x.ahead / Math.max(1, x.d.v) - y.ahead / Math.max(1, y.d.v) ||
        x.d.m.rank - y.d.m.rank,
    );
    const claims: (Span & { side: Side })[] = [];
    for (const { d, list, block, waited, late, had } of asks) {
      const against = list.filter((s) => overlap(s, block));
      const otherOf = (s: Stretch) => (s.a === d ? s.b : s.a);
      const taken = against.some((s) => {
        const other = otherOf(s),
          right = this.rights.get(street.line, other.m);
        return this.inside(other, s) || (!!right && overlap(right, s));
      });
      const must = late || d.committed,
        full =
          !must &&
          (letsOut(d) || this.beyondFull(street, d, block) || this.behind(street, d, block));
      const claimed = !had && claims.some((c) => c.side !== d.side && overlap(c, block));
      if (!taken && (must || (!full && !claimed))) {
        const right = this.rights.get(street.line, d.m);
        this.rights.set(street.line, d.m, {
          side: d.side,
          from: Math.min(block.from, right?.from ?? Infinity),
          to: Math.max(block.to, right?.to ?? -Infinity),
          since: right?.since ?? now,
          stood: right?.stood ?? now,
          step: this.step,
          waited: right?.waited,
        });
        this.waits.delete(street.line, d.m);
        continue;
      }
      if (!full && waited >= MEET.patience) claims.push({ ...block, side: d.side });
      if (taken && (d.knocks || d.committed || d.leaving) && waited >= MEET.patience)
        this.letOut(
          street,
          sides,
          d,
          against.filter((s) => this.inside(otherOf(s), s)),
          now,
        );
      const since = this.waits.get(street.line, d.m)?.since ?? now;
      this.waits.set(street.line, d.m, { since, seen: now });
      // The queue that the other stands in may wait for the very corner that one of ours is in.
      const { service } = d.m,
        enough = !service?.goes ? 'enough' : this.inJunction(d.m) ? 'corner' : 'called';
      if (waited > MEET[enough]) {
        // Whatever keeps the other in there won't let it out: go and see.
        this.free.set(d.m, now + MEET.rest);
        this.waits.delete(street.line, d.m);
      }
    }
    for (const [d, list] of own) {
      if (d.passes || (this.free.get(d.m) ?? 0) > now || this.retreats.has(d.m)) continue;
      const right = this.rights.get(street.line, d.m);
      for (const s of list) {
        if (this.inside(d, s) || (right && overlap(right, s))) continue;
        const wait = this.waitBefore(street.line, d, s),
          other = s.a === d ? s.b : s.a;
        const theirs = this.rights.get(street.line, other.m);
        if (wait <= MEET.held && d.v < MEET.standing)
          (this.awaits.get(d.m) ?? this.awaits.set(d.m, new Set()).get(d.m)!).add(other.m);
        if (theirs && d.v < MEET.standing) theirs.waited = d.m;
        this.stop(d, wait > -MEET.past ? wait : this.before(d, s) - MEET.clear);
      }
    }
  }

  /** Have someone stop in so many m, or as soon after as it can. */
  private stop({ m, v }: Driver, metres: number) {
    const least = (v * v) / (2 * kinematicsOf(m.vehicle).brake * MEET.hardBrake);
    this.limits.set(m, Math.min(Math.max(least, metres), this.limits.get(m) ?? Infinity));
  }

  /** Forget the right of whoever is through, went elsewhere, or doesn't use it. */
  private keepRights({ line, drivers, stretches }: Street, now: number) {
    for (const d of drivers) {
      const right = this.rights.get(line, d.m);
      if (!right || right.step === this.step || right.side !== d.side) continue;
      const through = d.side === 0 ? d.lo >= right.to : d.hi <= right.from;
      if (through || d.stands) {
        if (through) this.thank(d.m, right);
        continue;
      }
      if (d.v > MEET.standing) right.stood = now;
      // Whoever is in the junction already has nowhere else to be.
      if (
        !d.committed &&
        now - right.stood > (d.outside ? MEET.through : MEET.dawdle) &&
        !stretches.some((s) => (s.a === d || s.b === d) && this.inside(d, s))
      ) {
        this.passed.set(d.m, now + MEET.next);
        continue;
      }
      right.step = this.step;
    }
    // Only those kept above count from here on.
    for (const d of drivers) {
      if (this.rights.get(line, d.m)?.step !== this.step) this.rights.delete(line, d.m);
    }
  }

  /** One is by whoever waited for it, who may get a wave. */
  private thank(m: Mover, { waited }: Right) {
    if (waited && Math.hypot(m.x - waited.x, m.y - waited.y) < MEET.thanks * this.life.perMeter)
      this.life.overtakes.turn(m, waited);
  }

  /** Whether someone who stands beyond a stretch would keep a driver from getting out of it. */
  private beyondFull({ drivers, total }: Street, d: Driver, block: Span): boolean {
    const out = d.side === 0 ? block.to : block.from;
    // At the end of the street they queue for the junction in there: they can't do that elsewhere.
    if (d.side === 0 ? total - out < MEET.queue : out < MEET.queue) return false;
    return drivers.some(
      (o) =>
        o !== d &&
        o.side === d.side &&
        o.v < MEET.crawl &&
        (d.side === 0
          ? o.lo > d.hi && o.lo < out + 2 * d.half + FOLLOW.minGap + MEET.clear
          : o.hi < d.lo && o.hi > out - 2 * d.half - FOLLOW.minGap - MEET.clear),
    );
  }

  /** Whether someone stands before a stretch, in front of a driver, who hasn't the right to go on. */
  private behind({ line, drivers }: Street, d: Driver, block: Span): boolean {
    return drivers.some((o) => {
      if (o === d || o.side !== d.side || o.v >= MEET.crawl) return false;
      if (this.before(o, block) < -MEET.past || this.before(o, block) >= this.before(d, block))
        return false;
      const right = this.rights.get(line, o.m);
      return !right || !overlap(right, block);
    });
  }

  /**
   * Some are in the same stretch from both ends. They stop short of each other, and the side that has
   * less far to go and fewer to take along backs out.
   */
  private partWays(street: Street, facing: Stretch[], sides: [Driver[], Driver[]], now: number) {
    // Each group of them by itself: those whose stretches overlap.
    const groups: (Span & { list: Stretch[] })[] = [];
    for (const s of facing) {
      const wide = this.widened(street, s);
      const joined: (typeof groups)[number] = { ...wide, list: [s] };
      for (let i = groups.length - 1; i >= 0; i--)
        if (overlap(groups[i]!, joined)) {
          const g = groups.splice(i, 1)[0]!;
          joined.from = Math.min(joined.from, g.from);
          joined.to = Math.max(joined.to, g.to);
          joined.list.push(...g.list);
        }
      groups.push(joined);
    }
    for (const group of groups) {
      const plans = ([0, 1] as const).map((side) => this.wayOut(street, group, sides[side], side));
      const backing = ([0, 1] as const).find((side) =>
        group.list.some((s) => this.retreats.get((side === 0 ? s.a : s.b).m)?.side === side),
      );
      let side: Side | undefined =
        backing !== undefined && plans[backing]!.cost < Infinity ? backing : undefined;
      if (side === undefined && Math.min(plans[0]!.cost, plans[1]!.cost) < Infinity)
        side = plans[0]!.cost <= plans[1]!.cost ? 0 : 1;
      for (const s of group.list) {
        const apart = s.b.lo - s.a.hi;
        if (side === undefined) continue;
        // Whoever goes on keeps off whoever backs out, who needs room to steer in front of it.
        this.stop(side === 0 ? s.b : s.a, apart - MEET.apart);
      }
      if (side === undefined) continue;
      for (const { d, to } of plans[side]!.moves) this.retreat(street.line, d, to, now);
    }
  }

  /**
   * Someone at a junction waits in vain for those who stand in the stretch beyond it: they queue for
   * that same junction, which whoever waits there keeps from clearing. They back out of its way.
   */
  private letOut(
    street: Street,
    sides: [Driver[], Driver[]],
    d: Driver,
    stretches: Stretch[],
    now: number,
  ) {
    if (!stretches.length) return;
    const others = stretches.map((s) => (s.a === d ? s.b : s.a));
    if (others.some((o) => !this.retreats.has(o.m) && o.v > MEET.standing)) return;
    const span = { from: Infinity, to: -Infinity };
    for (const s of stretches) {
      const wide = this.widened(street, s);
      span.from = Math.min(span.from, wide.from);
      span.to = Math.max(span.to, wide.to);
    }
    const side: Side = d.side === 0 ? 1 : 0,
      { moves, cost } = this.wayOut(street, span, sides[side], side);
    if (cost < Infinity) for (const move of moves) this.retreat(street.line, move.d, move.to, now);
  }

  /**
   * Someone comes at one who is out to overtake and is on the road it still needs. It stops as soon
   * as it can, and most of the time that is all it takes. Where they stand nose to nose, the one who
   * is out backs up until it has the road to steer back in, or the other does where it can't.
   */
  private letIn(street: Street, s: Stretch, now: number) {
    const gap = s.b.lo - s.a.hi;
    const out = [s.a, s.b].filter((d) => d.passes);
    for (const d of out) {
      const other = d === s.a ? s.b : s.a;
      // One that only pulls out lets whoever is still by it go first, and has reckoned with that.
      const n = d.course.left.length,
        by = Math.round((d.lo + d.hi) / 2 / LANE_BEND.sampleM);
      const over = this.reach(d, by, n) + d.pending + this.reach(other, by, n) < MEET.gap;
      if (over && !other.passes && !this.retreats.has(other.m))
        this.stop(other, gap - d.still - MEET.clear);
      if (d.v > MEET.standing) continue;
      const known = this.stuck.get(d.m);
      this.stuck.set(d.m, { since: known?.since ?? now, step: this.step });
    }
    const [first] = out;
    if (!out.every((d) => now - (this.stuck.get(d.m)?.since ?? now) >= MEET.nose)) return;
    const more = this.backIn(first!) + MEET.apart - gap;
    if (more <= 0) return;
    for (const d of [first!, first === s.a ? s.b : s.a]) {
      const to = d.side === 0 ? d.hi - more : d.lo + more;
      if (!this.canBack(street, d, to, now)) continue;
      this.retreat(street.line, d, to, now);
      return;
    }
  }

  /** The road one needs in front of it to steer back into its lane from a stand, m. */
  private backIn(d: Driver): number {
    return steerLength(d.aside, -(d.m.latYaw ?? 0), steerLimits(d.m.vehicle, 0));
  }

  /** Whether one can back up until its nose is at a place. */
  private canBack({ total, line }: Street, d: Driver, to: number, now: number): boolean {
    const { life } = this,
      { perMeter: pm } = life;
    const tail = d.side === 0 ? to - 2 * d.half : total - to - 2 * d.half,
      far = Math.abs((d.side === 0 ? d.hi : d.lo) - to),
      swept = d.side === 0 ? to - 2 * d.half + far / 2 : to + 2 * d.half - far / 2;
    return (
      !d.outside &&
      !d.stands &&
      tail >= 0.5 &&
      (this.failed.get(d.m) ?? -Infinity) <= now - MEET.retry &&
      !life.junctionIndex.near(line, swept * pm, (far / 2) * pm) &&
      !life.railCrossings.backsOnto(d.m, far * pm)
    );
  }

  /** All of a stretch, also what is behind the two in it. */
  private widened({ total }: Street, { a, b, from, to }: Stretch): Span {
    const n = a.course.left.length,
      pocket = 2 * Math.max(a.half, b.half) + 2 * MEET.clear;
    const clear = (i: number) => this.reach(a, i, n) + this.reach(b, i, n) >= MEET.gap;
    for (let i = Math.floor(from), free = 0; i >= 0 && free < pocket; i--)
      if (clear(i)) free++;
      else [from, free] = [i - 0.5, 0];
    for (let i = Math.ceil(to), free = 0; i < n && free < pocket; i++)
      if (clear(i)) free++;
      else [to, free] = [i + 0.5, 0];
    return { from: Math.max(0, from), to: Math.min(total, to) };
  }

  /** Where everyone of one side has to back to for the others to come out, and what that takes. */
  private wayOut(street: Street, span: Span, drivers: Driver[], side: Side, now = this.life.time) {
    const { total } = street;
    const moves: { d: Driver; to: number }[] = [];
    /** Places from here on are metres from where this side comes in. */
    const nose = (d: Driver) => (side === 0 ? d.hi : total - d.lo);
    let to = (side === 0 ? span.from : total - span.to) - MEET.clear,
      cost = 0;
    const line = drivers
      .filter((d) => nose(d) > to && (side === 0 ? d.lo < span.to : d.hi > span.from))
      .sort((c, d) => nose(d) - nose(c));
    // Those behind the last of them are only in the way where it backs into them.
    const behind = drivers.filter((d) => nose(d) <= to).sort((c, d) => nose(d) - nose(c));
    for (const d of [...line, ...behind]) {
      if (nose(d) <= to + MEET.past) break;
      // Nobody waits on the rails.
      const { railCrossings } = this.life,
        nosed = side === 0 ? to : total - to;
      const at = railCrossings.waitingPlace(street.line, side === 0 ? 1 : -1, nosed, 2 * d.half);
      to = side === 0 ? at : total - at;
      const far = nose(d) - to;
      if (!this.canBack(street, d, at, now)) cost = Infinity;
      cost = Math.max(cost, far) + MEET.each;
      if (isUrgent(d.m)) cost += 100;
      moves.push({ d, to: at });
      to -= 2 * d.half + FOLLOW.minGap;
    }
    return { moves, cost };
  }

  /** Back a vehicle up until its nose is at a place. */
  private retreat(line: number, d: Driver, to: number, now: number) {
    const { m, side } = d,
      { life } = this;
    const left = side === 0 ? d.hi - to : to - d.lo;
    if (left <= MEET.past) return;
    const known = this.retreats.get(m);
    const same = known?.line === line && known.side === side,
      since = same ? known.since : now;
    const retreat = { line, side, since, step: this.step, backs: same && known.backs };
    this.retreats.set(m, retreat);
    this.rights.forget(m);
    // Whoever makes way has not waited yet, or it would want the other out as soon as it has.
    this.waits.forget(m);
    if (d.v > MEET.standing) {
      this.stop(d, 0);
      return;
    }
    if (
      m.roadBackoff === undefined &&
      life.time - (life.cornered.get(m) ?? -Infinity) < MEET.again
    ) {
      // Something behind it is in the way: if that stays so, the others have to go back instead.
      if (now - since > MEET.stuck) this.failed.set(m, now);
      this.stop(d, 0);
      return;
    }
    // Bit by bit, for as long as someone wants to come out.
    m.roadBackoff = Math.min(left, ROAD_AVOID.room);
    if (!retreat.backs) this.life.overtakes.retreat(m);
    retreat.backs = true;
  }
}
