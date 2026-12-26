/**
 * How drivers take the potholes of a tile (SPEC.md §4 "Potholes", potholes.ts). Whoever drives with
 * care steers round them, a little to the left or right within its own half of the road, so that no
 * wheel goes in; where it has no room for that it eases off and goes through slowly. The others
 * drive on as if nothing was there: they are the ones who splash (pothole-hits.ts).
 *
 * The way round is worked out once per lane and kind of vehicle, over all of its holes together, so
 * several in a row give one calm line. Holes come and go (a day later, or once a crew was there):
 * whoever is on the street then goes over from the way it had to the new one, from where it is on,
 * so nobody ever jumps sideways.
 */
import { TILE_EXTENT as EXTENT } from '@atlas/shared';
import { FILLET, FILLET_RUN_ON_M, MIDDLE_GAP_M, ROAD_MARGIN_M } from './config';
import { bendAt, bendClears, bendSlope, LANE_BEND, type LaneSpec } from './lane-clearance';
import { approach } from './motion';
import { NARROWS } from './narrows';
import { HITS } from './pothole-hits';
import type { Hole } from './potholes';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';

type Steering = {
  /** How far a wheel keeps from the edge of a hole where there is room for that, m. */
  misses: number;
  /** How far one goes to the side and back again to miss a hole, m, all in all. */
  worth: number;
};

export const HOLE_LANES = {
  /**
   * How many go through them as if they weren't there, by kind, 0-1: nearly half of all, and
   * whoever is out for the city.
   */
  careless: {
    ...{ motorcycle: 0.35, tricycle: 0.4, bicycle: 0.1, pedicab: 0.15, default: 0.5 },
    ...{ ambulance: 1, police: 1, firetruck: 1, garbagetruck: 1, roller: 1 },
    ...{ dumptruck: 1, grader: 1 },
  } as Partial<Record<CraftType | 'default', number>>,
  /** Nobody goes out of their way for one less deep than this, 0-1. */
  minds: 0.42,
  /** What missing one of those is worth all the same, where one steers anyway, m. */
  slight: 0.2,
  /** How fast one goes through the least deep of the others, and through the deepest, m/s. */
  pace: [3.5, 2.5],
  /** How much slower through a full one, as a share: nobody sees how deep it is. */
  hides: 0.15,
  /** One brakes so hard for it, m/s², and not at all any more if that would take so much, */
  brake: 2,
  late: 3.5,
  /** with so many metres to spare; and is as slow as it wants to be so far before it. */
  slack: 1,
  before: 0.5,
  /** How far ahead one looks out for them, m. */
  look: 60,
  /** Those nearer to each other than this are taken in one go, m, without speeding up in between. */
  joined: 12,
  /** One stays to the side for so long rather than going back in between, m. */
  holdM: 30,
  /** Sideways metres per metre of travel, at most, and the radius its bends are rounded over, m. */
  slope: 0.05,
  smoothM: 4,
  /** Those on two or three wheels steer more often, and further. */
  steers: { misses: 0.1, worth: 2.5 },
  nimble: { misses: 0.15, worth: 4 },
  /** Where there is none it still keeps so far off, m; and being that near counts so much of a hit. */
  grazes: 0.02,
  near: 0.15,
  /** So far around road works they don't matter: everyone goes slowly there, in a lane of its own, m. */
  works: 20,
  /** Over how much road one goes over from an old way to a new one, m, and per metre aside. */
  over: { least: 12, perM: 40 },
  /** How far inside the tile a way round stays, m: beyond, another tile leads the way. */
  tile: 3,
} as const;

const NIMBLE: ReadonlySet<CraftType> = new Set([
  ...(['motorcycle', 'tricycle', 'bicycle', 'pedicab'] as const),
]);
/** Where the wheels run, m right of the middle of a vehicle, as pothole-hits.ts has them. */
const tracksOf = (vehicle: CraftType): readonly number[] => {
  const { width } = VEHICLES[vehicle],
    right = width * HITS.track;
  if (vehicle === 'motorcycle' || vehicle === 'bicycle') return [0];
  return [vehicle === 'tricycle' || vehicle === 'pedicab' ? -0.2 * width : -right, right];
};

const CARE_SALT = 6131.807;
/**
 * Whether a driver minds potholes at all. Read from its `rank`, like all that drivers are like
 * (temperament.ts). A truck that is sent somewhere (`service`) goes straight on.
 */
export function minds(m: Mover): boolean {
  if (m.kind !== 'vehicle' || !m.vehicle || m.train || m.emergency || m.service) return false;
  const { careless } = HOLE_LANES,
    value = m.rank * CARE_SALT + 0.5;
  return value - Math.floor(value) >= (careless[m.vehicle] ?? careless.default!);
}

/** A hole that a driver goes through slowly: from where to where its middle is slow, m. */
type Take = { from: number; to: number; hole: number; pace: number; joins: boolean };
/** A way round: how far to the side at each `LANE_BEND.sampleM`, on top of what the lane does. */
type Way = {
  more?: Float32Array | undefined;
  /** Both together, for as long as the lane does the same. */
  under?: Float32Array | undefined;
  sum?: Float32Array | undefined;
};
/** How one kind of vehicle takes the holes of a lane. */
type Plan = Way & { takes: readonly Take[] };
/** How one driver gets from the way it had to the one it is to have. */
type Own = Way & {
  m: Mover;
  /** From there on it is the same as everyone's, m. */
  until: number;
  /** Whether it is out of its lane, to overtake: then it keeps to no way round. */
  out: boolean;
};
type Lane = {
  line: number;
  dir: 1 | -1;
  /** How many lanes there are side by side. */
  count: number;
  /** In the order they come. */
  holes: readonly Hole[];
  plans: Map<CraftType, (Plan | undefined)[]>;
  /** By `rank`, which copies of a mover share with it. */
  own: Map<number, Own>;
};

const laneKey = (line: number, dir: 1 | -1) => line * 2 + (dir === 1 ? 1 : 0);
const alike = (a: readonly Hole[], b: readonly Hole[]) =>
  a.length === b.length &&
  a.every((hole, i) => {
    const { id, length, width } = b[i]!;
    return hole.id === id && hole.length === length && hole.width === width;
  });

export class HoleLanes {
  private readonly lanes = new Map<number, Lane>();
  private holes: readonly Hole[] = [];
  /** Which of them don't matter now. */
  private readonly muted: boolean[] = [];
  /** Whether they have changed, and whether the ground has. */
  private due = false;
  private stale = false;

  constructor(private readonly life: TileLife) {}

  /** What stands beside the streets has changed, so the ways round are looked at again. */
  reground() {
    this.stale = this.due = true;
  }

  /**
   * Once a step, after everyone has moved. While the days fly by (`atOnce`) every step brings other
   * holes: those there are at the end are soon enough.
   */
  step(holes: readonly Hole[], atOnce: boolean) {
    const { muted, life } = this,
      { narrows } = life,
      before = this.lanes.size;
    let same = holes === this.holes;
    holes.forEach((hole, i) => {
      const mute = hole.shut || (!!narrows && this.besideWorks(hole));
      if (mute === muted[i]) return;
      muted[i] = mute;
      same = false;
    });
    muted.length = holes.length;
    this.holes = holes;
    this.due ||= !same;
    if (this.due && (same || !atOnce)) this.settle();
    if (this.lanes.size) this.follow();
    if (before || this.lanes.size) life.memos.changed();
  }
  private besideWorks({ line, side, from, to }: Hole): boolean {
    const { life } = this,
      pm = life.perMeter,
      middle = ((from + to) / 2) * pm;
    const along = side === 1 ? middle : life.lineLength(line) - middle;
    return life.narrows!.near(line, along, HOLE_LANES.works * pm);
  }

  /** Every lane gets the holes there are now, and whoever drives there goes over to the new way. */
  private settle() {
    const { life, lanes, stale, muted } = this;
    this.due = this.stale = false;
    const now = new Map<number, Hole[]>();
    this.holes.forEach((hole, i) => {
      if (muted[i]) return;
      const key = laneKey(hole.line, hole.side),
        on = now.get(key);
      if (on) on.push(hole);
      else now.set(key, [hole]);
    });
    const before = new Map<number, Lane>();
    for (const key of new Set([...lanes.keys(), ...now.keys()])) {
      const old = lanes.get(key),
        holes = (now.get(key) ?? []).sort((a, b) => a.from - b.from);
      if (old && !stale && alike(old.holes, holes)) {
        old.holes = holes;
        continue;
      }
      const line = key >> 1;
      const lane: Lane = {
        ...{ line, dir: key & 1 ? 1 : -1, holes, plans: new Map() },
        count: life.directionalLanes(line).count,
        own: old?.own ?? new Map<number, Own>(),
      };
      if (old) before.set(key, old);
      lanes.set(key, lane);
      // Nobody has seen anyone here yet.
      if (life.present < NARROWS.unseen) lane.own.clear();
      else if (!old) before.set(key, { ...lane, holes: [], plans: new Map() });
    }
    if (!before.size || life.present < NARROWS.unseen) return;
    for (const m of life.movers) {
      const key = laneKey(m.line, m.dir),
        old = before.get(key);
      if (!old || !minds(m)) continue;
      const lane = lanes.get(key)!,
        own = lane.own.get(m.rank);
      const had = own ? own.more : old.plans.get(m.vehicle!)?.[indexOf(lane, m)]?.more;
      this.goOver(lane, m, had, !!own?.out);
    }
  }

  /** Whoever pulls out to overtake leaves the way round, and gets back onto it afterwards. */
  private follow() {
    const { life, lanes } = this;
    for (const m of life.movers) {
      if (m.kind !== 'vehicle') continue;
      const lane = lanes.get(laneKey(m.line, m.dir));
      if (!lane) continue;
      const own = lane.own.size ? lane.own.get(m.rank) : undefined,
        out = !!m.maneuver;
      if (out === !!own?.out || !minds(m)) continue;
      this.goOver(lane, m, own ? own.more : this.planOf(lane, m).more, out);
    }
    for (const [key, lane] of lanes) {
      for (const [rank, { m, until, out }] of lane.own)
        if (
          m.line !== lane.line ||
          m.dir !== lane.dir ||
          (!out && life.travelled(m) > until) ||
          !life.movers.includes(m)
        )
          lane.own.delete(rank);
      if (!lane.holes.length && !lane.own.size) lanes.delete(key);
    }
  }

  /** From where it is on, a driver goes over from the way it `had` to that of its lane, or to none. */
  private goOver(lane: Lane, m: Mover, had: Float32Array | undefined, out: boolean) {
    const to = out ? undefined : this.planOf(lane, m).more,
      at = this.life.travelled(m);
    const gap = (i: number) => (had?.[i] ?? 0) - (to?.[i] ?? 0);
    // Where it is now, and its slope there, take in the samples up to two further on.
    const start = Math.floor(at / LANE_BEND.sampleM) + 2,
      count = (had ?? to)?.length ?? 0,
      { least, perM } = HOLE_LANES.over;
    let most = 0;
    for (let i = Math.max(0, start - 3); i < Math.min(count, start + least); i++)
      most = Math.max(most, Math.abs(gap(i)));
    const over = Math.max(least, most * perM) / LANE_BEND.sampleM;
    const more =
      most < 1e-3
        ? to
        : Float32Array.from({ length: count }, (_, i) => {
            const u = Math.max(0, Math.min(1, (i - start) / over));
            return (to?.[i] ?? 0) + gap(i) * (1 - u * u * (3 - 2 * u));
          });
    if (most < 1e-3 && !out) lane.own.delete(m.rank);
    else lane.own.set(m.rank, { m, more, out, until: (start + over + 2) * LANE_BEND.sampleM });
  }

  /** How fast a driver goes with these holes ahead, tile units a second: at most `pace`. */
  target(m: Mover, pace: number): number {
    const lane = this.lanes.size && this.lanes.get(laneKey(m.line, m.dir));
    // Whoever overtakes isn't in its lane.
    if (!lane || m.maneuver || !minds(m)) return pace;
    const { takes } = this.planOf(lane, m);
    if (!takes.length) return pace;
    const { perMeter: pm } = this.life,
      { brake, late, slack, hides } = HOLE_LANES,
      at = this.life.travelled(m),
      v = (m.v ?? m.speed) / pm;
    let target = Infinity,
      passed: number | undefined;
    for (const { from, to, pace: dry, hole, joins } of takes) {
      const slow = dry * (1 - hides * lane.holes[hole]!.level);
      if (at > to) {
        passed = slow;
        continue;
      }
      const room = Math.max(0, from - at);
      if (room > HOLE_LANES.look) break;
      // Too late to brake for it: it goes through as fast as it is.
      if (v <= approach(room + slack, slow, late)) {
        target = Math.min(target, approach(room, slow, brake));
        // On the short way from one to the next nobody speeds up.
        if (joins && passed !== undefined) target = Math.min(target, Math.max(slow, passed));
      }
      passed = undefined;
    }
    return Math.min(pace, target * pm);
  }

  /** How a driver's lane goes round them, where it goes along `under` without them. */
  bend(
    m: Mover,
    vehicle: CraftType,
    line: number,
    dir: 1 | -1,
    preference: number,
    under: Float32Array | undefined,
  ): Float32Array | undefined {
    const lane = this.lanes.size && this.lanes.get(laneKey(line, dir));
    if (!lane || !minds(m)) return under;
    const way =
      (lane.own.size && lane.own.get(m.rank)) || this.planFor(lane, vehicle, indexAt(lane, vehicle, preference)); // prettier-ignore
    const { more } = way;
    if (!more) return under;
    // The same array for as long as nothing changes: others remember what they know of it.
    if (way.sum && way.under === under) return way.sum;
    way.under = under;
    return (way.sum = under ? under.map((shift, i) => shift + (more[i] ?? 0)) : more);
  }

  private planOf(lane: Lane, m: Mover): Plan {
    return this.planFor(lane, m.vehicle!, indexOf(lane, m));
  }
  private planFor(lane: Lane, vehicle: CraftType, index: number): Plan {
    let plans = lane.plans.get(vehicle);
    if (!plans) lane.plans.set(vehicle, (plans = []));
    return (plans[index] ??= planOver(this.life, lane, vehicle, index));
  }
}

const indexAt = ({ count }: Lane, vehicle: CraftType, preference: number) =>
  VEHICLES[vehicle].curb ? count - 1 : Math.min(count - 1, Math.floor(preference * count));
const indexOf = (lane: Lane, m: Mover) => indexAt(lane, m.vehicle!, m.chosenLane ?? m.lane);

/** How a kind of vehicle takes the holes of a lane: where it goes round, and where it slows down. */
function planOver(life: TileLife, lane: Lane, vehicle: CraftType, index: number): Plan {
  const { line, dir, count, holes } = lane;
  if (!holes.length) return { takes: [] };
  const { lane: spec, bend: under, terrain } = life.laneOn(vehicle, line, dir, (index + 0.5) / count); // prettier-ignore
  const { smoothM } = HOLE_LANES,
    axle = spec.length * HITS.axle,
    tracks = tracksOf(vehicle),
    steering: Steering = NIMBLE.has(vehicle) ? HOLE_LANES.nimble : HOLE_LANES.steers;
  /** Whether a wheel is in a hole, or nearer to it than `gap`, while the middle is so far aside. */
  const within = ({ across: [inner, outer] }: Hole, middle: number, gap: number) =>
    tracks.some(
      (track) =>
        middle + track + HITS.tire + gap > inner && middle + track - HITS.tire - gap < outer,
    );
  const usual = (s: number) => spec.base + (under ? bendAt(under, s) : 0);
  const hits = (hole: Hole, more: Float32Array | undefined) => {
    for (let s = hole.from; ; s = Math.min(hole.to, s + 0.5)) {
      for (const wheel of [axle, -axle]) {
        const at = s - wheel,
          slope = more ? bendSlope(more, at) : 0;
        if (within(hole, usual(at) + (more ? bendAt(more, at) : 0) + slope * wheel, 0)) return true;
      }
      if (s >= hole.to) return false;
    }
  };
  const inWay = holes.map((hole) => hits(hole, undefined));
  let more: Float32Array | undefined;
  if (terrain && holes.some(({ depth }, i) => inWay[i] && depth >= HOLE_LANES.minds)) {
    const [lo, hi] = roomFor(life, lane, spec, index, under);
    // Where it would touch what stands beside the road on its way round, it keeps off that side.
    for (let attempt = 0; attempt < 3; attempt++) {
      more = wayRound(holes, { lo, hi, steering, axle, usual, within });
      if (more) more = worthIt(more, holes, inWay, hits);
      if (!more) break;
      const sum = under ? under.map((shift, i) => shift + (more![i] ?? 0)) : more;
      let touches = false;
      const first = more.findIndex(Boolean);
      let last = more.length - 1;
      while (!more[last]) last--;
      if (!bendClears(spec, sum, terrain, first - 1, last + 1))
        for (let i = first; i <= last; i++) {
          if (bendClears(spec, sum, terrain, i - 0.5, i + 0.5)) continue;
          if (!bendClears(spec, under, terrain, i - 0.5, i + 0.5)) continue;
          touches = true;
          for (let j = i - smoothM - 1; j <= i + smoothM + 1; j++)
            if (more[i]! < 0) lo[j] = 0;
            else hi[j] = 0;
        }
      if (!touches) break;
      more = undefined;
    }
  }
  return { more, takes: takesOf(holes, axle, (hole) => hits(hole, more)) };
}

/** What a driver goes through slowly, as it can't miss it, in the order they come. */
function takesOf(holes: readonly Hole[], axle: number, hits: (hole: Hole) => boolean): Take[] {
  const { minds, pace, before, joined } = HOLE_LANES,
    takes: Take[] = [];
  holes.forEach((hole, i) => {
    if (hole.depth < minds || !hits(hole)) return;
    const deep = (hole.depth - minds) / (1 - minds),
      from = hole.from - axle - before,
      last = takes.at(-1);
    takes.push({
      ...{ from, to: hole.to + axle, hole: i, pace: pace[0] + (pace[1] - pace[0]) * deep },
      joins: !!last && from - last.to < joined,
    });
  });
  return takes;
}

/**
 * How far to the left and right of its lane a vehicle may be at each sample, m: on its own half of
 * the road, or in its own lane of several, and none at all near the ends of the line, a corner or
 * the edge of the tile, where other lines and tiles go by the lane alone.
 */
function roomFor(
  life: TileLife,
  { line, count }: Lane,
  { points, perMeter: pm, base, width }: LaneSpec,
  index: number,
  under: Float32Array | undefined,
): [lo: Float32Array, hi: Float32Array] {
  const { smoothM } = HOLE_LANES,
    layout = life.directionalLanes(line),
    total = life.lineLength(line) / pm,
    samples = Math.floor(total / LANE_BEND.sampleM) + 1;
  const lo = new Float32Array(samples),
    hi = new Float32Array(samples);
  const inner = layout.start + index * layout.width,
    outer = inner + layout.width,
    oneway = !!life.geo.oneway?.[line];
  const left = inner + (oneway && index === 0 ? ROAD_MARGIN_M : MIDDLE_GAP_M) + width / 2,
    right = outer - (index === count - 1 ? ROAD_MARGIN_M : MIDDLE_GAP_M) - width / 2;
  // What it does between is an average over this much either way, so it has to be clear for longer.
  const keeps = FILLET_RUN_ON_M + smoothM,
    edge = (HOLE_LANES.tile + smoothM) * pm;
  const free = new Uint8Array(samples);
  let start = 0;
  const corners: number[] = [];
  for (let v = 0; v < points.length / 2 - 1; v++) {
    const [ax, ay, bx, by] = [0, 1, 2, 3].map((k) => points[v * 2 + k]!) as [number, number, number, number]; // prettier-ignore
    const long = Math.hypot(bx - ax, by - ay) / pm;
    if (!long) continue;
    for (let i = Math.ceil(start / LANE_BEND.sampleM); i * LANE_BEND.sampleM <= start + long; i++) {
      const share = (i * LANE_BEND.sampleM - start) / long,
        [x, y] = [ax + (bx - ax) * share, ay + (by - ay) * share];
      if (i < samples && x > edge && y > edge && x < EXTENT - edge && y < EXTENT - edge)
        free[i] = 1;
    }
    start += long;
    if (v + 2 >= points.length / 2) break;
    const [cx, cy] = [points[v * 2 + 4]! - bx, points[v * 2 + 5]! - by];
    const turn = Math.atan2((bx - ax) * cy - (by - ay) * cx, (bx - ax) * cx + (by - ay) * cy);
    if (Math.abs(turn) >= (FILLET.minAngle * Math.PI) / 180) corners.push(start);
  }
  for (let i = 0; i < samples; i++) {
    const s = i * LANE_BEND.sampleM;
    if (!free[i] || s < keeps || s > total - keeps) continue;
    if (corners.some((corner) => Math.abs(corner - s) < FILLET.maxM + smoothM)) continue;
    const at = base + (under?.[i] ?? 0);
    lo[i] = Math.min(0, left - at);
    hi[i] = Math.max(0, right - at);
  }
  return [lo, hi];
}

type Round = {
  lo: Float32Array;
  hi: Float32Array;
  steering: Steering;
  axle: number;
  usual: (s: number) => number;
  within: (hole: Hole, middle: number, gap: number) => boolean;
};
/**
 * The way past all holes of a lane that costs the least: each metre to the side and back counts,
 * so does staying there, and each hole that isn't missed. Undefined where nobody leaves the lane.
 */
function wayRound(
  holes: readonly Hole[],
  { lo, hi, steering, axle, usual, within }: Round,
): Float32Array | undefined {
  const { slope, smoothM } = HOLE_LANES,
    { misses, worth } = steering,
    step = slope * LANE_BEND.sampleM,
    samples = lo.length;
  // So many steps to the left and right, at most.
  const left = Math.floor(-Math.min(...lo) / step + 1e-3),
    states = left + Math.floor(Math.max(...hi) / step + 1e-3) + 1;
  if (states < 2) return;
  const hit = new Float32Array(samples * states);
  for (const hole of holes) {
    const first = Math.max(0, Math.ceil((hole.from - axle - smoothM) / LANE_BEND.sampleM)),
      last = Math.min(samples - 1, Math.floor((hole.to + axle + smoothM) / LANE_BEND.sampleM));
    const each = (hole.depth < HOLE_LANES.minds ? HOLE_LANES.slight : worth) / (last - first + 1);
    for (let i = first; i <= last; i++) {
      const middle = usual(i * LANE_BEND.sampleM);
      for (let k = 0; k < states; k++) {
        const at = middle + (k - left) * step;
        if (within(hole, at, HOLE_LANES.grazes)) hit[i * states + k]! += each;
        else if (within(hole, at, misses)) hit[i * states + k]! += each * HOLE_LANES.near;
      }
    }
  }
  const stays = (2 * LANE_BEND.sampleM) / HOLE_LANES.holdM;
  // Before the first of them and after the last it needs so much road to get over and back.
  const reach = axle + smoothM + (states + 1) * LANE_BEND.sampleM,
    begin = Math.max(1, Math.floor((holes[0]!.from - reach) / LANE_BEND.sampleM)),
    end = Math.min(samples - 1, Math.ceil((Math.max(...holes.map(({ to }) => to)) + reach) / LANE_BEND.sampleM)); // prettier-ignore
  let costs = new Float64Array(states).fill(Infinity),
    next = new Float64Array(states);
  costs[left] = 0;
  const from = new Int8Array(samples * states);
  for (let i = begin; i <= end; i++) {
    const [least, most] = [lo[i]! - 1e-6, hi[i]! + 1e-6];
    for (let k = 0; k < states; k++) {
      const shift = (k - left) * step;
      if (shift < least || shift > most) {
        next[k] = Infinity;
        continue;
      }
      const stay = costs[k]!,
        before = k > 0 ? costs[k - 1]! + step : Infinity,
        after = k < states - 1 ? costs[k + 1]! + step : Infinity;
      const by = stay <= before && stay <= after ? 0 : before <= after ? -1 : 1;
      from[i * states + k] = by;
      next[k] = (by === 0 ? stay : by < 0 ? before : after) + Math.abs(shift) * stays + hit[i * states + k]!; // prettier-ignore
    }
    const had = costs;
    costs = next;
    next = had;
  }
  const path = new Float32Array(samples);
  let any = false;
  for (let i = end, k = left; i >= begin; k += from[i * states + k]!, i--) {
    path[i] = (k - left) * step;
    any ||= k !== left;
  }
  if (!any) return;
  // Averaged, so that the nose turns gradually.
  const r = Math.round(smoothM / LANE_BEND.sampleM);
  return path.map((_, i) => {
    let sum = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(samples - 1, i + r); j++) sum += path[j]!;
    return Math.abs(sum) < step / 2 ? 0 : sum / (2 * r + 1);
  });
}

/** The same, but straight on wherever going aside misses none of those worth it. */
function worthIt(
  more: Float32Array,
  holes: readonly Hole[],
  inWay: readonly boolean[],
  hits: (hole: Hole, more: Float32Array) => boolean,
): Float32Array | undefined {
  let any = false;
  for (let from = 0; from < more.length; from++) {
    if (!more[from]) continue;
    let to = from;
    while (to + 1 < more.length && more[to + 1]) to++;
    let missed = 0;
    holes.forEach((hole, i) => {
      if (hole.depth < HOLE_LANES.minds || hole.to < from || hole.from > to) return;
      missed += Number(inWay[i]) - Number(hits(hole, more));
    });
    if (missed > 0) any = true;
    else more.fill(0, from, to + 1);
    from = to;
  }
  return any ? more : undefined;
}
