/**
 * Lines of tricycles (SPEC.md §4 "Crowds"): long while it is quiet, short in the rush hour, and gone
 * as soon as it rains, when it is people who stand in line. At a station jeepneys come up as well.
 * Where the pack knows a place (marked.ts) the line stands there, and none that is made up near it.
 */
import type { RuntimeStand, WorkHours } from '@atlas/shared';
import { between, clamp, dist, lerp, type Point } from '../../math';
import { hashString, random } from '../random';
import { VEHICLES } from '../vehicles';
import type { TileLife } from '../tile/tile-life';
import { goOn, onFoot, type Afoot, type Company } from './afoot';
import { Cabs, letsIn, type Cab, type CabTraffic } from './cabs';
import { alone, family } from './company';
import type { Doing } from './cues';
import { ranksIn, type Goal, type PedicabAreas } from './goals';
import { Comers, MARKED, markedIn, markedStand, middlesOf } from './marked';
import type { CrowdNet, View } from './net';
import {
  alongside,
  beside,
  doorOf,
  laneAt,
  STANDS,
  standNear,
  waitsAt,
  type Craft,
  type Lane,
  type Stand,
} from './stands';
import { YARDS, type Yards } from './yards';
import type { CrowdWalkers, Traffic, Trip } from './walkers';

export const LINES = {
  /** Stands so far outside the view are kept, m; one for every so many m² of it, and so many. */
  around: 60,
  area: 30_000,
  most: [2, 6],
  /** One in so many wants a ride, s from one to the next: while it is quiet, in a rush, in the rain. */
  fares: { quiet: [22, 48], rush: [13, 26], rain: [3, 8] },
  /** Where there is hardly any tricycle left fewer people come. */
  empty: 1.8,
  /** How short a line is at the height of a rush, of what it is while it is quiet. */
  rush: 0.3,
  /** At night one or two are left. */
  night: 2,
  rain: 0.3,
  /** They look that often whether one comes by who would join, s. */
  looks: 0.5,
  /** How often it is found out who should come, s. */
  calls: 4,
  /** Others come in for those that drove off, so far out of view, m, and no farther than that. */
  unseen: 14,
  far: 85,
  /** How long it takes to get in and drive off, s. */
  boards: [1.2, 2.6],
  pace: [1.1, 1.5],
  /** With more than so many before them they go home again once it is dry, one every so many s. */
  patient: 3,
  gives: [2, 7],
  /** How far off their place in the line passengers stand, m from one side to the other, and along it. */
  loose: { aside: 0.6, along: 0.35 },
  /** For how long after a train more of them come, s. */
  after: 70,
} as const;
const SALT = 0x6c69_6e65;
/** What stands in line where people come from. */
const CRAFTS: Readonly<Record<Goal['kind'], readonly Craft[]>> = {
  ...{ station: ['tricycle', 'jeepney'], rank: ['pedicab'] },
  ...{ school: ['tricycle'], work: ['tricycle'], church: ['tricycle'], plaza: [] },
  // The pack says.
  stand: [],
};
export const WAITS = {
  tricycle: 'Tricycle waiting in line (simulated)',
  pedicab: 'waiting for passengers (simulated)',
  jeepney: 'Jeepney waiting for passengers (simulated)',
  van: 'Van waiting for passengers (simulated)',
  fare: 'Waiting for a ride (simulated)',
} as const;

export type Line = {
  key: string;
  goal: Goal;
  stand: Stand;
  cabs: Cabs;
  /** Whoever waits for a ride, the first first; and whoever gets in. */
  fares: Afoot[];
  /** Those who gave it up, on their way to a door. */
  gone: Afoot[];
  boarding?: { who: Afoot; cab: Cab; gone?: number } | undefined;
  /** s until the next one comes, until somebody looks out for another vehicle, and until one gives it up. */
  next: number;
  looks: number;
  gives: number;
  /** s until another one is sent to one of the pack's own stands that is short of them. */
  sends: number;
  /** For how long there still is a rush, s: a train is in. */
  rush: number;
  /** How many of them make the line at its longest, 0 to 1. */
  size: number;
  /** Who comes to one of the pack's own stands, and the end of the route that is called there. */
  comers?: Comers;
  bound?: string | undefined;
};
export type Hour = {
  minutes: number;
  /** How much of a rush there is, 0 to 1, and how much it rains. */
  rush: number;
  rain: number;
};

const ownKey = (stand: number) => `stand/${stand}`;
const isOpen = ({ from, to }: WorkHours, { minutes }: Hour) =>
  minutes >= from * 60 && minutes < to * 60;

/** How many stand in a line that has room for so many. */
export function longAs(slots: number, size: number, hours: WorkHours, hour: Hour): number {
  const { rush, rain } = hour;
  if (rain >= LINES.rain) return 0;
  if (!isOpen(hours, hour)) return Math.min(slots, LINES.night);
  return Math.round(slots * lerp(size, LINES.rush, rush));
}

/** Where somebody waits who is the `i`th: nobody stands quite behind the one before, nor as close. */
function placeOf(stand: Stand, i: number, { rank }: Afoot) {
  const { x, y, hx, hy } = waitsAt(stand, i);
  const aside = (rank - 0.5) * LINES.loose.aside,
    on = (((rank * 97) % 1) - 0.5) * LINES.loose.along;
  return { x: x + hx * on - hy * aside, y: y + hy * on + hx * aside, hx, hy };
}

export class Lines {
  readonly all: Line[] = [];
  private readonly rng = random(SALT);
  /** Goals with no room for a line, as far as anybody knows, for these tiles. */
  private barren = new Set<string>();
  private calls = 0;
  private known?: CrowdNet | undefined;
  /** Where a line may be, the pack's own first, then the stations. */
  private goals: readonly Goal[] = [];
  /** The middle of each of the pack's own. */
  private middles: readonly Point[] = [];
  /**
   * Whoever comes to one of them gets in line there. It may be another line than when they set off:
   * nobody looked in the meantime.
   */
  private readonly arrive = new Map<number, NonNullable<Trip['then']>>();

  constructor(
    private readonly hours: WorkHours,
    private readonly tiles: () => Iterable<TileLife>,
    private readonly traffic: CabTraffic,
    /** Where pedicabs belong (rides.ts). */
    private readonly pedicabs: PedicabAreas = [],
    /** The pack's own, who walks there, and the yards, which keep other lines away. */
    private readonly marked?: {
      all: readonly RuntimeStand[];
      walkers: CrowdWalkers;
      yards?: Yards;
    },
  ) {}

  clear() {
    for (const life of this.tiles()) life.called = life.kept = life.scenes.lined = undefined;
    for (const { cabs } of this.all) cabs.gone();
    this.all.length = 0;
    this.known = undefined;
  }

  step(dt: number, hour: Hour, net: CrowdNet, view: View, traffic: Traffic) {
    if (this.known?.streets !== net.streets) {
      this.middles = middlesOf(net, this.marked?.all ?? []);
      const marked = markedIn(net, this.middles);
      // Those without a street have no room either.
      this.barren = new Set(this.middles.map((_, i) => ownKey(i)));
      for (const { stand } of marked) this.barren.delete(ownKey(stand!));
      this.goals = [
        ...marked,
        ...net.goals
          .filter(({ kind }) => kind !== 'plaza')
          .sort((a, b) => +(b.kind === 'station') - +(a.kind === 'station')),
        ...ranksIn(net, this.pedicabs),
      ];
    }
    this.known = net;
    const { all } = this;
    for (let i = all.length - 1; i >= 0; i--)
      if (!view.near(all[i]!.stand.at, LINES.around + 60)) all.splice(i, 1)[0]!.cabs.gone();
    this.settle(net, view, hour);
    if ((this.calls -= dt) <= 0) {
      this.calls = LINES.calls;
      this.call(hour, view, net);
    }
    for (const line of all) this.run(line, dt, hour, traffic, net, view);
  }

  /** Finds a stand for the next goal that has none: one in a step, as it takes a while. */
  private settle(net: CrowdNet, view: View, hour: Hour) {
    const most = clamp(Math.round(view.area / LINES.area), ...LINES.most);
    const { all, barren } = this;
    // The pack's own don't count.
    const own = all.filter(({ goal }) => goal.stand === undefined);
    const pedalled = own.filter(({ stand }) => stand.craft === 'pedicab').length;
    for (const goal of this.goals) {
      if (goal.stand !== undefined) {
        if (this.settleMarked(goal, net, view, hour)) return;
        continue;
      }
      const rank = goal.kind === 'rank';
      if ((rank ? pedalled : own.length - pedalled) >= most) continue;
      if (!view.near(goal, LINES.around) || view.closed?.(goal)) continue;
      for (const craft of CRAFTS[goal.kind]) {
        const key = `${craft}/${Math.round(goal.x / 8)}/${Math.round(goal.y / 8)}`;
        if (barren.has(key)) continue;
        if (
          all.some(
            (one) =>
              one.stand.craft === craft &&
              (one.key === key || dist(one.stand.at, goal) < STANDS.apart),
          )
        )
          continue;
        const stand = standNear(net, goal, craft, (at) => this.fits(net, craft, at));
        if (!stand) {
          barren.add(key);
          return;
        }
        const line = this.line(key, goal, stand, net);
        // Whoever stood there before anybody looked.
        if (craft !== 'jeepney') line.cabs.fill(this.wants(line, hour));
        all.push(line);
        return;
      }
    }
  }
  private line(key: string, goal: Goal, stand: Stand, net: CrowdNet): Line {
    const cabs = new Cabs(
      ...([stand, net, this.tiles, this.traffic, this.rng] as const),
      goal.area === undefined ? undefined : { area: goal.area, of: this.pedicabs },
    );
    const size = goal.stand === undefined ? 0.6 + 0.4 * ((hashString(key) % 97) / 97) : 1;
    return {
      ...{ key, goal, stand, cabs, size, fares: [], gone: [] },
      ...{ next: 4, looks: 0, gives: 0, rush: 0, sends: MARKED.sends },
    };
  }
  /** The line at one of the pack's own stands. Whether that took a look at the ground. */
  private settleMarked(goal: Goal, net: CrowdNet, view: View, hour: Hour): boolean {
    const { all, barren, rng } = this,
      { all: stands, walkers } = this.marked!,
      key = ownKey(goal.stand!);
    if (barren.has(key) || all.some((one) => one.key === key)) return false;
    if (!view.near(goal, LINES.around) || view.closed?.(goal)) return false;
    const config = stands[goal.stand!]!,
      stand = markedStand(net, goal, config, (first, lane) =>
        this.leaves(net, config.mode, first, lane),
      );
    if (!stand) {
      barren.add(key);
      return true;
    }
    const line = this.line(key, goal, stand, net);
    line.bound = config.bound;
    const comers = new Comers(stand, walkers, rng, WAITS.fare, this.arrivesAt(goal.stand!));
    line.comers = comers;
    line.fares.push(...comers.before(this.forComers(hour)));
    line.cabs.fill(this.wants(line, hour));
    const [first] = line.cabs.line;
    if (first) first.aboard = Math.floor(rng() * MARKED.seats[config.mode] * 0.8);
    all.push(line);
    return true;
  }
  private arrivesAt(stand: number) {
    let arrives = this.arrive.get(stand);
    if (!arrives) {
      arrives = (who) => {
        const line = this.all.find(({ goal }) => goal.stand === stand);
        if (line?.comers) line.fares.push(line.comers.waiting(who, who));
      };
      this.arrive.set(stand, arrives);
    }
    return arrives;
  }
  private forComers(hour: Hour) {
    return {
      rush: hour.rush,
      wet: hour.rain >= LINES.rain,
      open: isOpen(this.hours, hour),
    };
  }
  /** The lane that one gets into from there, if traffic goes that way and lets it in. */
  private leaves(
    net: CrowdNet,
    craft: Craft,
    at: Point & { hx: number; hy: number },
    off: Point,
  ): Lane | undefined {
    const lane = (p: Point) =>
      laneAt(net.plan, this.tiles(), (life, q) => this.traffic.owns(life, q), p, at);
    const out = lane(off);
    return out && letsIn(out, craft) && lane(at) ? out : undefined;
  }
  /** Whether one can drive off from there, and no other line is near. */
  private fits(net: CrowdNet, craft: Craft, at: Point & { hx: number; hy: number }): boolean {
    const far = craft === 'jeepney' ? 16 : 12,
      { clears } = MARKED,
      apart = craft === 'tricycle' ? clears.tricycle : clears.others;
    return (
      // One of the pack's own that found no place keeps nobody away.
      !this.marked?.yards?.middles.some((middle) => dist(middle, at) < YARDS.clears) &&
      this.middles.every((middle, i) => dist(middle, at) > apart || this.barren.has(ownKey(i))) &&
      !!this.leaves(net, craft, at, {
        x: at.x + at.hx * STANDS.joins,
        y: at.y + at.hy * STANDS.joins,
      }) &&
      this.all.every(({ stand }) => dist(stand.at, at) > far + STANDS.slots[stand.craft][1] * 3.4)
    );
  }

  /** Has tricycles that drive by somewhere near rather turn into the streets of lines that are short. */
  private call(hour: Hour, view: View, net: CrowdNet) {
    const { plan } = net;
    for (const life of this.tiles()) {
      life.called = life.kept = undefined;
      life.scenes.lined = (spot) => {
        const p = plan.from(life.tile, spot);
        return this.all.some(({ stand, cabs }) => cabs.line.length > 0 && alongside(stand, p));
      };
    }
    this.marked?.yards?.call(net, view);
    for (const line of this.all) {
      const { cabs, stand, comers } = line;
      if ((stand.craft === 'jeepney' && !comers) || cabs.line.length >= this.wants(line, hour))
        continue;
      cabs.calls();
      // For those that drove off with somebody others come in.
      const { given } = cabs,
        due =
          !!comers &&
          (line.sends -= LINES.calls) <= 0 &&
          !view.closed?.(beside(stand.link, stand.head, 0));
      if (
        (given > 0 || due) &&
        cabs.summon((at) => view.near(at, LINES.unseen) || !view.near(at, LINES.far))
      ) {
        if (due) line.sends = MARKED.sends;
        if (given > 0) cabs.given--;
      }
    }
  }

  private wants({ stand, size, rush, fares, comers }: Line, hour: Hour): number {
    const most = longAs(stand.slots, size, this.hours, hour);
    // At the pack's own stands they wait in a rush and in the rain as well. Jeepneys keep to their hours.
    if (comers && isOpen(this.hours, hour))
      return Math.max(most, Math.ceil(stand.slots * MARKED.least));
    if (comers && stand.craft === 'jeepney') return +(fares.length > 0);
    if (stand.craft === 'jeepney') return rush > 0 ? stand.slots : 0;
    // With people standing in line nobody drives by empty.
    return Math.max(rush > 0 ? Math.min(stand.slots, 5) : most, fares.length ? 1 : 0);
  }

  private run(line: Line, dt: number, hour: Hour, traffic: Traffic, net: CrowdNet, view: View) {
    const { cabs, fares, stand, comers } = line,
      { rng } = this,
      // At the pack's own stands they wait until they are full.
      mode = comers && this.marked!.all[line.goal.stand!]!.mode,
      wet = hour.rain >= LINES.rain;
    line.rush = Math.max(0, line.rush - dt);
    if ((line.looks -= dt) <= 0) {
      line.looks = LINES.looks;
      if (cabs.line.length < this.wants(line, hour)) cabs.beckon();
    }
    if (comers) comers.step(dt, this.forComers(hour), fares.length, net, view);
    else if (stand.craft !== 'jeepney' && (line.next -= dt) <= 0) {
      const { quiet, rush, rain } = LINES.fares;
      line.next = wet
        ? between(rain, rng())
        : lerp(between(quiet, rng()), between(rush, rng()), clamp(hour.rush)) *
          (cabs.line.length > 1 ? 1 : LINES.empty);
      if (fares.length < (wet ? STANDS.queue.most : 3))
        this.fare(line, stand.doors[Math.floor(rng() * stand.doors.length)]!, wet);
    }
    // Once it is dry nobody waits for long with so many before them.
    if (!comers && !wet && fares.length > LINES.patient && (line.gives -= dt) <= 0) {
      line.gives = between(LINES.gives, rng());
      const who = fares.pop()!;
      who.path = [stand.doors[Math.floor(rng() * stand.doors.length)]!];
      line.gone.push(who);
    }
    line.gone = line.gone.filter((who) => !goOn(who, dt));
    fares.forEach((one, i) => {
      const at = placeOf(stand, i, one);
      const [to] = one.path.slice(-1);
      if (dist(to ?? one, at) > 0.3)
        one.path = one.path.length > 1 ? [...one.path.slice(0, -1), at] : [at];
      const { hx, hy } = at,
        out = 5 * stand.side;
      one.faces = { x: at.x + hx * 5 + hy * out, y: at.y + hy * 5 - hx * out };
      goOn(one, dt);
    });
    const { ready } = cabs,
      [first] = fares;
    if (!line.boarding && ready && first && dist(first, placeOf(stand, 0, first)) < 0.5) {
      fares.shift();
      const { x, y, hx, hy } = ready;
      // A tricycle from beside it, a jeepney at its back.
      const back = doorOf(stand.craft) || 0.3,
        by = (stand.craft === 'jeepney' ? 0.3 : 1) * stand.side;
      first.path = [{ x: x - hy * by - hx * back, y: y + hx * by - hy * back }];
      if (stand.craft === 'jeepney' && stand.ahead) {
        // Along its side to the back.
        const out = (VEHICLES.jeepney.width / 2 + 0.3) * stand.side;
        first.path.unshift({ x: x - hy * out - hx * back, y: y + hx * out - hy * back });
      }
      line.boarding = { who: first, cab: ready };
    }
    const { boarding } = line;
    if (boarding) {
      const there = goOn(boarding.who, dt);
      if (there) boarding.gone ??= between(LINES.boards, rng());
      if (boarding.gone !== undefined && (boarding.gone -= dt) <= 0) {
        const { cab, who } = boarding;
        cab.aboard += who.company.length;
        cab.loaded = !mode || cab.aboard >= MARKED.seats[mode];
        line.boarding = undefined;
      }
    } else if (ready && mode) {
      // It leaves half empty rather than stand there for good.
      const { with: least, after } = MARKED.leaves[mode],
        // The last jeepney goes home, tricycles stay.
        closed = mode === 'jeepney' && !isOpen(this.hours, hour);
      ready.stood += dt;
      ready.loaded = (closed && !first) || (ready.stood > after && ready.aboard >= least);
    }
    // In a street that an event has for itself they stay where they are.
    cabs.step(dt, traffic, !view.closed?.(beside(stand.link, stand.head, 0)));
  }

  /** Somebody comes for a ride. */
  private fare(line: Line, from: Point, wet: boolean) {
    const { rng } = this,
      seed = Math.floor(rng() * 2 ** 31),
      company: Company = rng() < 0.3 ? family(seed).slice(0, 3) : alone(seed);
    const who = { company, seed, rank: rng(), umbrella: wet || rng() < 0.6, label: WAITS.fare };
    this.joins(line, onFoot(from, { ...who, scene: 'line', pace: between(LINES.pace, rng()) }));
  }
  /** Somebody who is there already gets in line. */
  joins(line: Line, who: Afoot) {
    who.scene = 'line';
    who.label = WAITS.fare;
    who.path = [...who.path, placeOf(line.stand, line.fares.length, who)];
    line.fares.push(who);
  }
  /** Everybody on foot at the stands. */
  *people(): Generator<readonly [Afoot, Doing?]> {
    for (const { fares, gone, boarding } of this.all) {
      for (const who of fares) yield [who, 'line'];
      for (const who of gone) yield [who];
      // Once they are in nobody sees them.
      if (boarding && boarding.gone === undefined) yield [boarding.who];
    }
  }
  /** `calls`: the first in line, while nobody gets in. */
  *vehicles(): Generator<{
    cab: Cab;
    craft: Craft;
    moves: boolean;
    calls: boolean;
    bound?: string | undefined;
  }> {
    for (const { cabs, stand, boarding, bound } of this.all) {
      const { craft } = stand,
        ready = boarding ? undefined : cabs.ready;
      for (const cab of cabs.line)
        yield { cab, craft, moves: !!cab.curve, calls: cab === ready, bound };
      for (const cab of cabs.leaving) yield { cab, craft, moves: true, calls: false };
    }
  }
}
