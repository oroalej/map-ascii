/**
 * How a vehicle gets past a slower or standing one on a street with one lane each way (SPEC.md §4):
 * it pulls out to the left over the middle while nobody comes the other way, and goes back to the
 * right once it is past. Streets with more lanes one way use those instead (`updateLane`).
 *
 * Before it pulls out a driver looks at the whole of it: the same steering and braking it will use
 * are run ahead for it, for whom it passes, who drives beyond them and who comes the other way. The
 * swept guard still admits every step, so this only decides who sets out, and who gives up.
 */
import { DRIVER, FOLLOW, kinematicsOf, LANE, laneOffset } from './config';
import { cruise } from './driving';
import { emergencyParked, isUrgent } from './emergency';
import { inTile, LifeLine } from './geometry';
import type { JunctionTable } from './junctions';
import { bendAt, bendClears } from './lane-clearance';
import { MAX_STEER_SLOPE, pullOutPace, clearLength, steerLimits, steerStep } from './lane-steer';
import { approach } from './motion';
import type { Mover, TileLife } from './simulate';
import { accelShare, eagerness } from './temperament';
import { VEHICLES, type CraftType } from './vehicles';

type Temper = {
  /** How long it puts up with someone a little slower, s, and how much faster it wants to go, m/s. */
  patience: number;
  gain: number;
  /** How fast it goes meanwhile at most, as a share of its own pace. */
  pace: number;
  /** What it leaves between it and whom it passes, and whoever comes, m. */
  side: number;
  meet: number;
};

export const PASSING = {
  kinds: {
    motorcycle: { patience: 0.8, gain: 0.8, pace: 1.4, side: 0.25, meet: 0.2 },
    car: { patience: 2, gain: 1, pace: 1.35, side: 0.35, meet: 0.4 },
    tricycle: { patience: 2, gain: 0.8, pace: 1.3, side: 0.35, meet: 0.4 },
    jeepney: { patience: 3, gain: 1.4, pace: 1.25, side: 0.35, meet: 0.4 },
    van: { patience: 2, gain: 1.1, pace: 1.3, side: 0.35, meet: 0.4 },
    // Long ones only go round someone who stands.
    bus: { patience: 4, gain: Infinity, pace: 1, side: 0.35, meet: 0.4 },
    truck: { patience: 4, gain: Infinity, pace: 1, side: 0.35, meet: 0.4 },
  } as Partial<Record<CraftType, Temper>>,
  /** To the far edge of the road, m. */
  edge: 0.1,
  /** What it rather leaves beside whom it passes, m, where the road is wide enough. */
  wide: 1.1,
  /** Past someone slow it needn't hurry: it goes so much faster than them, m/s, or at its own pace. */
  over: 4,
  /** So much faster than someone, m/s, it puts up with them for less. */
  hurry: 2,
  /** Past someone who stands it goes no faster than this, m/s. */
  beside: 6,
  /** So much further than whom it passes, m, it goes back in. */
  clear: 2,
  /** Road left between being back and a junction, lights, rails or the like, m. */
  before: 2,
  /** What is left between it and whoever comes once it is back: so many m, and s of both their speeds. */
  margin: { metres: 5, seconds: 0.7 },
  /** Whoever is out there already finishes with less of that. */
  committed: 0.4,
  /** It takes no longer than this, s, and gets past this many at once. */
  seconds: 14,
  most: 2,
  /**
   * It pulls out no sooner than so near them, m, s of their speed, and s of how fast it nears, so
   * that it is out by the time it would have to brake; round someone who stands from so much
   * further, as it takes the most road to at a crawl.
   */
  reach: { metres: 3.5, seconds: 1.5, nearing: 3, standing: 10 },
  /** Falling back it goes no slower than this, m/s, or it couldn't steer. */
  creep: 1,
  /** Behind whom it stands for so long, s, it gets past no more. */
  stuck: 2,
  /** Between two looks, s, before and meanwhile. */
  look: 0.4,
  watch: 0.25,
  /** After so many looks at which it won't work out any more it acts on that, not at the first doubt. */
  sure: 2,
  /**
   * Its follow distance while it pulls out, s, and how hard the one behind eases off for it, m/s²,
   * just too little for its brake lamps (lamps.ts).
   */
  headway: 0.2,
  ease: 0.7,
  /** How fast someone it passes who pulls away meanwhile is taken to, m/s². */
  gathers: 1,
  /** How much faster it slows to its own pace afterwards than whoever coasts. */
  settle: 3,
  /** Whom it passes gives way: it goes on at such a share of its pace, coasting down to it. */
  yields: 0.75,
  /** One so near whoever is ahead of it, m and s of its own speed, gets on no faster than them. */
  queue: { metres: 8, seconds: 2 },
  /** Someone out of sight beyond the edge of the tile comes this fast, m/s. */
  unseen: 8,
  /** Rain: how much more of the margins above. */
  rain: 1.5,
  /** One it doesn't know how long takes is back after so far, m. */
  unknown: 25,
} as const;

const STEP = 0.2;

/** What someone who passes has in mind. */
type Plan = {
  line: number;
  shift: number;
  /** Whom it passes, the nearest first. */
  passed: Mover[];
  /** How fast it goes, and how fast they may, m/s. */
  pace: number;
  theirs: number;
  /** Where it is back in its lane, m along its line the way it goes. */
  back: number;
  /** It won't work out after all, and it can still fall back behind them. */
  drop: boolean;
  /** Nor can it do that, so whom it passes makes room for it. */
  presses: boolean;
  /** The last step it was under way in. */
  seen: number;
  /** How long it has stood behind them, s. */
  stood: number;
  /** How many looks in a row it hasn't worked out. */
  doubts: number;
  scan: number;
};
/** Why it can't: too short a road, someone comes, no place to go back to, or no room beside them. */
type Why = 'road' | 'oncoming' | 'place' | 'side';
type Wish = { waited: number; scan: number; why?: Why };

/** Someone on the road as seen by whoever passes: m along its line the way it goes. */
type Other = {
  s: number;
  v: number;
  half: number;
  width: number;
  /** It stays where it is. */
  stands?: boolean;
  /** Its middle there, m right of the line's as whoever passes sees it. */
  at: (s: number) => number;
};
type Oncomer = Other & { speed: number; accel: number };

const half = (m: Mover) => VEHICLES[m.vehicle!].length / 2;
const exitOf = (m: Mover) => m.routing?.plan?.exit ?? m.next;

export class Passing {
  private readonly plans = new WeakMap<Mover, Plan>();
  private readonly wishes = new WeakMap<Mover, Wish>();
  /** Who is being passed, by whom. */
  private readonly by = new WeakMap<Mover, Mover>();
  private step = 0;

  constructor(private readonly life: TileLife) {}

  /** Once per step, before anyone looks at the others. */
  prepare(): void {
    this.step++;
  }

  /** What someone who leaves for another tile has in mind, its places counted from where it is. */
  handOver(m: Mover): Plan | undefined {
    const plan = this.planOf(m);
    this.plans.delete(m);
    return plan && { ...plan, back: plan.back - this.life.travelled(m) };
  }
  /** The same once it is here. Whom it passes may come over after it. */
  takeOver(m: Mover, plan: Plan | undefined): void {
    if (!plan || m.maneuver?.shift === undefined) return;
    const back = plan.back + this.life.travelled(m);
    this.plans.set(m, { ...plan, line: m.line, back, seen: this.step });
    for (const other of plan.passed) this.by.set(other, m);
  }

  /** Once per step for each vehicle, before it moves. */
  update(index: number, dt: number, table: JunctionTable): void {
    const m = this.life.movers[index]!;
    if (m.maneuver?.shift !== undefined) this.carryOn(index, dt, table);
    else if (m.maneuver) this.wishes.delete(m);
    else this.consider(index, dt, table);
  }

  /**
   * Where along its line, in metres the way it goes, a vehicle that is out over the middle expects
   * to be back in its own lane; undefined for whoever isn't.
   */
  back(m: Mover): number | undefined {
    if (m.maneuver?.shift === undefined) return;
    const at = this.life.travelled(m),
      plan = this.planOf(m);
    return Math.max(plan?.back ?? at + PASSING.unknown, at + half(m));
  }

  /**
   * How fast someone who passes goes, and whoever it passes, instead of `speed`, tile units per
   * second. Once back it slows to that again at its leisure: `coasting` is what that loses in a step.
   */
  pace(m: Mover, speed: number, coasting: number): number {
    const pm = this.life.perMeter;
    if (m.maneuver?.shift !== undefined) {
      const plan = this.planOf(m);
      if (!plan) return speed;
      // Once it is behind them it goes along with them until it is back.
      if (plan.drop) return Math.max(PASSING.creep, plan.theirs - 2) * pm;
      return plan.pace * pm;
    }
    if (this.plans.has(m)) {
      const v = m.v ?? speed;
      if (v > speed) return Math.max(speed, v - PASSING.settle * coasting);
      this.plans.delete(m);
    }
    const by = this.passer(m);
    if (!by) return speed;
    const plan = this.planOf(by)!,
      v = (by.v ?? 0) / pm;
    // Nobody waits for one that gets nowhere itself, or that falls back.
    if (plan.drop || v < 0.5) return speed;
    // One that is past but has no room yet to go back in gets it.
    const past = by.maneuver!.kind === 'pass' && this.ahead(m, by) > half(m) + half(by) + 1;
    const theirs = past || plan.presses ? Math.min(plan.theirs, v) - 1 : plan.theirs;
    // It only takes its foot off, unless the other has to get back in.
    const now = m.v ?? speed,
      least = plan.presses ? 0 : now - (past ? PASSING.ease / DRIVER.coast : 1) * coasting;
    return Math.min(speed, Math.max(0, least, theirs * pm));
  }

  /** Who passes `m` just now. Whoever is held, hidden or taken away meanwhile no longer does. */
  private passer(m: Mover): Mover | undefined {
    const by = this.by.get(m);
    if (!by) return;
    const plan =
      by.maneuver?.shift === undefined || by.line !== m.line ? undefined : this.planOf(by);
    if (!plan?.passed.includes(m)) {
      this.by.delete(m);
      return;
    }
    return this.step - plan.seen <= 1 ? by : undefined;
  }

  /**
   * Whether `a` has to stay behind `b`, who is further along the same way, where one of them passes;
   * undefined where the ordinary rules say so.
   */
  follows(a: Mover, b: Mover, offsetA: number, offsetB: number): boolean | undefined {
    const [pa, pb] = [a.maneuver, b.maneuver];
    if (pa?.shift === undefined && pb?.shift === undefined) return;
    const between = this.ahead(a, b) - half(a) - half(b);
    if (pa?.shift !== undefined) {
      if (pa.kind === 'return') return between > 0 ? undefined : this.touch(a, b, offsetA, offsetB);
      // It has to fit in again behind whoever is beyond those it passes.
      if (between > 0 && (pa.returning || !this.planOf(a)?.passed.includes(b))) return true;
      return this.touch(a, b, offsetA, offsetB);
    }
    if (pb!.kind === 'return') return;
    // Until it is beside someone it may come back, so whoever is behind it leaves it the room.
    const plan = this.planOf(b),
      first = plan?.passed[0];
    if (first && first !== a && this.ahead(b, first) > half(b) + half(first)) return true;
    return this.touch(a, b, offsetA, offsetB);
  }

  /** Whether `m` closes up behind `leader` to pull out, instead of keeping its distance. */
  closesUp(m: Mover, leader: Mover): boolean {
    const state = m.maneuver;
    return state?.kind === 'pass' && !state.returning && !!this.planOf(m)?.passed.includes(leader);
  }
  /** Whether `m` has just been passed by `leader`, who goes back in before it, or changes lanes. */
  letsIn(m: Mover, leader: Mover): boolean {
    if (leader.maneuver?.kind === 'lane') return leader.line === m.line;
    return leader.maneuver?.shift !== undefined && !!this.planOf(leader)?.passed.includes(m);
  }
  /** What someone behind a standing vehicle leaves to it, m, to be able to pull out once it may. */
  hangsBack(m: Mover, leader: Mover): number {
    if (this.wishes.get(m)?.why !== 'oncoming' || !this.stands(leader)) return 0;
    return this.life.steerOutLength(m, leader, this.life.offsetOf(m) - 1);
  }

  private planOf(m: Mover): Plan | undefined {
    const plan = this.plans.get(m);
    return plan?.line === m.line ? plan : undefined;
  }
  /** How far `b` is ahead of `a` on the line they share, middle to middle, m. */
  private ahead(a: Mover, b: Mover): number {
    return this.life.travelled(b) - this.life.travelled(a);
  }
  /** Whether two are too near sideways for one to be beside the other. */
  private touch(a: Mover, b: Mover, offsetA: number, offsetB: number): boolean {
    // The nearest corners are the front ones of whoever is behind and the rear ones of the other.
    const left = offsetA < offsetB ? 1 : -1,
      side = (m: Mover, way: 1 | -1, nose: 1 | -1) => {
        const { length, width } = VEHICLES[m.vehicle!],
          slope = (m.latYaw ?? 0) + (m.roadYaw ?? 0);
        return (width / 2 + (way * nose * slope * length) / 2) / Math.hypot(1, slope);
      };
    return (
      Math.abs(offsetA - offsetB) - side(a, left, 1) - side(b, -left as 1 | -1, -1) < FOLLOW.roadGap
    );
  }

  /** Whether someone has stopped at the roadside for a while, or is about to. */
  private stands(m: Mover): boolean {
    const { scenes, perMeter: pm } = this.life;
    return (
      ((m.v ?? m.speed) < LANE.rolling * pm &&
        (scenes.held(m) || emergencyParked(m) || !!m.service)) ||
      !!scenes.services.get(m)?.arriving
    );
  }
  /** Whether a street has one lane each way, and no more. */
  private suits(line: number): boolean {
    const { geo } = this.life;
    return (
      !geo.oneway?.[line] &&
      geo.kinds[line]! <= LifeLine.roadMinor &&
      !geo.navigationOnly?.[line] &&
      this.life.directionalLanes(line).count === 1
    );
  }
  /** Whether a vehicle just drives along its lane. */
  private plain(m: Mover): boolean {
    return (
      !m.maneuver &&
      m.roadShift === undefined &&
      m.roadSteering === undefined &&
      m.roadBackoff === undefined &&
      m.curveLengthM === undefined
    );
  }

  /** Someone slower is ahead: put up with it for a while, then look whether there is a way past. */
  private consider(index: number, dt: number, table: JunctionTable) {
    const { life } = this,
      m = life.movers[index]!,
      temper = m.vehicle && PASSING.kinds[m.vehicle],
      j = life.followLeaders[index]!,
      leader = j >= 0 ? life.movers[j]! : undefined;
    if (
      !temper ||
      !leader ||
      leader.line !== m.line ||
      leader.dir !== m.dir ||
      !this.suits(m.line) ||
      !this.plain(m) ||
      !this.plain(leader) ||
      leader.laneSignal ||
      this.passer(leader) ||
      isUrgent(m) ||
      !!m.emergency ||
      !!m.service ||
      life.urgentCount > 0 ||
      (m.laneCooldown ?? 0) > 0 ||
      life.scenes.services.has(m) ||
      life.scenes.merging(m)
    ) {
      this.wishes.delete(m);
      return;
    }
    const pm = life.perMeter,
      own = this.own(m),
      stands = this.stands(leader),
      theirs = this.paceOf(j);
    // Whoever sees too little passes nobody who drives.
    if (!stands && (life.blind(m) || own - theirs < temper.gain)) {
      this.wishes.delete(m);
      return;
    }
    let wish = this.wishes.get(m);
    if (!wish) this.wishes.set(m, (wish = { waited: 0, scan: 0 }));
    wish.waited += dt;
    wish.scan -= dt;
    if (wish.scan > 0) return;
    const patience = temper.patience * Math.min(1, PASSING.hurry / (own - theirs));
    if (!stands && wish.waited < patience * eagerness(m)) return;
    const { metres, seconds, nearing, standing } = PASSING.reach,
      lead = Math.max(0, leader.v ?? leader.speed) / pm,
      closing = Math.max(0, (m.v ?? m.speed) / pm - lead);
    if (
      this.ahead(m, leader) - half(m) - half(leader) >
      metres + seconds * lead + nearing * closing + (stands ? standing : 0)
    )
      return;
    wish.scan = PASSING.look;
    const plan = this.plan(index, table, temper);
    if (typeof plan === 'string') {
      wish.why = plan;
      return;
    }
    this.wishes.delete(m);
    this.plans.set(m, plan);
    for (const other of plan.passed) this.by.set(other, m);
    m.maneuver = { kind: 'pass', target: m.chosenLane ?? m.lane, shift: plan.shift };
    m.laneSignal = 'left';
    m.lanePatience = undefined;
    life.overtakes.out(m);
  }

  /** How fast someone likes to go in this weather, m/s. */
  private own(m: Mover): number {
    return cruise(m, this.life.scenes.raining, this.life.sight.of(m)) / this.life.perMeter;
  }
  /**
   * How fast someone gets on once under way: at its own pace, or at that of the slowest of the queue
   * it is in. How fast it is just now says little where a queue pulls away.
   */
  private paceOf(index: number): number {
    const { movers, followLeaders, perMeter: pm } = this.life,
      m = movers[index]!;
    let pace = this.own(m),
      at = index;
    for (let n = 0; n < 8; n++) {
      const j = followLeaders[at]!,
        a = movers[at]!,
        b = movers[j];
      if (!b || b.line !== m.line || b.dir !== m.dir) break;
      const { metres, seconds } = PASSING.queue,
        v = Math.max(0, a.v ?? a.speed) / pm;
      if (this.ahead(a, b) - half(a) - half(b) > metres + seconds * v) break;
      pace = Math.min(pace, this.stands(b) ? 0 : this.own(b));
      at = j;
    }
    return Math.max(pace, (m.v ?? m.speed) / pm);
  }

  private plan(index: number, table: JunctionTable, temper: Temper): Plan | Why {
    const { life } = this,
      m = life.movers[index]!;
    const at = life.travelled(m),
      // Nobody passes anyone over a speed hump.
      road = Math.min(life.roadProtectedRoom(m, table), life.humps?.room(m) ?? Infinity),
      room = at + Math.min(road, life.oncoming.room(m));
    if (room - at < 2 * half(m) + 12 || life.onCornerArc(m, m)) return 'road';
    const group = life.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? [];
    const passed: Mover[] = [],
      own = this.own(m);
    let why: Why = 'place',
      fastest = 0,
      comers: Oncomer[] | undefined;
    for (let k = group.indexOf(index) + 1; k < group.length; k++) {
      const other = life.movers[group[k]!]!;
      if (passed.length === PASSING.most || !this.plain(other) || this.passer(other)) break;
      const stands = this.stands(other);
      const pace = stands ? 0 : this.paceOf(group[k]!);
      if (!stands && own - pace < temper.gain && other !== life.movers[life.followLeaders[index]!])
        break;
      passed.push(other);
      fastest = Math.max(fastest, pace);
      const all = passed.every((p) => this.stands(p)),
        plan: Plan = {
          line: m.line,
          shift: 0,
          passed: [...passed],
          pace: Math.min(
            all ? own : Math.min(own * temper.pace, Math.max(own, fastest + PASSING.over)),
            VEHICLES[m.vehicle!].maxSpeed ?? Infinity,
            all ? PASSING.beside : Infinity,
          ),
          theirs: PASSING.yields * fastest,
          back: at,
          drop: false,
          presses: false,
          seen: this.step,
          stood: 0,
          doubts: 0,
          scan: PASSING.watch,
        };
      const next = group[k + 1] === undefined ? undefined : life.movers[group[k + 1]!]!;
      comers ??= this.oncomers(m, at);
      let failed = this.foresee(m, plan, next, room, comers, false, PASSING.wide);
      // Where that is too far over it goes past them more closely.
      if (failed && failed !== 'road') failed = this.foresee(m, plan, next, room, comers, false);
      if (!failed) return plan;
      why = failed;
      // Where there is no place behind the next one, it may go round both.
      if (why !== 'place') break;
    }
    return why;
  }

  /**
   * Run a pass ahead from where a vehicle is now, `committed` if it is out already, with `comers`
   * coming the other way. Fills in where
   * the plan ends and how far over it goes, or says why it won't do. It leaves `wish` m beside them
   * if the road is as wide.
   */
  private foresee(
    m: Mover,
    plan: Plan,
    next: Mover | undefined,
    room: number,
    comers: readonly Oncomer[],
    committed: boolean,
    wish = 0,
  ): Why | undefined {
    const { life } = this,
      pm = life.perMeter,
      { length, width } = VEHICLES[m.vehicle!],
      { side, meet } = PASSING.kinds[m.vehicle!]!,
      nose = length / 2,
      k = kinematicsOf(m.vehicle),
      preference = m.maneuver?.target ?? m.chosenLane ?? m.lane;
    const { base, bend } = life.laneCourse(m.vehicle!, m.line, m.dir, preference);
    const own = (s: number) => base + (bend ? bendAt(bend, s) : 0);
    const from = life.travelled(m),
      far = life.roadWidth(m.line) / 2 - width / 2 - PASSING.edge;
    const others = plan.passed.map((other) => this.other(other)),
      last = others.reduce((a, b) => (b.s + b.half > a.s + a.half ? b : a)),
      beyond = next && this.other(next);
    const care = (life.scenes.raining ? PASSING.rain : 1) * (committed ? PASSING.committed : 1);
    const comfort = 0.85 * k.brake,
      accel = k.accel * accelShare(m),
      // Turned as far as it steers.
      widest = (width + length * MAX_STEER_SLOPE) / 2 / Math.hypot(1, MAX_STEER_SLOPE);
    let shift = committed
      ? (m.maneuver!.shift ?? plan.shift)
      : Math.min(0, ...others.map((o) => o.at(o.s) - o.width / 2 - side - width / 2 - own(o.s))); // prettier-ignore
    if (wish > side)
      shift = Math.min(shift, Math.max(shift - wish + side, 0.02 - far - own(last.s)));
    /** Where one of them is after `t` s. */
    const place = (o: Other, t: number) => {
      if (o.stands) return o.s;
      const change = plan.theirs - o.v,
        rate = change < 0 ? -DRIVER.coast : PASSING.gathers,
        time = Math.min(t, change / rate);
      return o.s + o.v * t + rate * time * (t - time / 2);
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      let s = from,
        v = (m.v ?? m.speed) / pm,
        lat = m.lat ?? 0,
        slope = m.latYaw ?? 0,
        back = false,
        done = false,
        needed = shift;
      const path: number[] = [s, lat];
      for (let t = 0; t < PASSING.seconds; t += STEP) {
        back ||= s - nose >= place(last, t) + last.half + PASSING.clear;
        let target = Math.min(plan.pace, approach(room - s - nose, 0, comfort));
        if (beyond)
          target = Math.min(
            target,
            approach(
              beyond.s + beyond.v * t - beyond.half - s - nose - FOLLOW.minGap,
              beyond.v,
              comfort,
            ),
          );
        for (const o of others) {
          const there = place(o, t),
            gap = there - o.half - s - nose;
          if (gap < -length - 2 * o.half) continue;
          const over = own(s) + lat,
            corner = over + (width / 2 + slope * nose) / Math.hypot(1, slope);
          // Beside them it has to be over far enough; until it is, it stays behind.
          const free = o.at(there) - o.width / 2 - FOLLOW.roadGap;
          if (gap > 0 && corner > free) {
            const lead = o.stands
                ? 0
                : Math.max(Math.min(o.v, plan.theirs), o.v - DRIVER.coast * t),
              out =
                1 +
                clearLength(over + widest - free, lat - shift, -slope, steerLimits(m.vehicle, v)),
              room = gap - FOLLOW.minGap;
            target = Math.min(
              target,
              pullOutPace(v, lead, room, out, approach(room, lead, k.brake)),
            );
          } else if (gap < 1)
            needed = Math.min(needed, o.at(there) - o.width / 2 - side - width / 2 - own(s));
        }
        v = target >= v ? Math.min(target, v + accel * STEP) : Math.max(target, v - k.maxBrake * STEP); // prettier-ignore
        const dx = (v * STEP) / Math.hypot(1, slope),
          step = steerStep(slope, (back ? 0 : shift) - lat, dx, steerLimits(m.vehicle, v));
        s += dx;
        lat += step.sideways;
        slope = step.slope;
        path.push(s, lat);
        for (const o of comers) {
          const time = t + STEP,
            build = Math.max(0, (o.speed - o.v) / o.accel),
            there =
              o.s -
              (time < build
                ? o.v * time + (o.accel * time * time) / 2
                : o.speed * time - (build * (o.speed - o.v)) / 2),
            gap = there - o.half - s - nose;
          if (gap < -length - 2 * o.half) continue;
          const margin =
            care * (PASSING.margin.metres + PASSING.margin.seconds * (v + Math.max(o.v, o.speed)));
          if (
            gap < margin &&
            own(s) + lat - width / 2 - nose * Math.abs(slope) < o.at(s) + o.width / 2 + meet
          )
            return 'oncoming';
        }
        if (back && Math.abs(lat) < 0.2 && Math.abs(slope) < 0.06) {
          done = true;
          break;
        }
      }
      if (!done) return room - s - nose < 5 ? 'road' : 'place';
      if (committed) {
        plan.back = s;
        return s + nose > room ? 'road' : undefined;
      }
      if (needed < shift - 0.02) {
        shift = needed;
        continue;
      }
      // Over the middle on the wrong side of the road, but not off it.
      for (let i = 0; i < path.length; i += 2)
        if (own(path[i]!) + path[i + 1]! < -far) return 'side';
      if (s + nose + PASSING.before > room) return 'road';
      const { lane, terrain } = life.laneOn(m.vehicle!, m.line, m.dir, preference);
      if (terrain && !bendClears(lane, this.profile(m, bend, path), terrain, from, s))
        return 'side';
      if (!this.straight(m, s)) return 'road';
      if (!life.roadGapSafe(m, life.offsetOf(m) + shift, true)) return 'side';
      plan.shift = shift;
      plan.back = s;
      return;
    }
    return 'side';
  }

  /** How far over a lane keeps all along its line, with what a pass adds to it. */
  private profile(m: Mover, bend: Float32Array | undefined, path: readonly number[]) {
    const total = this.life.lineLength(m.line) / this.life.perMeter,
      out = bend ? Float32Array.from(bend) : new Float32Array(Math.floor(total) + 1);
    let at = 0;
    for (let i = Math.max(0, Math.ceil(path[0]!)); i < out.length; i++) {
      while (at < path.length - 4 && path[at + 2]! < i) at += 2;
      const [s0, lat0, s1, lat1] = [path[at]!, path[at + 1]!, path[at + 2]!, path[at + 3]!];
      if (i > s1) break;
      out[i]! += lat0 + ((lat1 - lat0) * (i - s0)) / (s1 - s0 || 1);
    }
    return out;
  }

  /** Whether the road runs on straight as far as `until`, with nowhere people cross. */
  private straight(m: Mover, until: number): boolean {
    const { life } = this,
      { geo, perMeter: pm } = life,
      from = life.travelled(m);
    const end = m.dir === 1 ? geo.starts[m.line + 1]! - 1 : geo.starts[m.line]!;
    let s = from;
    for (let v = m.from; v !== end && s < until; v += m.dir) {
      const [x, y] = [geo.coords[v * 2]! / pm, geo.coords[v * 2 + 1]! / pm],
        dx = geo.coords[(v + m.dir) * 2]! / pm - x,
        dy = geo.coords[(v + m.dir) * 2 + 1]! / pm - y,
        l = Math.hypot(dx, dy);
      const start = life.alongFrom(m.line, m.dir, v);
      if (v !== m.from && life.cornerWithin(m, v, 0, m)) return false;
      // Someone may be crossing there.
      for (let at = Math.max(from, start); at < Math.min(until, start + l); at += 6)
        if (
          life.pedestrianCrossings.near(
            m.line,
            { x: x + (dx / l) * (at - start), y: y + (dy / l) * (at - start) },
            7,
          )
        )
          return false;
      s = start + l;
    }
    return true;
  }

  private other(m: Mover): Other {
    const { life } = this,
      stands = this.stands(m),
      v = stands ? 0 : (m.v ?? m.speed) / life.perMeter;
    const now = life.offsetOf(m),
      lane = this.laneOf(m);
    return {
      s: life.travelled(m),
      v,
      half: half(m),
      width: VEHICLES[m.vehicle!].width,
      stands,
      // It may go back to its lane from the curb meanwhile.
      at: (s) => Math.min(lane(s), now),
    };
  }

  /** How far right of the middle someone drives along its line. */
  private laneOf(m: Mover): (s: number) => number {
    const { base, bend } = this.life.laneCourse(m.vehicle!, m.line, m.dir, m.chosenLane ?? m.lane);
    return (s) => base + (bend ? bendAt(bend, s) : 0);
  }

  /** Whoever comes the other way, or may, from the nearest end of what can be seen. */
  private oncomers(m: Mover, from: number): Oncomer[] {
    const { life } = this,
      { geo, perMeter: pm } = life,
      total = life.lineLength(m.line) / pm,
      out: Oncomer[] = [];
    const add = (o: Mover, s: number, there: boolean) => {
      const passes = there && o.maneuver?.shift !== undefined,
        lane = there ? this.laneOf(o) : undefined,
        base = laneOffset(
          life.roadWidth(m.line),
          VEHICLES[o.vehicle!].width,
          o.chosenLane ?? o.lane,
          VEHICLES[o.vehicle!].curb,
        ),
        now = there ? life.offsetOf(o) : base;
      const v = Math.max(0, (o.v ?? o.speed) / pm);
      out.push({
        s,
        v,
        speed: Math.max(v, life.inspected === o ? 0 : o.speed / pm),
        accel: kinematicsOf(o.vehicle).accel,
        half: half(o),
        width: VEHICLES[o.vehicle!].width,
        // One that passes itself comes right at whoever pulls out.
        at: passes
          ? () => Infinity
          : (at) => -Math.min(lane ? lane(total - at) : base, Math.max(now, 0)),
      });
    };
    for (const index of life.trafficGroups.get(m.line * 2 + (m.dir === 1 ? 0 : 1)) ?? []) {
      const o = life.movers[index]!,
        s = total - life.travelled(o);
      if (s + half(o) > from - half(m)) add(o, s, true);
    }
    const exit = m.line * 2 + (m.dir === 1 ? 1 : 0),
      end = m.dir === 1 ? geo.starts[m.line + 1]! - 1 : geo.starts[m.line]!;
    for (let v = m.from; v !== end;) {
      v += m.dir;
      const s = life.alongFrom(m.line, m.dir, v);
      if (!inTile({ x: geo.coords[v * 2]!, y: geo.coords[v * 2 + 1]! })) {
        // Nobody sees who comes in there.
        out.push({
          s,
          v: PASSING.unseen,
          speed: PASSING.unseen,
          accel: 1,
          half: 0,
          width: 2.5,
          at: () => -life.roadWidth(m.line) / 4,
        });
        break;
      }
      for (const arm of life.roadVertices.get(life.endKey(v)) ?? []) {
        if (arm.code >> 1 === m.line) continue;
        for (const index of life.trafficGroups.get(arm.code) ?? []) {
          const o = life.movers[index]!;
          if (exitOf(o) !== exit) continue;
          const left = (life.along[arm.vertex]! - life.along[o.from]!) * (o.dir / pm) - o.d / pm;
          if (left > -half(o)) add(o, s + left, false);
        }
      }
    }
    return out;
  }

  /** Someone out over the middle: past them it goes back in, and if someone comes, before that. */
  private carryOn(index: number, dt: number, table: JunctionTable) {
    const { life } = this,
      m = life.movers[index]!,
      state = m.maneuver!,
      plan = this.planOf(m);
    if (plan) plan.seen = this.step;
    if (!plan || state.kind === 'return' || state.returning) return this.goBack(m);
    const last = plan.passed.at(-1)!,
      first = plan.passed[0]!;
    const beyond = (o: Mover) => o.line !== m.line || o.dir !== m.dir || !life.movers.includes(o);
    const past = plan.passed.every(
      (o) => beyond(o) || this.ahead(o, m) >= half(o) + half(m) + PASSING.clear,
    );
    if (past) {
      if (life.roadGapSafe(m, life.laneTargetOffset(m, state.target), true)) {
        life.overtakes.past(m, beyond(last) || this.stands(last) ? undefined : last);
        this.goBack(m);
      }
      return;
    }
    const beside = this.ahead(m, first) < half(m) + half(first);
    plan.stood = !beside && (m.v ?? 0) < LANE.rolling * life.perMeter ? plan.stood + dt : 0;
    if (!beside && (this.blockedBy(first) || life.urgentCount > 0 || plan.stood > PASSING.stuck))
      return this.goBack(m);
    if ((plan.scan -= dt) > 0) return;
    plan.scan = PASSING.watch;
    const at = life.travelled(m),
      room = at + life.roadProtectedRoom(m, table);
    const why = this.foresee(m, plan, this.beyond(m, last), room, this.oncomers(m, at), true);
    plan.doubts = why ? plan.doubts + 1 : 0;
    if (why && plan.doubts < PASSING.sure) return;
    // Not beside them yet it falls back in; nearly past them it goes on, and they let it in.
    const drop = !!why && plan.theirs > 1 && this.ahead(m, last) > 0;
    if (why === 'oncoming' && !plan.drop && (drop || !beside)) life.overtakes.back(m);
    if (why && !beside) return this.goBack(m);
    plan.drop = drop;
    plan.presses = !!why && !plan.drop;
  }
  /** Whoever `m` comes up behind once it is past `last`. */
  private beyond(m: Mover, last: Mover): Mover | undefined {
    const { trafficGroups, movers } = this.life;
    let passed = false;
    for (const j of trafficGroups.get(m.line * 2 + (m.dir === 1 ? 1 : 0)) ?? []) {
      const other = movers[j]!;
      if (passed && other !== m) return other;
      passed ||= other === last;
    }
    return;
  }
  /** Whether whom it is to pass moves over itself now. */
  private blockedBy(m: Mover): boolean {
    return !!m.maneuver || m.roadBackoff !== undefined;
  }

  /** Back into its own lane, or on as it is while someone is in the way there. */
  private goBack(m: Mover) {
    const { life } = this,
      state = m.maneuver!,
      own = life.laneTargetOffset(m, state.target);
    if (life.roadGapSafe(m, own, true)) {
      if (state.kind === 'return') return;
      m.maneuver = { ...state, kind: 'return', returning: true };
      if (Math.abs(own - life.offsetOf(m)) > 0.01) m.laneSignal = 'right';
    } else if (state.kind === 'return' || !state.returning)
      m.maneuver = { ...state, kind: 'pass', returning: true };
  }
}
