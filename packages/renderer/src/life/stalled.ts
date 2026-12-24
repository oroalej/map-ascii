/**
 * A car that dies in a flooded street (SPEC.md §4 "Storms"): it coughs to a stop with its hazard
 * lights on, the driver gets out, a few neighbors wade over (or whoever else is in it gets out too),
 * and together they push it along its lane until it is out of the water and its engine starts again.
 * In traffic it is a vehicle like any other all the while, only a very slow one (`paces`). It always
 * ends, as sooner or later the engine starts by itself. And now and then the water sets off the alarm
 * of a parked car. Without a storm and water nothing here runs, and nobody's day is any different.
 * Places are in meters of the tile.
 */
import { EXTENT, lngLatToTile } from '../raster/tile-space';
import type { Point } from './occupancy';
import type { Call, Outings, OutingState, OutingStop } from './outings';
import { SHIRT_PAINTS } from './people';
import type { LngLatBounds } from './procession';
import { sample } from './random';
import type { Voices } from './say';
import type { LifeEnv, Mover, Parked, TileLife } from './simulate';
import { VEHICLES } from './vehicles';

export const STALLED = {
  /** Which vehicles it happens to, and in water how deep, m; `thin` for want of a better one. */
  crafts: ['car', 'tricycle'],
  deep: [0.12, 0.5],
  thin: 0.08,
  /** From which zoom on, how far inside the view, and how far outside of it it still goes on, m. */
  zoom: 17.5,
  inside: 9,
  far: 80,
  /** How long there has to be so much water before the first one, s, and between one and the next. */
  level: 0.25,
  first: [18, 28],
  apart: [120, 200],
  /** It is slower than this only where it waits, m/s. */
  moving: 0.8,
  /** What share of its speed it still has, from so many s after the first cough on. */
  coughs: [
    [0, 0.3],
    [0.5, 0.85],
    [1, 0.15],
    [1.5, 0.5],
    [1.9, 0],
  ],
  /** After so many s the driver gets out, and after so many the neighbors hear of it. */
  gets: 1.4,
  heard: [2, 4],
  /** From so far they come, m, and how fast, m/s, where the water lets them. */
  reach: 18,
  walk: 1.6,
  /** They wait for the others so long, s, and for the first of them at most so long; and once that one
   * is there so much longer for whoever is so near by then, m. */
  gather: 16,
  alone: 40,
  near: 5,
  longer: 11,
  grip: 1.1,
  /** How fast one pushes it, m/s, and what each of the others adds. */
  push: 0.3,
  each: 0.1,
  fastest: 0.6,
  /** They heave: every so many s, and by what share of its pace it is faster then, and slower in between. */
  surge: [1.7, 0.3],
  /** So many s apart one of them counts them in, and another shows how heavy it is, by turns. */
  heaves: [5.5, 8],
  /**
   * How shallow the water is where it starts again, m; how far it is pushed for that at least and at
   * most, m; and how far where there is no such place. That one, or one in `thin` water, will do once
   * it has been due for so long, s.
   */
  shallow: 0.07,
  way: [5, 26],
  otherwise: 13,
  want: 12,
  /** What it keeps from a junction and from rails, m; and the narrowest street, m, where others still
   * come the other way past it. */
  clear: 7,
  wide: 6,
  /** After so many s of any of this the engine starts wherever it is, or so many of pushing it in vain. */
  most: 90,
  vain: 8,
  /** Whoever belongs to it has so long to get in again before its engine starts, s; and they, like
   * whoever comes to push, set off so long after each other. */
  enters: 6,
  turns: 0.7,
  /** When it puffs as it starts, s, when its hazard lights go off, and when it drives on. */
  puffs: [0.15, 0.6, 1, 1.3, 1.7],
  dark: 1.5,
  off: 2.6,
  /** They step back so far, m, and wave for so long, s. */
  back: 1.1,
  waves: 3.2,
  /** When the first of them shows that they are glad, s; and the second, or the driver if none is there. */
  glad: [1, 2],
  /** Parked cars that stand so deep, m, set off their alarm, one every so many s, for so many. */
  alarm: { deep: 0.25, every: [18, 45], lasts: [4, 7] },
} as const;

/** Where those stand who push, m. */
const HANDS = {
  /** Behind its bumper, and so far from the middle of it. */
  behind: 0.65,
  apart: 1.25,
  /** Beside it, this far ahead of its own middle. */
  beside: 0.6,
  door: -0.45,
  /** Where the driver gets out, and where whoever is in the back does. */
  seat: 0.4,
  rear: -1.8,
  /**
   * What stands closer to them than `room`, up to so far `ahead`, is in their way: then those behind
   * it stand this `close` to its middle, and whoever was beside it is so far behind them.
   */
  room: 0.5,
  ahead: 4,
  close: 0.45,
  row: 0.9,
} as const;

/** What an engine does that isn't running: it `coughs` and dies, is `dead` or `pushed` like that, and `starts` again. */
export type Engine = 'coughs' | 'dead' | 'pushed' | 'starts';
/**
 * What there is to see and hear of one: its engine, until it runs again, whether its hazard lights are
 * on and its headlights dim, and what to call it.
 */
export type StalledLook = {
  engine?: Engine;
  hazards?: boolean;
  dim?: boolean;
  label?: string;
  /** Its driver has got out. */
  empty?: boolean;
};

/** What stalling asks of the world. */
export type StalledWorld = {
  tiles(): Iterable<TileLife>;
  /** Whether a vehicle is there to be seen, on its own way, and nobody's business. */
  free(life: TileLife, m: Mover): boolean;
  /** The parked cars of a tile that are there to be seen. */
  parked(life: TileLife): Iterable<Parked>;
  alarm(parked: Parked, seconds: number): void;
  /** A cloud out of its tailpipe, which goes so fast to one side, m/s. */
  puff(life: TileLife, m: Mover, aside: number): void;
  outings: Pick<Outings, 'callOut' | 'send' | 'onward' | 'recall' | 'follow' | 'dismiss'>;
  voices: Pick<Voices, 'says' | 'feels' | 'drives' | 'hush'>;
};

const LABELS: Partial<Record<Stall['phase'], string>> = {
  grips: ', being pushed',
  pushed: ', being pushed',
  starts: ', running again',
};
type Pose = Point & { hx: number; hy: number };
/** One of those who push, and where their place is, m ahead of the car's middle and to its right. */
type Hand = {
  how: OutingState;
  along: number;
  across: number;
  /** They belong to the car, and get in again. */
  rides: boolean;
  /** Where they go once they let go of it. */
  after: OutingStop;
};
type Stall = {
  life: TileLife;
  mover: Mover;
  seed: number;
  /**
   * It `coughs` until it stands and `waits`; they are `called`, `grip` it, and it is `pushed`; its
   * driver `enters` it, and it `starts` and drives off.
   */
  phase: 'coughs' | 'waits' | 'called' | 'grips' | 'pushed' | 'enters' | 'starts';
  /** For how long, s, and all in all. */
  since: number;
  total: number;
  /** How fast it was, m/s; how far it is to be pushed and has been, m; and where it was before. */
  speed: number;
  way: number;
  gone: number;
  was: Point;
  puffs: number;
  /** When the first of them was behind it, s of `called`. */
  first: number;
  /** For how long they have pushed it and it has not moved, s. */
  vain: number;
  /** How often they have shown that they push, and when they will again, s all in all. */
  heaves: number;
  due: number;
  /** The houses on either side of the street. */
  calls: Call[];
  hands: Hand[];
};

const between = ([from, to]: readonly [number, number], share: number) =>
  from + (to - from) * share;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** A place so many m ahead of the middle of something and to its right. */
const beside = ({ x, y, hx, hy }: Pose, along: number, across: number): Point => ({
  x: x + hx * along - hy * across,
  y: y + hy * along + hx * across,
});
/** On which side of it that is: 1 for its right, -1 for its left. */
const sideOf = ({ x, y, hx, hy }: Pose, at: Point) => Math.sign((at.y - y) * hx - (at.x - x) * hy);
const crafts: ReadonlySet<string | undefined> = new Set(STALLED.crafts);

const poseOf = (life: TileLife, m: Mover): Pose => {
  const { x, y, hx, hy } = life.pose(m);
  return { x: x / life.perMeter, y: y / life.perMeter, hx, hy };
};

/** What share of its speed an engine still gives it, so many s after its first cough. */
export function coughAt(since: number): number {
  let share = 1;
  for (const [from, left] of STALLED.coughs) if (since >= from) share = left;
  return share;
}

export class StalledCars {
  /** How fast whichever has stalled may go just now, m/s, for the traffic it is in. */
  readonly paces = new Map<Mover, number>();
  private stall?: Stall | undefined;
  private clock = 0;
  /** When there will be another one, once there is water enough; and another alarm. */
  private next?: number | undefined;
  private rings?: number | undefined;
  private looked = 0;
  private turn = 0;
  private bounds?: LngLatBounds | undefined;

  constructor(private readonly world: StalledWorld) {}

  /** What there is to be seen and heard of one that has stalled. */
  lookOf(m: Mover): StalledLook | undefined {
    if (this.stall?.mover !== m) return;
    const { phase, since, hands } = this.stall;
    // For anyone who looks it only drives badly so far.
    if (phase === 'coughs') return { engine: phase };
    const starts = phase === 'starts';
    const dim = !starts || since < STALLED.puffs[2];
    return {
      // They hold it while its driver gets in: nobody tries the starter yet.
      ...(dim && { engine: phase === 'enters' ? 'pushed' : starts || phase === 'pushed' ? phase : 'dead' }), // prettier-ignore
      hazards: !starts || since < STALLED.dark,
      empty: !!hands[0]?.rides && hands[0].how.out,
      dim,
      label: `Stalled ${m.vehicle}${LABELS[phase] ?? ''} (simulated)`,
    };
  }

  step(
    dt: number,
    { storms, flood }: Pick<LifeEnv, 'storms' | 'flood'>,
    zoom = Infinity,
    bounds?: LngLatBounds,
  ) {
    if (!storms || !flood) return this.clear();
    this.clock += dt;
    this.bounds = bounds;
    if (this.stall && !this.goesOn(this.stall, dt, zoom)) this.over();
    const { clock, turn } = this;
    if (flood.level < STALLED.level || zoom < STALLED.zoom) return;
    this.next ??= clock + between(STALLED.first, sample(turn, 0, 141));
    this.rings ??= clock + between(STALLED.alarm.every, sample(turn, 0, 142));
    if (clock - this.looked < 1) return;
    this.looked = clock;
    this.turn++;
    if (clock >= this.rings) this.ring();
    if (!this.stall && clock >= this.next) this.stall = this.look();
  }
  clear() {
    if (this.stall) this.over();
    this.next = this.rings = undefined;
    this.looked = this.clock;
  }
  /** It drives on, and whoever was at it goes home. */
  private over() {
    const { mover, hands } = this.stall!;
    for (const { how, rides } of hands)
      if (rides) this.world.outings.dismiss(how);
      else if (how.stop < 1) this.world.outings.recall(how);
    this.paces.delete(mover);
    // Only from now on is whatever is in its way a reason to turn back.
    mover.waiting = 0;
    this.stall = undefined;
    this.next = this.clock + between(STALLED.apart, sample(this.turn, 1, 141));
  }

  /** The view in a tile, in tile units, so many m larger all round. */
  private view(life: TileLife, more: number) {
    if (!this.bounds) return () => true;
    const [west, south, east, north] = this.bounds;
    const a = lngLatToTile(life.tile, west, north),
      b = lngLatToTile(life.tile, east, south);
    const by = more * life.perMeter;
    return ({ x, y }: Point) => x > a.x - by && x < b.x + by && y > a.y - by && y < b.y + by;
  }

  /** The one that stalls: in water, where the way out of it is not too long. */
  private look(): Stall | undefined {
    const [least, most] = STALLED.way;
    const wanted = this.clock >= this.next! + STALLED.want;
    let best: { life: TileLife; mover: Mover; way: number; cost: number } | undefined;
    for (const life of this.world.tiles()) {
      const { wading, perMeter } = life;
      if (!wading) continue;
      const inView = this.view(life, -STALLED.inside);
      for (const mover of life.movers) {
        if (mover.kind !== 'vehicle' || !crafts.has(mover.vehicle) || !inView(mover)) continue;
        if ((mover.v ?? 0) < STALLED.moving * perMeter) continue;
        const depth = wading.depth(mover.x, mover.y);
        if (depth < (wanted ? STALLED.thin : STALLED.deep[0]) || depth > STALLED.deep[1]) continue;
        if (life.geo.widths[mover.line]! < STALLED.wide) continue;
        // Nor where the two ways have to take turns already.
        if (life.narrows?.ahead(mover)) continue;
        const { shore, room } = wading.ahead(mover, STALLED.shallow, most, STALLED.clear);
        const way = Math.max(least, shore ?? STALLED.otherwise);
        const at = poseOf(life, mover);
        // At the edge of its tile another one takes it over, and there nobody knows of it.
        const end = beside(at, way + STALLED.clear, 0);
        if (Math.min(end.x, end.y) < 0 || Math.max(end.x, end.y) * perMeter >= EXTENT) continue;
        if (shore === undefined) {
          if (!wanted) continue;
          // Nobody pushes it to where the water is even deeper.
          const { x, y } = beside(at, way, 0);
          if (wading.depth(x * perMeter, y * perMeter) > depth) continue;
        }
        // Where they push it nobody has to turn.
        if (room < way + STALLED.clear || !this.world.free(life, mover)) continue;
        const cost = Math.abs(way - 12) + (mover.vehicle === 'car' ? 0 : 5);
        if (!best || cost < best.cost) best = { life, mover, way, cost };
      }
    }
    if (!best) return;
    const { life, mover, way } = best;
    return {
      ...{ life, mover, way, phase: 'coughs', since: 0, total: 0, gone: 0 },
      ...{ puffs: 0, first: 0, vain: 0, heaves: 0, due: 0 },
      seed: ((mover.routing?.seed ?? 0) ^ this.turn) >>> 0,
      speed: (mover.v ?? mover.speed) / life.perMeter,
      ...{ was: poseOf(life, mover), calls: [], hands: [] },
    };
  }
  /** One of the parked cars in view that stand deep enough, for a while. */
  private ring() {
    const { deep, every, lasts } = STALLED.alarm;
    this.rings = this.clock + between(every, sample(this.turn, 0, 142));
    let one: Parked | undefined,
      count = 0;
    for (const life of this.world.tiles()) {
      const { wading } = life;
      if (!wading) continue;
      const inView = this.view(life, 0);
      for (const parked of this.world.parked(life))
        if (inView(parked) && wading.depth(parked.x, parked.y) >= deep)
          // Each of them is as likely as the others.
          if (sample(this.turn, count++, 143) * count < 1) one = parked;
    }
    if (one) this.world.alarm(one, between(lasts, sample(this.turn, 1, 142)));
  }
  private becomes(stall: Stall, phase: Stall['phase']) {
    stall.phase = phase;
    stall.since = 0;
  }
  /** How far it is by now, `dt` seconds later; false once it is on its way again. */
  private goesOn(stall: Stall, dt: number, zoom: number): boolean {
    const { life, mover, seed } = stall;
    if (zoom < STALLED.zoom - 0.5 || !life.movers.includes(mover)) return false;
    if (![...this.world.tiles()].includes(life)) return false;
    if (!this.view(life, STALLED.far)(mover)) return false;
    stall.since += dt;
    stall.total += dt;
    const pose = poseOf(life, mover);
    const speed = (mover.v ?? 0) / life.perMeter;
    const over = stall.phase === 'enters' || stall.phase === 'starts';
    if (!over && stall.total > STALLED.most) this.enters(stall, pose);
    let pace = 0;
    switch (stall.phase) {
      case 'coughs': {
        const share = coughAt(stall.since);
        pace = stall.speed * share;
        // With every jerk a cloud.
        const jerks = STALLED.coughs.filter(([from, left]) => stall.since >= from && left).length;
        this.smokes(stall, jerks);
        if (share || speed > 0.05) break;
        stall.calls = this.callOut(life, mover, pose);
        this.world.voices.drives(life, mover, sample(seed, 0, 148) < 0.5 ? 'tired' : 'impatient');
        this.becomes(stall, 'waits');
        break;
      }
      case 'waits': {
        if (!stall.hands.length && stall.since >= STALLED.gets) this.getsOut(stall, pose);
        const known = stall.calls.every(({ doors }) => doors);
        if (!known || stall.since < STALLED.gets + between(STALLED.heard, sample(seed, 0, 144)))
          break;
        this.sendFor(stall, pose);
        this.becomes(stall, 'called');
        break;
      }
      case 'called': {
        stall.hands = stall.hands.filter(({ how }) => comes(how) || how.state === 'there');
        const there = stall.hands.filter(({ how }) => how.state === 'there');
        const behind = there.some(({ along }) => along < -1);
        const coming = stall.hands.filter(({ how }) => comes(how));
        const near = coming.some(({ how }) => dist(how, pose) < STALLED.near);
        if (!behind) stall.first = stall.since;
        const late =
          stall.since > Math.max(STALLED.gather, near ? stall.first + STALLED.longer : 0);
        if (behind && (late || !coming.length)) {
          // Whoever is still far off sees that they can do it without them.
          for (const { how } of coming) this.world.outings.recall(how);
          this.becomes(stall, 'grips');
        } else if (
          !behind &&
          (stall.since > STALLED.alone || !stall.hands.some(({ along }) => along < -1))
        )
          this.enters(stall, pose);
        break;
      }
      case 'grips':
        this.heave(stall);
        if (stall.since >= STALLED.grip) this.becomes(stall, 'pushed');
        break;
      case 'pushed': {
        this.heave(stall);
        const gone = dist(pose, stall.was);
        stall.gone += gone;
        stall.vain = gone ? 0 : stall.vain + dt;
        const hands = stall.hands.filter(({ how }) => how.state === 'there').length;
        pace = Math.min(STALLED.fastest, STALLED.push + STALLED.each * (hands - 1));
        // Everybody has to lean into it first.
        pace *= Math.min(1, 0.25 + stall.since / 2);
        const [every, share] = STALLED.surge;
        pace *= 1 + share * Math.sin((2 * Math.PI * stall.since) / every);
        if (Math.floor(stall.since) !== Math.floor(stall.since - dt)) this.squeeze(stall, pose);
        const { length } = VEHICLES[mover.vehicle!];
        const dry = [-0.5, 0, 0.5].every((share) => {
          const { x, y } = beside(pose, share * length, 0);
          return life.wading!.depth(x * life.perMeter, y * life.perMeter) <= STALLED.shallow;
        });
        const out = dry && stall.gone > STALLED.way[0];
        if (!hands || stall.gone >= stall.way || out || stall.vain > STALLED.vain)
          this.enters(stall, pose);
        break;
      }
      case 'enters': {
        stall.hands.forEach(({ how, rides }, k) => {
          if (!rides || how.state !== 'there') return;
          if (how.stop) this.world.outings.dismiss(how);
          else if (stall.since >= k * STALLED.turns) this.world.outings.onward(how);
        });
        const aboard = stall.hands.every(({ how, rides }) => !rides || !how.out);
        if (aboard || stall.since > STALLED.enters) this.starts(stall, pose);
        break;
      }
      case 'starts': {
        this.smokes(stall, STALLED.puffs.filter((at) => stall.since >= at).length);
        if (stall.since >= STALLED.off) return false;
        break;
      }
    }
    if (stall.phase !== 'starts') this.holdOn(stall, pose, dt);
    stall.was = pose;
    this.paces.set(mover, pace);
    return true;
  }
  /** One more cloud, until there have been so many. */
  private smokes(stall: Stall, count: number) {
    if (stall.puffs >= count) return;
    stall.puffs++;
    this.world.puff(stall.life, stall.mover, 0.8 * sample(stall.seed, stall.puffs, 147) - 0.4);
  }

  /** Now and then one of them counts them in, or shows how heavy it is. */
  private heave(stall: Stall) {
    const { seed, total, hands } = stall;
    if (total < stall.due) return;
    const n = stall.heaves++;
    stall.due = total + between(STALLED.heaves, sample(seed, n, 148));
    const there = hands.filter(({ how }) => how.state === 'there');
    const one = there[Math.floor(sample(seed, n, 149) * there.length)];
    if (!one) return;
    const { voices } = this.world;
    if (n % 2) voices.feels(one.how, n % 4 > 1 ? 'tired' : 'working');
    else voices.says(one.how, { profile: 'heave', act: 'push' }, 'impatient');
  }

  /** Asks who is at home on either side of the street. */
  private callOut(life: TileLife, m: Mover, { hx, hy }: Pose): Call[] {
    const [x, y] = [m.x / life.perMeter, m.y / life.perMeter];
    const off = (life.geo.widths[m.line] || 6) / 2 + 1;
    return [1, -1].map((side) =>
      this.world.outings.callOut(life, beside({ x, y, hx, hy }, 0, side * off), STALLED.reach),
    );
  }
  /** Someone comes to a place at the car, and has their hands on it from then on. */
  private send(
    stall: Stall,
    pose: Pose,
    from: Point,
    [along, across]: readonly [number, number],
    rides: boolean,
  ) {
    const { life, mover, seed, hands } = stall;
    const k = hands.length;
    // They feel their way along it, and so are seen over it.
    const underway = { underway: 'push' } as const;
    const after: OutingStop = {
      ...{ to: { x: 0, y: 0 }, pace: 1, stay: rides ? Infinity : STALLED.waves },
      ...(rides ? underway : { pose: 'wave', backward: true }),
    };
    const how = this.world.outings.send({
      ...{ life, from, pace: STALLED.walk, who: 'crew', seed: (seed + 7919 * k) >>> 0 },
      later: STALLED.turns * Math.max(0, k - 1),
      looks: [{ paint: SHIRT_PAINTS[Math.floor(sample(seed, k, 145) * SHIRT_PAINTS.length)]! }],
      label: `${rides ? (k ? 'Passenger' : 'Driver') : 'Neighbor'} pushing a ${mover.vehicle} (simulated)`,
      stops: [
        {
          ...{ to: beside(pose, along, across), pace: STALLED.walk, stay: Infinity },
          work: 'push',
          ...(rides && underway),
        },
        after,
      ],
    });
    hands.push({ how, along, across, rides, after });
  }
  /** The driver pushes at the door, and steers. */
  private getsOut(stall: Stall, pose: Pose) {
    const { width } = VEHICLES[stall.mover.vehicle!];
    const door = [HANDS.door, -(width / 2 + HANDS.beside)] as const;
    this.send(stall, pose, beside(pose, HANDS.seat, door[1]), door, true);
  }
  /** Two or three come out of the nearest doors; where there are none, two of those in the car. */
  private sendFor(stall: Stall, pose: Pose) {
    const { seed, calls, mover } = stall;
    const { length, width } = VEHICLES[mover.vehicle!];
    const doors = calls.flatMap((call) => [...call.doors!]).sort((a, b) => a.way - b.way);
    const back = -(length / 2 + HANDS.behind);
    const [one, two, three] = [0, 1, 2].map((k) => sideOf(pose, doors[k % doors.length] ?? pose));
    // The first is not to be in the way of the next, nor anyone in the driver's.
    const side = one === two ? -one! || 1 : one!;
    const places: (readonly [number, number])[] = [
      [back, side * HANDS.apart],
      [back, -side * HANDS.apart],
      [HANDS.door, width / 2 + HANDS.beside],
    ];
    const count = three! > 0 && sample(seed, 0, 146) < 0.6 ? 3 : 2;
    for (const [k, place] of places.slice(0, count).entries()) {
      // By the rear doors, as the driver stands at the front one.
      const seat = beside(pose, HANDS.rear, (width / 2 + HANDS.beside) * (k ? -1 : 1));
      this.send(stall, pose, doors[k % doors.length] ?? seat, place, !doors.length);
    }
  }
  /** Whoever pushes beside it goes behind it where something else stands in their way. */
  private squeeze({ life, mover, hands }: Stall, { x, y, hx, hy }: Pose) {
    const { length } = VEHICLES[mover.vehicle!];
    const { movers, parked, perMeter } = life;
    const near = ({ x: mx, y: my }: Point) => dist({ x: mx / perMeter, y: my / perMeter }, { x, y }) < 16; // prettier-ignore
    const others = [
      ...movers.filter((m) => m !== mover && m.kind === 'vehicle' && near(m)),
      ...parked.filter(near),
    ].map((one) => {
      const at = 'line' in one ? life.pose(one) : one;
      const [dx, dy] = [at.x / perMeter - x, at.y / perMeter - y];
      return { ...VEHICLES[one.vehicle!], along: dx * hx + dy * hy, across: dy * hx - dx * hy };
    });
    hands.forEach((hand, k) => {
      const shut = others.some(
        ({ along, across, length: long, width }) =>
          Math.abs(across - hand.across) < width / 2 + HANDS.room &&
          Math.abs(along - HANDS.ahead / 2) < (long + length + HANDS.ahead) / 2,
      );
      if (!shut) return;
      // Whoever is behind it already closes up, and the others are a second row.
      if (hand.along < -1) hand.across = Math.sign(hand.across) * HANDS.close;
      else
        [hand.along, hand.across] = [-(length / 2 + HANDS.behind + HANDS.row), k ? HANDS.close : 0];
    });
  }
  /** Those who have got there go along with it. */
  private holdOn({ hands }: Stall, pose: Pose, dt: number) {
    for (const { how, along, across } of hands)
      if (how.state === 'there')
        this.world.outings.follow(
          how,
          { ...beside(pose, along, across), hx: pose.hx, hy: pose.hy },
          dt,
        );
  }
  /** It is out of the water: whoever belongs to it gets in at their door, and the others hold it. */
  private enters(stall: Stall, pose: Pose) {
    const { voices, outings } = this.world;
    const side = VEHICLES[stall.mover.vehicle!].width / 2 + HANDS.beside;
    for (const { how, along, across, rides, after } of stall.hands) {
      voices.hush(how);
      if (how.state !== 'there') outings.recall(how);
      else if (rides) {
        after.to = beside(pose, along < -1 ? HANDS.rear : HANDS.seat, Math.sign(across) * side);
      }
    }
    this.becomes(stall, 'enters');
  }
  /** The engine is running: they let go of it. */
  private starts(stall: Stall, pose: Pose) {
    const { voices } = this.world,
      [soon, later] = STALLED.glad;
    const helpers = stall.hands.filter(({ how, rides }) => !rides && how.state === 'there');
    const [one, other] = helpers;
    for (const { how, along, across, after } of helpers) {
      const back = along < -1 ? STALLED.back : 0;
      after.to = beside(pose, along - back, across * (back ? 1 : 1.6));
      after.facing = { x: pose.x, y: pose.y };
      this.world.outings.onward(how);
    }
    if (one) voices.feels(one.how, 'thumbs', soon);
    if (other) voices.feels(other.how, 'happy', later);
    else voices.drives(stall.life, stall.mover, 'happy', later);
    stall.puffs = 0;
    this.becomes(stall, 'starts');
  }
}
/** They are still on their way there. */
const comes = ({ state }: OutingState) => state === 'going';
