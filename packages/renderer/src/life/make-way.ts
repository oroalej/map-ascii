/**
 * How the rest of the traffic makes way for a vehicle with its siren on (SPEC.md §4). Whoever drives
 * the same way ahead of it pulls over to the right already (`prepareTraffic` in tile/junction-queue.ts). Here
 * whoever comes the other way does so too, slows down and stands until it is past, whoever wants into
 * the crossing it comes to waits, and the siren finds its own way between them all. Those in a queue
 * at a red light have no room to steer aside, so it goes by them over the middle of the street.
 *
 * Who makes way is worked out anew each step from where everyone is, so nobody has to be let go: a
 * siren that is past, stands at its stop or has stood for a few seconds holds nobody up any more.
 */
import { ROAD_AVOID } from './config';
import { emergencyParked, isUrgent } from './emergency';
import { compatible, type JunctionTable, type Movement } from './junctions';
import { steerLength, steerLimits } from './lane-steer';
import type { Mover, TileLife } from './simulate';
import { VEHICLES } from './vehicles';

export const MAKE_WAY = {
  /** So far ahead, m, a siren looks for its way. */
  look: 100,
  /** Whoever comes the other way so near, m, goes over to the right, slows down, and stands. */
  over: 60,
  slow: 45,
  stand: 14,
  /** How slow that is, m/s. A siren that has to get over to one side first goes no slower. */
  crawl: 2,
  /** How fast a siren goes past those who stand, m/s, and what it reckons with to steer round them. */
  past: 6,
  creep: 3,
  /** What stays free between two beside each other who pull over, and beside the siren, m. */
  beside: 0.45,
  side: 0.3,
  /** It keeps so far from the edges of the way it has found, m. */
  spare: 0.15,
  /** What it takes at the least beside someone who stands for it, m. */
  tight: 0.25,
  /** Before a turn to the left it keeps so much further, m: its tail swings out to the right. */
  swing: 1.1,
  /** How fast it goes over to one side at most, m/s. */
  lateral: 0.8,
  /** Slower than this, m/s, someone stands. A siren that does so for so long, s, is not waited for. */
  still: 0.4,
  patience: 3,
  /** One that does so beside its lane for so long, s, is stuck, and drives as before for so long, s. */
  stuck: 10,
  rest: 10,
  /** So near a crossing, m, it has it to itself. Whoever is so much further from it, m, is behind it. */
  crossing: 40,
  behind: 5,
  /** Within this cosine the next street goes straight on. It turns left by more than this sine. */
  straight: 0.998,
  turn: 0.4,
} as const;

/** Someone on the street a siren is on or comes to next, as seen from the siren. */
type Near = {
  m: Mover;
  /** How far ahead its middle is and half its length, m. */
  at: number;
  long: number;
  /** How far right of the middle of the street it is and half its width, m. */
  side: number;
  wide: number;
  /** m/s. */
  v: number;
  /** Whether it drives the same way. */
  same: boolean;
  /** Whether it is on the next street. */
  next: boolean;
};
/** From and to, m right of the middle of the street. */
type Range = readonly [number, number];

const speedOf = (m: Mover, pm: number) => Math.max(0, m.v ?? m.speed) / pm;

/** Whether others make way for it. Nobody does any more once it stands at its stop. */
export const comesThrough = (m: Mover) => isUrgent(m) && !emergencyParked(m);

/** What is left of some ranges without another. */
const without = (ranges: readonly Range[], from: number, to: number): Range[] =>
  ranges.flatMap(([a, b]): Range[] =>
    to <= a || from >= b
      ? [[a, b]]
      : [...(from > a ? [[a, from] as const] : []), ...(to < b ? [[to, b] as const] : [])],
  );

/** Where in some ranges is nearest to a place, a little off their ends. */
const nearest = (ranges: readonly Range[], to: number) => {
  let best = Infinity;
  for (const [a, b] of ranges) {
    const spare = Math.min(MAKE_WAY.spare, (b - a) / 2),
      at = Math.max(a + spare, Math.min(b - spare, to));
    if (Math.abs(at - to) < Math.abs(best - to)) best = at;
  }
  return best;
};

/** Who makes way for the sirens in one tile, and how. */
export class MakeWay {
  /** How fast someone may go for it at most, m/s. */
  private readonly paces = new Map<Mover, number>();
  /** Where sirens want to steer that don't get past yet, m right of the middle. */
  private readonly outs = new Map<Mover, number>();
  /** Sirens that have found their way past everyone this step. */
  private readonly sure = new Set<Mover>();
  /** What sirens near a crossing are about to do there. */
  private readonly coming: { siren: Mover; movement: Movement }[] = [];
  /** Sirens that aren't back in their lane yet. */
  private readonly over = new WeakSet<Mover>();
  /** Since when a siren stands, and when it was last asked. */
  private readonly stood = new WeakMap<Mover, { since: number; asked: number }>();
  /** Until when one that got stuck drives as before. */
  private readonly rests = new WeakMap<Mover, number>();

  constructor(private readonly life: TileLife) {}

  /** Once per step, when everyone's place on their line is known. */
  prepare(): void {
    this.paces.clear();
    this.outs.clear();
    this.sure.clear();
    this.coming.length = 0;
    const { life } = this;
    if (!life.urgentCount) return;
    for (const group of life.trafficGroups.values())
      for (const i of group) {
        const m = life.movers[i]!;
        if (m.kind === 'vehicle' && comesThrough(m)) this.clear(m, i);
      }
  }

  /** How fast someone may go for a siren, m/s. */
  pace(m: Mover): number {
    return this.paces.get(m) ?? Infinity;
  }

  /** What a siren leaves to who stands before it, m, to steer out round them once there is a way. */
  hangsBack(m: Mover, leader: Mover): number {
    const out = this.outs.get(m);
    if (out === undefined || speedOf(leader, this.life.perMeter) >= MAKE_WAY.still) return 0;
    return this.life.steerOutLength(m, leader, out);
  }

  /** Whether someone before a crossing leaves it to a siren that comes to it. */
  waits(m: Mover, movement: Movement, table: JunctionTable): boolean {
    return this.coming.some(({ siren, movement: its }) => {
      if (siren === m || its.key !== movement.key) return false;
      if (!compatible(movement, its)) return !table.granted(m, movement.key);
      // Those behind it don't take the room beyond the crossing from those before it.
      return (
        movement.line === its.line &&
        movement.dir === its.dir &&
        movement.ahead > its.ahead + MAKE_WAY.behind * this.life.perMeter
      );
    });
  }

  /**
   * Does something as if the sirens that have found their way weren't there. Who gives way to whom
   * on a narrow street (oncoming.ts) isn't for them, nor for those who make way for them.
   */
  without(work: () => void): void {
    const { trafficGroups, movers } = this.life,
      own = (i: number) => this.sure.has(movers[i]!) || this.over.has(movers[i]!),
      kept = [...trafficGroups].filter(([, group]) => group.some(own));
    for (const [key, group] of kept)
      trafficGroups.set(
        key,
        group.filter((i) => !own(i)),
      );
    work();
    for (const [key, group] of kept) trafficGroups.set(key, group);
  }

  /** Whether a siren gets on, or has only just been stopped. */
  drives(siren: Mover): boolean {
    return this.standsFor(siren) < MAKE_WAY.patience;
  }

  /** How long a siren has stood, s. Creeping on a little doesn't count as driving yet. */
  private standsFor(siren: Mover): number {
    const { time, perMeter } = this.life,
      old = this.stood.get(siren),
      // One that had its siren off for a while starts anew.
      since = old && time - old.asked < 1 ? old.since : undefined;
    if (speedOf(siren, perMeter) >= (since === undefined ? 1 : 2) * MAKE_WAY.still) {
      this.stood.delete(siren);
      return 0;
    }
    this.stood.set(siren, { since: since ?? time, asked: time });
    return time - (since ?? time);
  }

  private clear(siren: Mover, index: number) {
    const { life } = this,
      at = life.offsets[index]!,
      home = at - (siren.roadShift ?? 0),
      drives = this.drives(siren);
    if (this.over.has(siren) && this.standsFor(siren) > MAKE_WAY.stuck) {
      this.over.delete(siren);
      this.rests.set(siren, life.time + MAKE_WAY.rest);
    }
    if (life.time < (this.rests.get(siren) ?? 0)) return;
    const near = this.around(siren, index),
      way = this.through(siren, near, at, home);
    if (way !== undefined) {
      life.emergencyOffsets.set(siren, way);
      this.sure.add(siren);
    }
    for (const o of near)
      if (o.same) {
        if (life.emergencyOffsets.has(o.m)) life.emergencyOffsets.set(o.m, this.edge(o, near));
        // Whoever comes by one that stands in its own lane has nothing to do with it.
      } else if (drives || at < home - MAKE_WAY.tight)
        this.pullOver(o, near, siren, way ?? at, drives);
    if (!drives) return;
    for (const { movement } of life.junctionTable?.holds(siren) ?? [])
      if (movement.ahead < MAKE_WAY.crossing * life.perMeter) this.coming.push({ siren, movement });
  }

  /** Everyone beside a siren and ahead of it, there and on the next street, nearest first. */
  private around(siren: Mover, index: number): Near[] {
    const { life } = this,
      { movers, geo, perMeter: pm } = life,
      half = VEHICLES[siren.vehicle!].length / 2,
      out: Near[] = [];
    const add = (line: number, dir: 1 | -1, from: number, next: boolean) => {
      for (const way of [1, -1] as const)
        for (const i of life.trafficGroups.get(line * 2 + (way * dir === 1 ? 1 : 0)) ?? []) {
          const m = movers[i]!;
          // Two sirens drive one after the other, and round one at its stop as round anyone parked.
          if (i === index || m.kind !== 'vehicle' || !m.vehicle || isUrgent(m)) continue;
          const spec = VEHICLES[m.vehicle],
            long = spec.length / 2,
            at = (life.alongLine(m) * dir) / pm - from;
          if (at > (way > 0 ? MAKE_WAY.look : MAKE_WAY.over)) continue;
          if (at < -half - long || (next && at < 0)) continue;
          out.push({
            m,
            at,
            long,
            side: way * life.offsets[i]!,
            wide: spec.width / 2,
            v: speedOf(m, pm),
            same: way > 0,
            next,
          });
        }
    };
    const own = (life.alongLine(siren) * siren.dir) / pm;
    add(siren.line, siren.dir, own, false);
    const code = siren.routing?.plan?.exit ?? -1;
    if (code >= 0) {
      const end = siren.dir === 1 ? geo.starts[siren.line + 1]! - 1 : geo.starts[siren.line]!,
        { line, dir, along } = life.directedExit(code, end),
        left = (siren.dir === 1 ? life.lineLength(siren.line) / pm : 0) - own;
      if (left < MAKE_WAY.look) add(line, dir, (along * dir) / pm - left, true);
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** The furthest right someone can go, m right of the middle its own way, by whoever is beside it. */
  private edge(o: Near, near: readonly Near[]): number {
    const way = o.same ? 1 : -1,
      own = way * o.side;
    let edge = this.life.roadShiftBounds(o.m)[1];
    for (const by of near)
      if (
        by.same === o.same &&
        way * by.side > own + o.wide &&
        Math.abs(by.at - o.at) < o.long + by.long + 3
      )
        edge = Math.min(edge, Math.max(own, way * by.side - by.wide - o.wide - MAKE_WAY.beside));
    return edge;
  }

  /** Someone comes the other way, and the siren will be `way` m right of the middle. */
  private pullOver(o: Near, near: readonly Near[], siren: Mover, way: number, drives: boolean) {
    const { life } = this,
      { m } = o,
      spec = VEHICLES[siren.vehicle!],
      gap = o.at - o.long - spec.length / 2;
    if (m.maneuver || life.scenes.services.has(m) || life.narrows?.ahead(m)) return;
    // Beside it, or not waiting for it any more, it drives straight on. Its tail would swing into it.
    life.emergencyOffsets.set(m, drives && gap > 0 ? this.edge(o, near) : -o.side);
    if (!drives || o.at > MAKE_WAY.slow) return;
    const nose = life.alongLine(m) / life.perMeter + m.dir * o.long;
    const stands =
      gap < MAKE_WAY.stand &&
      way - spec.width / 2 - (o.side + o.wide) >= MAKE_WAY.tight &&
      // Nobody stands in a crossing or on the rails for it.
      ![...(life.junctionTable?.holds(m) ?? [])].some((r) => r.inside) &&
      life.railCrossings.waitingPlace(m.line, m.dir, nose, 2 * o.long) === nose;
    this.paces.set(m, stands ? 0 : MAKE_WAY.crawl);
  }

  /** Which way the street goes that a siren takes next. */
  private nextHeading(siren: Mover): readonly [number, number] {
    const { geo } = this.life,
      code = siren.routing?.plan?.exit ?? -1,
      end = siren.dir === 1 ? geo.starts[siren.line + 1]! - 1 : geo.starts[siren.line]!;
    return code >= 0 ? this.life.endHeading(code, end) : [siren.hx, siren.hy];
  }

  /**
   * How far right of the middle a siren gets past those before it, m, if it does: as near to its own
   * lane as it can. It only sets out past a queue if it gets past all of it, as it can't stay beside
   * it in the way of whoever comes.
   */
  private through(siren: Mover, near: readonly Near[], at: number, home: number) {
    const { life } = this;
    if (life.scenes.services.has(siren) || life.narrows?.ahead(siren)) return;
    // Until it is back in its lane it looks where it goes.
    if (at > home - MAKE_WAY.tight) this.over.delete(siren);
    const first = near.find((o) => o.same && o.at > 0);
    if (!first && !this.over.has(siren)) return;
    // In a narrow street it stays behind whoever drives, and only gets past those who stand.
    if (first && first.v >= MAKE_WAY.still && !this.over.has(siren) && life.staysInLine(siren))
      return;
    const { length, width } = VEHICLES[siren.vehicle!],
      half = length / 2,
      clear = width / 2 + MAKE_WAY.side,
      v = Math.max(1, speedOf(siren, life.perMeter)),
      road: readonly Range[] = [life.roadShiftBounds(siren)],
      limits = steerLimits(siren.vehicle, MAKE_WAY.creep),
      [hx, hy] = this.nextHeading(siren),
      bent = siren.hx * hx + siren.hy * hy < MAKE_WAY.straight,
      turnsLeft = siren.hx * hy - siren.hy * hx < -MAKE_WAY.turn;
    // Everyone in turn, with what they take of the street.
    const taken = near
      .filter((o) => o.at + o.long > 0)
      .map((o) => {
        // Whoever drives is further over by the time it is there.
        const time = Math.max(0, o.at - o.long - half) / Math.max(1, o.same ? v - o.v : v + o.v),
          far = this.edge(o, near) - (o.same ? o.side : -o.side),
          shift = o.v < MAKE_WAY.still ? 0 : Math.max(0, Math.min(far, ROAD_AVOID.restore * time)),
          side = o.side + (o.same ? shift : -shift);
        return {
          o,
          from: o.at - o.long,
          to: o.at + o.long,
          // It never goes by on the wrong side of whoever comes.
          left: o.same ? side - o.wide - clear : -Infinity,
          right: side + o.wide + clear,
        };
      });
    let free = road,
      beside = false;
    for (const { o, from, left, right } of taken) {
      const wide =
          turnsLeft && o.same && !o.next ? without(free, left - MAKE_WAY.swing, right) : [],
        rest = wide.length ? wide : without(free, left, right);
      if (rest.length) {
        free = rest;
        beside ||= from < half;
        continue;
      }
      // It gets from one side to the other in between, or back in behind whoever drives its way.
      const other = without(road, left, right),
        back: readonly Range[] = other.length ? other : [[home, home]],
        there = nearest(back, home),
        kept = taken
          .filter((t) => t.from < from && t.left < there && there < t.right)
          .reduce((end, t) => Math.max(end, t.to), -Infinity),
        room = from - kept - half - (o.same && !other.length ? half : 0),
        shift = Math.min(
          ...free.flatMap(([a, b]) => back.map(([c, d]) => Math.max(0, c - b, a - d))),
        );
      if ((!o.next || !bent) && room >= steerLength(shift, 0, limits)) break;
      // Next to someone already, it goes on past them at least.
      if (beside) break;
      this.outs.set(siren, nearest(free, home));
      life.emergencyOffsets.delete(siren);
      return;
    }
    const way = nearest(free, beside ? at : home);
    if (way < home - MAKE_WAY.tight) this.over.add(siren);
    // No faster than it gets over in time.
    for (const { o, from, left, right } of taken) {
      const off =
        Math.abs(nearest(without(road, left, right), at) - at) - (MAKE_WAY.side - MAKE_WAY.tight);
      if (off <= 0 || off === Infinity) continue;
      const pace = Math.max(0, from - half) / (off / MAKE_WAY.lateral + 0.5) + (o.same ? o.v : 0);
      this.slow(siren, Math.max(MAKE_WAY.crawl, pace));
    }
    // Too near to who stands before it to steer out, it backs up a little first.
    const boxed = taken.find((t) => t.o.same && t.from > half - 1 && at > t.left && at < t.right);
    if (boxed && boxed.o.v < MAKE_WAY.still && !this.drives(siren)) {
      const short = life.steerOutLength(siren, boxed.o.m, way) + 1 - (boxed.from - half);
      if (short > 0 && short < ROAD_AVOID.room) life.askBack(siren);
    }
    if (taken.some(({ o, from }) => o.same && o.v < MAKE_WAY.still && from < 2 * length))
      this.slow(siren, MAKE_WAY.past);
    return way;
  }

  private slow(m: Mover, pace: number) {
    this.paces.set(m, Math.min(this.pace(m), pace));
  }
}
