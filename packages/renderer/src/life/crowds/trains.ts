/**
 * When a train stops (SPEC.md §4 "Crowds"): its passengers pour out of every door over the platform
 * while those who waited squeeze in, and then the crowd thins out: some get in line for a tricycle,
 * the others walk into the streets.
 */
import { between, clamp, dist, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import type { TileId } from '../../tiles';
import { TRAIN } from '../config';
import { random } from '../random';
import { LifeLine } from '../geometry';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { trainCars } from '../tile/trains';
import type { RunningTrain } from '../train-motion';
import { VEHICLES } from '../vehicles';
import { goOn, onFoot, type Afoot } from './afoot';
import { alone, family } from './company';
import type { Doing } from './cues';
import type { CrowdGround } from './ground';
import type { Goal } from './goals';
import type { CrowdNet, View } from './net';
import { LINES, type Line, type Lines } from './lines';
import { legsBetween, pickGoal, sendAlong, trailTo, type Stream } from './streams';
import { pointOn, type Plan } from './streets';
import type { CrowdWalkers } from './walkers';

export const TRAINS = {
  /** Stations so far outside the view, m, still have people. */
  around: 120,
  /** A train belongs to the station that is no farther from it than this, m. */
  near: TRAIN.stationReach + 45,
  /** How many come out of a coach, by how busy the hour is, and within how many s. */
  out: [12, 22],
  within: 8,
  /** Those who get in begin so long after it stopped, s: they don't wait for the last one. */
  squeezes: 3.5,
  /** How many wait for the next train, and how long it is from one of them to the next, s. */
  waits: [8, 20],
  comes: [2, 7],
  /** Doors are so far from the middle of a coach, as a share of its length. */
  doors: [-0.36, 0.36],
  /** The platform begins so far from the middle of the track, and is so wide, m. */
  edge: 2.1,
  deep: 2.6,
  pace: [1.15, 1.7],
  /** How many go for a tricycle, if there is a line. */
  rides: 0.35,
  /** Ways into the streets. */
  ways: 6,
} as const;
const SALT = 0x7472_6169;
export const TRAIN_LABELS = {
  off: 'Passenger who just got off the train (simulated)',
  waits: 'Waiting for the train (simulated)',
} as const;
const WORLD: TileId = { z: 0, x: 0, y: 0 };

type Side = { x: number; y: number };
/** A track beside a platform: a place on it, the way it goes, and to which side the platform is. */
type Platform = { at: Point; along: Side; out: Side };
type Stop = {
  train: RunningTrain;
  /** Doors on the side of the platform. */
  doors: Point[];
  /** Since when it stands there, s, and who is still to come out, when and by which door. */
  since: number;
  queue: { at: number; door: Point }[];
};
export type Station = {
  goal: Goal;
  platform?: Platform | undefined;
  /** The way from the platform to the street. */
  gate: Point;
  waiting: Afoot[];
  /** On their way to the street, and what they do then. */
  off: { who: Afoot; then: Line | Stream | undefined }[];
  getIn: Afoot[];
  next: number;
  streams: Stream[];
  stop?: Stop | undefined;
  /** The train that stopped here last, until it has gone. */
  last?: Mover | undefined;
};

/** Whether nothing stands on the straight way from one place to another. */
export function walkable(ground: CrowdGround, a: Point, b: Point): boolean {
  const far = dist(a, b),
    steps = Math.ceil(far / 0.8);
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    const lie = ground.at({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (lie === 'wall' || lie === 'shut') return false;
  }
  return true;
}
/** Along the platform to where nothing is in the way any more, and from there to the street. */
export function wayOut(
  ground: CrowdGround,
  from: Point,
  { along }: Platform,
  gate: Point,
): Point[] {
  if (walkable(ground, from, gate)) return [gate];
  for (let by = 4; by <= 72; by += 4)
    for (const way of [by, -by]) {
      const via = { x: from.x + along.x * way, y: from.y + along.y * way };
      if (walkable(ground, via, gate) && walkable(ground, from, via)) return [via, gate];
    }
  return [gate];
}

export class TrainCrowds {
  readonly stations = new Map<string, Station>();
  private readonly rng = random(SALT);

  constructor(
    private readonly walkers: CrowdWalkers,
    private readonly lines: Lines,
    private readonly tiles: () => Iterable<TileLife>,
    private readonly trains: () => readonly RunningTrain[],
  ) {}
  clear() {
    this.stations.clear();
  }

  /** `busy`: how many are about at this hour, 0 to 1. */
  step(dt: number, busy: number, net: CrowdNet, view: View, fresh: boolean) {
    for (const [key, { goal }] of this.stations)
      if (!view.near(goal, TRAINS.around + 60)) this.stations.delete(key);
    const goals = net.goals.filter(
      (goal) => goal.kind === 'station' && view.near(goal, TRAINS.around),
    );
    if (!goals.length && !this.stations.size) return;
    const trains = this.trains();
    for (const goal of goals) {
      const key = `${Math.round(goal.x / 8)}/${Math.round(goal.y / 8)}`;
      if (this.stations.has(key)) continue;
      const { link, at } = goal.place;
      const gate = edgeBefore(goal, link, at);
      const track = trackBy(net.plan, this.tiles(), goal);
      const platform = track && platformBeside(net.ground, track.at, track.along, gate);
      this.stations.set(key, {
        goal,
        platform,
        gate,
        waiting: [],
        off: [],
        getIn: [],
        next: 0,
        streams: [],
      });
    }
    for (const station of this.stations.values()) {
      this.arrival(station, trains, busy, net);
      this.platform(station, busy, net, fresh);
      this.move(station, dt, net);
    }
  }

  private arrival(station: Station, trains: readonly RunningTrain[], busy: number, net: CrowdNet) {
    const { rng } = this;
    const { stop, goal } = station;
    if (stop) {
      const { m } = stop.train;
      if (trains.some((one) => one.m === m) && m.pause > 0) return;
      // Whoever is not in by now waits for the next one.
      station.waiting.push(...station.getIn.splice(0));
      station.stop = undefined;
      station.last = m;
      this.seat(station, net);
      return;
    }
    const train = trains.find(({ life, m }) => {
      if (m === station.last || !(m.pause > 0)) return false;
      return dist(net.plan.from(life.tile, m), goal) < TRAINS.near;
    });
    if (!train) return;
    const { life, m } = train;
    const doors: Point[] = [];
    let platform = station.platform;
    for (const { lng, lat, ahead, vehicle } of trainCars(life, m).slice(1)) {
      const at = net.plan.from(WORLD, lngLatToTile(WORLD, lng, lat)),
        to = net.plan.from(WORLD, lngLatToTile(WORLD, ahead![0], ahead![1])),
        far = dist(at, to) || 1,
        along = { x: (to.x - at.x) / far, y: (to.y - at.y) / far };
      platform ??= platformBeside(net.ground, at, along, station.gate);
      // The platform stays on its side, whichever way the train goes.
      const side = Math.sign(-along.y * platform.out.x + along.x * platform.out.y) || 1,
        out = { x: -along.y * side, y: along.x * side };
      for (const share of TRAINS.doors) {
        const by = share * VEHICLES[vehicle!].length;
        doors.push({
          x: at.x + along.x * by + out.x * 1.5,
          y: at.y + along.y * by + out.y * 1.5,
        });
      }
    }
    if (!doors.length || !platform) return;
    station.platform = platform;
    const each = Math.round((between(TRAINS.out, busy) * (0.8 + 0.4 * rng())) / 2);
    const queue = doors.flatMap((door) =>
      Array.from({ length: each }, () => ({ at: 0.6 + rng() ** 1.4 * TRAINS.within, door })),
    );
    station.stop = { train, doors, since: 0, queue: queue.sort((a, b) => a.at - b.at) };
    for (const line of this.lines.all) if (dist(line.stand.at, goal) < 160) line.rush = LINES.after;
    this.seat(station, net);
  }

  /** Those who wait for the next train, and which way people go who got off. */
  private platform(station: Station, busy: number, net: CrowdNet, fresh: boolean) {
    const { rng } = this,
      { goal, streams } = station;
    if (streams.length < TRAINS.ways) {
      const to =
        rng() < 0.5
          ? pickGoal(net.goals, goal, ['work', 'school', 'plaza'], rng())?.place
          : net.streets.nearest(
              { x: goal.x + (rng() - 0.5) * 700, y: goal.y + (rng() - 0.5) * 700 },
              60,
            );
      const trail = to && trailTo(net, legsBetween(net, to, goal, true), rng());
      if (trail) {
        const into = trail.doors.filter(({ at }) => at > 40);
        const gate = { x: trail.xs[0]!, y: trail.ys[0]!, at: 0, main: false };
        if (into.length)
          streams.push({
            trail,
            scene: 'train',
            out: [gate],
            in: into,
            most: 500,
            left: 0,
            wait: 0,
          });
      }
    }
    if (!station.platform || station.stop) return;
    const wanted = Math.round(between(TRAINS.waits, busy));
    while (station.waiting.length < wanted && (fresh || station.next <= 0)) {
      station.next = between(TRAINS.comes, rng());
      const one = this.somebody(station.gate, TRAIN_LABELS.waits);
      station.waiting.push(one);
      this.place(station, one, station.waiting.length - 1, net);
      if (fresh) Object.assign(one, one.path.at(-1), { path: [] });
      if (!fresh) break;
    }
  }
  private somebody(at: Point, label: string): Afoot {
    const { rng } = this,
      seed = Math.floor(rng() * 2 ** 31);
    const company = rng() < 0.25 ? family(seed).slice(0, 3) : alone(seed);
    return onFoot(at, {
      ...{ company, seed, label, rank: rng(), umbrella: rng() < 0.6, scene: 'train' },
      pace: between(TRAINS.pace, rng()),
    });
  }
  /** Where the `i`th stands who waits: all along the platform, more of them near the way out. */
  private place({ platform, gate }: Station, one: Afoot, i: number, net: CrowdNet) {
    const { at, along, out } = platform!;
    const share = (one.seed % 1009) / 1009 - 0.5,
      by = share * 46,
      off = TRAINS.edge + 0.5 + ((i * 7) % 5) * 0.45;
    const to = { x: at.x + along.x * by + out.x * off, y: at.y + along.y * by + out.y * off };
    const back = wayOut(net.ground, to, platform!, gate);
    one.path = [...back.slice(0, -1).reverse(), to];
    one.faces = { x: to.x - out.x * 9, y: to.y - out.y * 9 };
  }

  /** Those who wait go to a door once most of the others are out; and stay away from it until then. */
  private seat(station: Station, net: CrowdNet) {
    station.next = between(TRAINS.comes, this.rng()) + 4;
    if (!station.stop) station.waiting.forEach((one, i) => this.place(station, one, i, net));
  }

  private move(station: Station, dt: number, net: CrowdNet) {
    const { stop, waiting, getIn, off, platform } = station,
      { rng } = this;
    station.next -= dt;
    if (stop && platform) {
      stop.since += dt;
      while (stop.queue[0] && stop.queue[0].at <= stop.since)
        this.getsOff(station, stop.queue.shift()!.door, net);
      const leaves = stop.train.m.pause;
      if (stop.since > TRAINS.squeezes && leaves > 1.5 && waiting.length) {
        for (const one of waiting) {
          const door = stop.doors.reduce((a, b) => (dist(a, one) < dist(b, one) ? a : b));
          one.path = [door];
          one.hurry = 1.1 + 0.4 * rng();
        }
        getIn.push(...waiting.splice(0));
      }
      // The last ones run.
      if (leaves < 5) for (const one of getIn) one.hurry = 1.9;
    }
    for (const one of waiting) goOn(one, dt);
    for (let i = getIn.length - 1; i >= 0; i--) if (goOn(getIn[i]!, dt)) getIn.splice(i, 1);
    for (let i = off.length - 1; i >= 0; i--) {
      const { who, then } = off[i]!;
      if (!goOn(who, dt)) continue;
      off.splice(i, 1);
      if (then && 'fares' in then) this.lines.joins(then, who);
      else if (then) this.goesOn(who, then);
    }
  }
  private getsOff(station: Station, door: Point, net: CrowdNet) {
    const { platform, gate, streams, goal } = station,
      { rng } = this,
      { along, out } = platform!;
    const who = this.somebody(door, TRAIN_LABELS.off);
    const by = (rng() - 0.5) * 3,
      deep = TRAINS.edge - 1.5 + 0.6 + rng() * TRAINS.deep;
    const first = {
      x: door.x + out.x * deep + along.x * by,
      y: door.y + out.y * deep + along.y * by,
    };
    const way = wayOut(net.ground, first, platform!, gate).map((p, i, all) =>
      // Not all of them through the same point.
      i === all.length - 1
        ? { x: p.x + (rng() - 0.5) * 2, y: p.y + (rng() - 0.5) * 2 }
        : { x: p.x + out.x * (rng() - 0.5) * 1.6, y: p.y + out.y * (rng() - 0.5) * 1.6 },
    );
    who.path = [first, ...way];
    const line = this.lines.all.find(
      ({ stand, fares }) =>
        fares.length < 8 && dist(stand.at, goal) < 160 && walkable(net.ground, gate, stand.at),
    );
    const then = line && rng() < TRAINS.rides ? line : streams[Math.floor(rng() * streams.length)];
    station.off.push({ who, then });
  }
  /** Out in the street they go on like all the others there, from where they are. */
  private goesOn(who: Afoot, { trail, ...stream }: Stream) {
    const at = { x: who.x, y: who.y, at: 0, main: false };
    const { company, pace, label, seed } = who;
    sendAlong(
      this.walkers,
      { ...stream, trail, out: [at] },
      { company, pace, label, seed },
      this.rng,
    );
  }

  *people(): Generator<readonly [Afoot, Doing?]> {
    for (const { waiting, getIn, off } of this.stations.values()) {
      for (const who of waiting) yield [who, 'platform'];
      for (const who of getIn) yield [who, 'boards'];
      for (const { who } of off) yield [who, 'arrives'];
    }
  }
}

/** The edge of the street before the station. */
function edgeBefore(goal: Goal, link: Goal['place']['link'], at: number): Point {
  const p = pointOn(link, at),
    far = dist(p, goal) || 1,
    off = Math.min(far, link.width / 2 + 1);
  return { x: p.x + ((goal.x - p.x) / far) * off, y: p.y + ((goal.y - p.y) / far) * off };
}

/** The track that a station is at: the place on it that is nearest, and the way it goes there. */
function trackBy(plan: Plan, tiles: Iterable<TileLife>, goal: Point) {
  let best: { at: Point; along: Side } | undefined,
    least: number = TRAINS.near;
  for (const { tile, geo } of tiles)
    for (let line = 0; line < geo.kinds.length; line++) {
      if (geo.kinds[line] !== LifeLine.rail) continue;
      for (let v = geo.starts[line]!; v < geo.starts[line + 1]! - 1; v++) {
        const [a, b] = [v, v + 1].map((i) =>
            plan.from(tile, { x: geo.coords[i * 2]!, y: geo.coords[i * 2 + 1]! }),
          ) as [Point, Point],
          [dx, dy] = [b.x - a.x, b.y - a.y],
          run = Math.hypot(dx, dy) || 1,
          t = clamp(((goal.x - a.x) * dx + (goal.y - a.y) * dy) / run ** 2),
          at = { x: a.x + dx * t, y: a.y + dy * t };
        if (dist(at, goal) >= least) continue;
        least = dist(at, goal);
        best = { at, along: { x: dx / run, y: dy / run } };
      }
    }
  return best;
}

/** On which side of a coach people get out: where there is room, and rather toward the street. */
export function platformBeside(ground: CrowdGround, at: Point, along: Side, gate: Point): Platform {
  const sides = [1, -1].map((side) => {
    const out = { x: -along.y * side, y: along.x * side };
    let room = 0;
    for (let by = -20; by <= 20; by += 4)
      for (const off of [TRAINS.edge + 0.5, TRAINS.edge + TRAINS.deep]) {
        const lie = ground.at({
          x: at.x + along.x * by + out.x * off,
          y: at.y + along.y * by + out.y * off,
        });
        room += +(lie === 'open' || lie === 'street');
      }
    const toward = (gate.x - at.x) * out.x + (gate.y - at.y) * out.y > 0;
    return { out, worth: room + (toward ? 8 : 0) };
  });
  const { out } = sides[0]!.worth >= sides[1]!.worth ? sides[0]! : sides[1]!;
  return { at, along, out };
}
