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
import { FOLLOW, kinematicsOf, MEET } from './config';
import type { LifeDiagnostics } from './diagnostics';
import { emergencyParked, isUrgent } from './emergency';
import { LifeLine } from './geometry';
import type { Movement } from './junctions';
import { bendAt, LANE_BEND, laneSweep } from './lane-clearance';
import { approach, type MotionLimit } from './motion';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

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
  /** It isn't on the line yet, and whether it can still wait elsewhere. */
  outside: boolean;
  committed: boolean;
  /** It stands at a junction, or is about to, for want of room beyond it. */
  knocks: boolean;
  /** It stays where it is for a while and wants nothing. */
  stands: boolean;
  /** It is out to overtake, and looked itself whether there is time before anyone comes. */
  passes: boolean;
};

/** A stretch between two who come at each other where they don't fit side by side. */
type Stretch = { a: Driver; b: Driver; from: number; to: number };

type Span = { from: number; to: number };
type Right = Span & { line: number; side: Side; since: number; stood: number; step: number };
type Wait = { line: number; since: number; seen: number };
type Retreat = { line: number; side: Side; to: number; since: number; step: number };
type Knock = { m: Mover; at: number; aside: number };

/** One line's traffic both ways, for a step. */
type Street = { line: number; total: number; drivers: Driver[]; stretches: Stretch[] };

const overlap = (a: Span, b: Span) => a.from < b.to && b.from < a.to;
const exitOf = (m: Mover) => m.routing?.plan?.exit ?? m.next;

/** Who gives way to whom in the streets of one tile. */
export class Oncoming {
  private readonly courses = new Map<CraftType, Map<number, Course>>();
  private readonly limits = new Map<Mover, number>();
  /** Road ahead until someone has to give way, m. */
  private readonly rooms = new Map<Mover, number>();
  private readonly rights = new Map<Mover, Right>();
  private readonly waits = new Map<Mover, Wait>();
  private readonly retreats = new Map<Mover, Retreat>();
  /** Those at a junction who want into a line that is taken, by the line and direction. */
  private readonly knocks = new Map<number, Knock[]>();
  private readonly streets = new Map<number, Street>();
  /** Until when a vehicle goes on as if there were nobody, or asks for nothing, s. */
  private readonly free = new WeakMap<Mover, number>();
  private readonly passed = new WeakMap<Mover, number>();
  /** Since when one that backs out finds no room, and when it gave that up. */
  private readonly failed = new WeakMap<Mover, number>();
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
    this.gather();
    for (const list of this.knocks.values()) list.length = 0;
    for (const street of this.streets.values()) this.arbitrate(street);
    const { step } = this;
    for (const [m, right] of this.rights) if (right.step !== step) this.rights.delete(m);
    // Whoever waits for a light or the junction as well doesn't ask every time, but keeps its place.
    for (const [m, wait] of this.waits)
      if (this.life.time - wait.seen > MEET.lapse) this.waits.delete(m);
    for (const [m, retreat] of this.retreats) if (retreat.step !== step) this.retreats.delete(m);
  }

  /** Has a vehicle slow down and stop where it gives way. Returns whether it stands held there. */
  vehicleLimit(m: Mover, dt: number, out: MotionLimit, diagnostics?: LifeDiagnostics): boolean {
    const stop = this.limits.get(m);
    if (stop === undefined) return false;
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

  /** Road ahead of a vehicle until it has to give way or take a turn, m. */
  room(m: Mover): number {
    return this.rooms.get(m) ?? Infinity;
  }

  /**
   * Whether `m` must wait short of a junction: whoever comes against it beyond the exit doesn't fit
   * past it there, and there is no room to wait before that. It is among those who want to go, so it
   * gets its turn too.
   */
  entryBlocked(m: Mover, movement: Movement): boolean {
    const { exit, junction, ahead } = movement;
    const street = this.streets.get(exit.line);
    if (!street || !m.vehicle) return false;
    const side: Side = exit.out === 1 ? 0 : 1;
    const { perMeter: pm } = this.life,
      along = exit.along / pm,
      half = VEHICLES[m.vehicle].length / 2;
    const course = this.courseOf(m, exit.line, exit.out);
    // Right after the junction, as it would wait there.
    const nose = junction.radius / pm + 2 * half + FOLLOW.minGap + MEET.clear;
    const ghost: Driver = {
      m,
      side,
      course,
      half,
      v: 0,
      lo: along - half,
      hi: along + half,
      // Round a corner it swings out over its first metres.
      aside:
        movement.inHx * movement.outHx + movement.inHy * movement.outHy < MEET.straight
          ? -MEET.swing
          : 0,
      still: 2 * half,
      outside: true,
      committed: false,
      knocks: false,
      stands: false,
      passes: false,
    };
    const taken = street.drivers.some((other) => {
      if (other.side === side || other.m === m) return false;
      const stretch =
        side === 0 ? this.scan(street, ghost, other, 1) : this.scan(street, other, ghost, -1);
      return !!stretch && (side === 0 ? stretch.from - along : along - stretch.to) < nose;
    });
    if (!taken || (this.free.get(m) ?? 0) > this.life.time) return false;
    const right = this.rights.get(m);
    const allowed = right?.line === exit.line && right.side === side;
    if (ahead / pm > this.notice(m, Math.max(0, (m.v ?? m.speed) / pm))) return !allowed;
    const at = Math.hypot((exit.x ?? junction.x) - m.x, (exit.y ?? junction.y) - m.y) / pm;
    const key = exit.line * 2 + (exit.out === 1 ? 1 : 0);
    const list = this.knocks.get(key) ?? [];
    list.push({ m, at: along - exit.out * at, aside: ghost.aside });
    this.knocks.set(key, list);
    return !allowed;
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
    const add = (line: number, dir: 1 | -1, m: Mover, at: number, more: Partial<Driver> = {}) => {
      let street = this.streets.get(line);
      if (!street) {
        street = { line, total: life.lineLength(line) / pm, drivers: [], stretches: [] };
        this.streets.set(line, street);
      }
      const half = VEHICLES[m.vehicle!].length / 2;
      street.drivers.push({
        m,
        side: dir === 1 ? 0 : 1,
        course: this.courseOf(m, line, dir),
        half,
        v: Math.max(0, (m.v ?? m.speed) / pm),
        lo: at - half,
        hi: at + half,
        aside: 0,
        still: 0,
        outside: false,
        committed: false,
        knocks: false,
        passes: false,
        stands: m === life.inspected || emergencyParked(m) || life.scenes.held(m),
        ...more,
      });
    };
    for (const group of life.trafficGroups.values())
      for (const i of group) {
        const m = movers[i]!;
        if (m.kind !== 'vehicle' || !m.vehicle) continue;
        if (this.shared(m.line)) {
          const at = life.alongLine(m) / pm;
          add(m.line, m.dir, m, at);
          const driver = this.streets.get(m.line)!.drivers.at(-1)!;
          this.setAside(driver, life.offsets[i]!, m, at);
        }
        // On its way in: past the junction's stop line it can't wait any more.
        let known = false;
        for (const hold of life.junctionTable?.holds(m) ?? []) {
          const { exit, junction } = hold.movement;
          if (exit.line === (exitOf(m) ?? -1) >> 1) known = true;
          if (exit.line === m.line || (!hold.inside && hold.since === undefined)) continue;
          if (!this.shared(exit.line)) continue;
          const at = Math.hypot((exit.x ?? junction.x) - m.x, (exit.y ?? junction.y) - m.y) / pm;
          add(exit.line, exit.out, m, exit.along / pm - exit.out * at, {
            outside: true,
            committed: hold.inside,
          });
        }
        const code = exitOf(m);
        if (known || code === undefined || code < 0 || code >> 1 === m.line) continue;
        const left = (m.dir === 1 ? life.lineLength(m.line) - life.alongLine(m) : life.alongLine(m)) / pm; // prettier-ignore
        if (left > MEET.look / 2 || !this.shared(code >> 1)) continue;
        const vertex = life.geo.starts[m.line + (m.dir === 1 ? 1 : 0)]! - (m.dir === 1 ? 1 : 0),
          entry = life.directedExit(code, vertex);
        add(code >> 1, entry.dir, m, entry.along / pm - entry.dir * left, { outside: true });
      }
    const total = (line: number) => life.lineLength(line) / pm;
    for (const [key, list] of this.knocks) {
      const line = key >> 1;
      if (!list.length || !this.shared(line)) continue;
      for (const { m, at, aside } of list) {
        let there = this.streets.get(line)?.drivers.find((d) => d.m === m);
        if (!there) {
          add(line, key & 1 ? 1 : -1, m, at, { outside: true });
          there = this.streets.get(line)!.drivers.at(-1)!;
        }
        there.knocks = true;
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
      driver.still = Math.max(0, back - own - driver.half);
    } else if (Math.abs(aside) > MEET.noise) {
      driver.aside = aside;
      driver.still = aside < 0 ? MEET.back : 0;
    }
  }

  /** How far left one reaches at a place on the line, m right of the middle its own way. */
  private reach(d: Driver, i: number, n: number): number {
    const { left } = d.course,
      at = left[Math.max(0, Math.min(left.length - 1, d.side === 0 ? i : n - 1 - i))]!;
    if (!d.aside) return at;
    const place = i * LANE_BEND.sampleM;
    const out =
      d.side === 0
        ? place >= d.lo - 1 && place <= d.hi + d.still
        : place <= d.hi + 1 && place >= d.lo - d.still;
    return out ? at + d.aside : at;
  }

  /** So near a stretch or a junction, m, someone asks for its turn there. */
  private notice(m: Mover, v: number): number {
    return (v * v) / (2 * kinematicsOf(m.vehicle).brake) + v * MEET.notice + MEET.near;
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
    if (b.hi <= a.lo) return;
    if (a.course.least + b.course.least + Math.min(0, a.aside) + Math.min(0, b.aside) >= MEET.gap)
      return;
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

  private arbitrate(street: Street) {
    const { drivers, stretches } = street;
    const sides = [0, 1].map((side) => drivers.filter((d) => d.side === side)) as [
      Driver[],
      Driver[],
    ];
    if (!sides[0].length || !sides[1].length) return;
    const now = this.life.time;
    const own = new Map<Driver, Stretch[]>();
    for (const a of sides[0])
      for (const b of sides[1]) {
        if (a.m === b.m || b.lo - a.hi > MEET.look) continue;
        for (const [d, way] of [
          [a, 1],
          [b, -1],
        ] as const) {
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
    this.keepRights(street, now);
    // Two that are in there from both ends: one goes back out.
    const facing = stretches.filter(
      (s) => !s.a.passes && !s.b.passes && this.inside(s.a, s) && this.inside(s.b, s),
    );
    if (facing.length) this.partWays(street, facing, sides, now);

    /** What a driver has to have for itself next, all of it that it can't wait in. */
    const blockOf = (d: Driver, list: readonly Stretch[]) => {
      let block: Span | undefined;
      const sorted = [...list].sort((s, t) => this.before(d, s) - this.before(d, t));
      for (const s of sorted) {
        if (this.inside(d, s)) continue;
        if (!block) block = { from: s.from, to: s.to };
        else if (
          (d.side === 0 ? s.from - block.to : block.from - s.to) <
          2 * d.half + 2 * MEET.clear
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
      const ahead = this.before(d, block),
        brake = kinematicsOf(d.m.vehicle).brake,
        right = this.rights.get(d.m);
      const late = (d.v * d.v) / (2 * brake * MEET.hardBrake) > ahead + MEET.past;
      if (
        d.stands ||
        (this.free.get(d.m) ?? 0) > now ||
        (this.passed.get(d.m) ?? 0) > now ||
        this.retreats.has(d.m) ||
        (!d.knocks && ahead > this.notice(d.m, d.v))
      )
        continue;
      const wait = this.waits.get(d.m);
      const waited = wait?.line === street.line ? now - wait.since : 0;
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
          right = this.rights.get(other.m);
        return this.inside(other, s) || (right?.line === street.line && overlap(right, s));
      });
      const must = late || d.committed,
        full = !must && (this.beyondFull(street, d, block) || this.behind(street, d, block));
      const claimed = !had && claims.some((c) => c.side !== d.side && overlap(c, block));
      if (!taken && (must || (!full && !claimed))) {
        const right = this.rights.get(d.m);
        this.rights.set(d.m, {
          line: street.line,
          side: d.side,
          from: Math.min(block.from, right?.from ?? Infinity),
          to: Math.max(block.to, right?.to ?? -Infinity),
          since: right?.since ?? now,
          stood: right?.stood ?? now,
          step: this.step,
        });
        this.waits.delete(d.m);
        continue;
      }
      if (!full && waited >= MEET.patience) claims.push({ ...block, side: d.side });
      if (taken && d.knocks && waited >= MEET.patience)
        this.letOut(
          street,
          sides,
          d,
          against.filter((s) => this.inside(otherOf(s), s)),
          now,
        );
      const wait = this.waits.get(d.m);
      this.waits.set(d.m, {
        line: street.line,
        since: wait?.line === street.line ? wait.since : now,
        seen: now,
      });
      if (waited > MEET.enough) {
        // Whatever keeps the other in there won't let it out: go and see.
        this.free.set(d.m, now + MEET.rest);
        this.waits.delete(d.m);
      }
    }
    for (const [d, list] of own) {
      if (d.passes || (this.free.get(d.m) ?? 0) > now || this.retreats.has(d.m)) continue;
      const right = this.rights.get(d.m);
      for (const s of list) {
        if (this.inside(d, s) || (right?.line === street.line && overlap(right, s))) continue;
        this.stop(d, this.before(d, s) - MEET.clear);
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
      const right = this.rights.get(d.m);
      if (!right || right.step === this.step) continue;
      if (right.line !== line || right.side !== d.side) continue;
      const through = d.side === 0 ? d.lo >= right.to : d.hi <= right.from;
      if (through || d.stands) continue;
      if (d.v > MEET.standing) right.stood = now;
      if (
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
      const right = this.rights.get(d.m);
      if (right?.line === line && right.step !== this.step) this.rights.delete(d.m);
    }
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
      const right = this.rights.get(o.m);
      return right?.line !== line || !overlap(right, block);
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
      // Whoever is out there to overtake gets back in by itself: the others only stop for it.
      const passer = group.list.flatMap((s) => [s.a, s.b]).find((d) => this.overtakes(d));
      if (passer) {
        for (const s of group.list) {
          const other = s.a === passer ? s.b : s.a;
          if (!this.overtakes(other)) this.stop(other, (s.b.lo - s.a.hi) / 2 - MEET.apart);
        }
        continue;
      }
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

  private overtakes(d: Driver): boolean {
    return d.v > MEET.standing && this.life.passing.back(d.m) !== undefined;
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
  private wayOut(
    { total }: Street,
    span: Span,
    drivers: Driver[],
    side: Side,
    now = this.life.time,
  ) {
    const { life } = this,
      { perMeter: pm } = life;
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
      const tail = to - 2 * d.half,
        far = nose(d) - to;
      const swept = side === 0 ? tail + far / 2 : total - tail - far / 2;
      if (
        d.outside ||
        d.stands ||
        tail < 0.5 ||
        (this.failed.get(d.m) ?? -Infinity) > now - MEET.retry ||
        life.junctionIndex.near(d.m.line, swept * pm, (far / 2) * pm)
      )
        cost = Infinity;
      cost = Math.max(cost, far) + MEET.each;
      if (isUrgent(d.m)) cost += 100;
      // Whoever is over there for no need of its own gives way first.
      if (d.m.maneuver?.shift !== undefined) cost -= 50;
      moves.push({ d, to: side === 0 ? to : total - to });
      to = tail - FOLLOW.minGap;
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
    const since = known?.line === line && known.side === side ? known.since : now;
    this.retreats.set(m, { line, side, to, since, step: this.step });
    this.rights.delete(m);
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
    m.roadBackoff = left;
  }
}
