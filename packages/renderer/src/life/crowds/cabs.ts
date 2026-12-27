/**
 * The vehicles of a line: they roll up out of the traffic to its end, move up one after another as
 * the first one leaves, and go back into the traffic. Each stays who it is all the while.
 */
import { between, clamp, dist, lerp, type Point } from '../../math';
import { inTile } from '../geometry';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { trapped } from '../tile/way-round';
import { VEHICLES } from '../vehicles';
import { MAX_TILE_AGENTS } from '../config';
import type { CrashWorld } from '../crash';
import type { PedicabAreas } from './goals';
import type { CrowdNet } from './net';
import { pointOn, type Link } from './streets';
import {
  laneAt,
  leadingTo,
  onward,
  placeIn,
  spacing,
  type Craft,
  type Lane,
  type Stand,
} from './stands';
import { streetClear, type Traffic } from './walkers';

export const CABS = {
  /** Whoever comes by turns in from so far before its place, m, no faster than this, m/s. */
  turnsIn: [6, 17],
  fastest: 9,
  /** Those that are sent for from far away take the way there for so many turns. */
  sought: 16,
  /** How fast they are in line, m/s, and how they speed up and brake, m/s². */
  moves: 1.7,
  picks: 1.1,
  brakes: 1.6,
  /** The next one takes so long to see that there is room, s. */
  sees: [0.4, 1.6],
  /** They pull out once nothing comes for so long, s; and with less and less after waiting a while. */
  gap: 3.4,
  tired: { after: 24, gap: 1 },
  leaves: 4,
  /** They get into the traffic no nearer than this to where a street goes on in the next tile, m. */
  seam: 8,
  /** For the lanes of so many streets that lead there it looks at once: each takes a while. */
  looks: 12,
} as const;

export type Curve = { points: Point[]; along: number[]; length: number };
type Heading = Point & { hx: number; hy: number };
export type Cab = Heading & {
  mover: Mover;
  /** m behind the first place. */
  back: number;
  v: number;
  rolls: boolean;
  sees: number;
  /** The way in or out, and how far along it. */
  curve?: Curve | undefined;
  on: number;
  /** For how long it has been trying to leave, s. */
  tries: number;
  loaded: boolean;
  /** How many are in it, and for how long it has been the first in line, s: jeepneys fill up. */
  aboard: number;
  stood: number;
};

/** What the cabs need of the traffic (life/world/works.ts `crashWorld`). */
export type CabTraffic = Pick<CrashWorld, 'owns' | 'free' | 'takeOver' | 'handBack'> & {
  /** Whether a visitor looks at that one just now, so that it stays as it is. */
  held(m: Mover): boolean;
  /** One that came out of the traffic is no more: somebody else drives in for it. */
  gone(m: Mover): void;
};

/** A smooth way from one place and heading to another. */
export function curveTo(a: Heading, b: Heading): Curve {
  const far = dist(a, b),
    points: Point[] = [],
    along = [0];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16,
      [t2, t3] = [t * t, t * t * t];
    const [p, q, r, s] = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2];
    points.push({
      x: p * a.x + q * far * a.hx + r * b.x + s * far * b.hx,
      y: p * a.y + q * far * a.hy + r * b.y + s * far * b.hy,
    });
    if (i) along.push(along[i - 1]! + dist(points[i]!, points[i - 1]!));
  }
  return { points, along, length: along.at(-1)! };
}
export function follow(cab: Heading & { on: number }, { points, along }: Curve) {
  let i = 0;
  while (i < along.length - 2 && along[i + 1]! <= cab.on) i++;
  const [a, b] = [points[i]!, points[i + 1]!],
    run = along[i + 1]! - along[i]! || 1,
    t = (cab.on - along[i]!) / run;
  Object.assign(cab, {
    ...{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
    ...{ hx: (b.x - a.x) / run, hy: (b.y - a.y) / run },
  });
}

/** Somebody of the traffic there: right in the lane, with nothing left of what they were at. */
function placedIn({ life, line, dir, at, length }: Lane, mover: Mover): Mover | undefined {
  const along = (dir === 1 ? at : length - at) * life.perMeter,
    trial = life.placeSeed({ ...mover, line, dir }, along);
  if (!trial || !inTile(trial)) return;
  const straight = { lat: undefined, latYaw: undefined, roadShift: undefined, maneuver: undefined };
  return Object.assign(trial, straight);
}
/**
 * Whether one could ever get into the traffic there: not in the middle of a junction, where whoever
 * comes from beside the street would stand in everybody's way for good. Nor by the edge of a tile:
 * whoever drives up keeps its place on the other side (`reserveSeam`), and the two would wait for
 * each other.
 */
export function letsIn(lane: Lane, craft: Craft): boolean {
  const { life } = lane,
    { paints, speed } = VEHICLES[craft];
  const one = placedIn(lane, {
    ...{ kind: 'vehicle', vehicle: craft, paint: paints[0]!, line: lane.line, dir: lane.dir },
    ...{ from: 0, d: 0, x: 0, y: 0, hx: 1, hy: 0, lane: 0.3, pause: 0, rank: 0 },
    speed: 6 * speed * life.perMeter,
  });
  if (!one || !life.junctionIndex.canSpawnVehicle(one) || trapped(life, one)) return false;
  const seam = CABS.seam * life.perMeter;
  return [seam, -seam].every((on) => inTile({ x: one.x + one.hx * on, y: one.y + one.hy * on }));
}

type Approach = { link: Link; pull: number; lane?: Lane | undefined };

export class Cabs {
  /** From the first in line to the last, and those who are on their way out. */
  readonly line: Cab[] = [];
  readonly leaving: Cab[] = [];
  /** How many more drove off than came in from the streets. */
  given = 0;
  private leading?: Approach[];
  private looked = 0;
  private readonly lanes = new Map<number, Lane>();

  constructor(
    readonly stand: Stand,
    private readonly net: CrowdNet,
    private readonly tiles: () => Iterable<TileLife>,
    private readonly traffic: CabTraffic,
    private readonly rng: () => number,
    /** Which of the pack's areas its pedicabs are of. */
    private readonly from?: { area: number; of: PedicabAreas },
  ) {}

  /** The lane by a place of the street, m along that. It stays the same while its tile is there. */
  lane(at: number) {
    const key = Math.round(at * 10),
      known = this.lanes.get(key);
    const tiles = [...this.tiles()];
    if (known && tiles.includes(known.life)) return known;
    const { net, stand } = this,
      p = onward(stand.link, at);
    const lane = laneAt(net.plan, tiles, (life, q) => this.traffic.owns(life, q), p, p);
    if (lane) this.lanes.set(key, lane);
    return lane;
  }
  private inPlace(mover: Mover, i: number): Cab {
    return {
      ...{ mover, back: i * spacing(this.stand.craft), v: 0, rolls: false, loaded: false },
      ...{ sees: between(CABS.sees, this.rng()), on: 0, tries: 0, aboard: 0, stood: 0 },
      ...placeIn(this.stand, i * spacing(this.stand.craft)),
    };
  }

  /** Has so many of them there from the start. */
  fill(many: number) {
    const lane = this.lane(this.stand.head);
    while (lane && this.line.length < Math.min(many, this.stand.slots))
      this.line.push(this.inPlace(this.another(lane), this.line.length));
  }
  /** The lanes that lead here (`leadingTo`), as far as their tiles are there. */
  private approaches(): { lane: Lane; pull: number; main: boolean }[] {
    const tiles = [...this.tiles()],
      ways: Approach[] = (this.leading ??= leadingTo(this.stand));
    for (const way of ways) if (way.lane && !tiles.includes(way.lane.life)) way.lane = undefined;
    // The nearest ones first, and next time it goes on from there.
    for (let i = 0, looks = 0; i < ways.length && looks < CABS.looks; i++) {
      const way = ways[this.looked++ % ways.length]!;
      if (way.lane) continue;
      looks++;
      const p = pointOn(way.link, way.link.length / 2);
      way.lane = laneAt(this.net.plan, tiles, (life, q) => this.traffic.owns(life, q), p, p);
    }
    return ways.flatMap(({ lane, pull, link }) => (lane ? [{ lane, pull, main: link.main }] : []));
  }
  /** Has those that drive by somewhere near rather turn this way (`drawExit`). */
  calls() {
    for (const { lane, pull } of this.approaches()) {
      const all = (lane.life.called ??= {}),
        called = (all[this.stand.craft] ??= new Map<number, number>()),
        code = lane.line * 2 + +(lane.dir < 0);
      called.set(code, Math.max(pull, called.get(code) ?? 0));
    }
  }
  /** Has another one come from out of view, on a street that leads here. */
  summon(seen: (at: Point) => boolean): Mover | undefined {
    const { rng, net } = this,
      // Main roads are closed to pedicabs.
      ways = this.approaches().filter(({ main }) => !main || this.stand.craft !== 'pedicab');
    for (let tries = 6; tries && ways.length; tries--) {
      // Where they are called from far away, rather from a street that is near.
      const pick = this.stand.far ? rng() ** 2 : rng(),
        { life, line, dir, length } = ways[Math.floor(pick * ways.length)]!.lane,
        on = rng() * length;
      if (life.movers.length >= MAX_TILE_AGENTS) continue;
      const at = life.pointAt(line, (dir === 1 ? on : length - on) * life.perMeter);
      if (!inTile(at) || seen(net.plan.from(life.tile, at))) continue;
      const mover = this.another({ life, line, dir });
      if (this.traffic.handBack(life, mover, line, dir, on, CABS.leaves)) return mover;
    }
    return;
  }
  /** One that was not in the traffic: once it has driven out of view nobody comes for it. */
  private another(lane: Pick<Lane, 'life' | 'line' | 'dir'>): Mover {
    const { rng } = this,
      { craft } = this.stand,
      { paints, speed, maxSpeed = Infinity } = VEHICLES[craft],
      { from } = this;
    return {
      ...{ kind: 'vehicle', vehicle: craft, paint: paints[Math.floor(rng() * paints.length)]! },
      ...{ line: lane.line, dir: lane.dir, from: 0, d: 0, x: 0, y: 0, hx: 1, hy: 0 },
      speed: Math.min(between([6, 8.5], rng()) * speed, maxSpeed) * lane.life.perMeter,
      ...{ lane: rng() * 0.6, pause: 0, rank: 0, extra: true },
      ...(from
        ? { pedals: from.area, livery: from.of[from.area]!.livery ?? null }
        : { routing: { seed: Math.floor(rng() * 2 ** 32), turns: 0 } }),
      ...(this.stand.far && { sought: CABS.sought }),
    };
  }

  /** Nobody looks at this line any longer. */
  gone() {
    for (const { mover } of [...this.line, ...this.leaving])
      if (!mover.extra) this.traffic.gone(mover);
  }

  /** Has one that comes by join the line, if it can. */
  beckon(): boolean {
    const { line, stand, net } = this;
    if (line.length >= stand.slots || line.some(({ curve }) => curve)) return false;
    const i = line.length,
      back = Math.max(
        i * spacing(stand.craft),
        (line.at(-1)?.back ?? -Infinity) + spacing(stand.craft),
      ),
      lane = this.lane(stand.head - back);
    if (!lane) return false;
    const { life } = lane,
      [near, far] = CABS.turnsIn;
    const to = placeIn(stand, back),
      reach = (far + 4) * life.perMeter,
      q = net.plan.into(life.tile, to);
    for (const m of life.movers) {
      if (m.vehicle !== stand.craft || Math.abs(m.x - q.x) > reach || Math.abs(m.y - q.y) > reach)
        continue;
      const v = (m.v ?? m.speed) / life.perMeter;
      if (v > CABS.fastest || !this.traffic.free(life, m)) continue;
      const { x, y, hx, hy } = life.pose(m),
        from = { ...net.plan.from(life.tile, { x, y }), hx, hy };
      // On the same street, whichever piece of it that is, going the same way.
      const [dx, dy] = [to.x - from.x, to.y - from.y],
        left = dx * to.hx + dy * to.hy,
        over = Math.abs(dx * to.hy - dy * to.hx);
      if (left < near || left > far || over > stand.link.width || hx * to.hx + hy * to.hy < 0.9)
        continue;
      const cab = { ...this.inPlace(m, i), ...from, back, v };
      cab.curve = curveTo(from, to);
      this.traffic.takeOver(life, m);
      line.push(cab);
      this.given--;
      return true;
    }
    return false;
  }

  /** `open`: whether they may drive off into the street. */
  step(dt: number, traffic: Traffic, open = true) {
    const { line, leaving, stand } = this,
      room = spacing(stand.craft);
    line.forEach((cab, i) => {
      if (this.traffic.held(cab.mover)) return;
      if (cab.curve) {
        const left = cab.curve.length - cab.on;
        cab.v = Math.min(cab.v + CABS.picks * dt, Math.sqrt(2 * CABS.brakes * left) + 0.15);
        cab.on += cab.v * dt;
        if (cab.on < cab.curve.length) return follow(cab, cab.curve);
        cab.curve = undefined;
        cab.v = 0;
        Object.assign(cab, placeIn(stand, cab.back));
        return;
      }
      const before = line[i - 1];
      // Whoever just left the first place is still in the way for a moment.
      const held = !before && leaving.some((one) => dist(one, placeIn(stand, 0)) < room);
      const to = Math.max(i * room, before ? before.back + room : 0),
        left = cab.back - to;
      if (!cab.rolls) {
        if (left < 0.5 || held || (cab.sees -= dt) > 0) return;
        cab.rolls = true;
      }
      cab.v = Math.min(
        cab.v + CABS.picks * dt,
        CABS.moves,
        Math.sqrt(2 * CABS.brakes * Math.max(0, left)) + 0.05,
      );
      cab.back = Math.max(to, cab.back - cab.v * dt);
      Object.assign(cab, placeIn(stand, cab.back));
      if (cab.back - to < 0.02 && (!before || !before.rolls)) {
        cab.rolls = false;
        cab.v = 0;
        cab.sees = between(CABS.sees, this.rng());
      }
    });
    const [first] = line;
    if (
      open &&
      first?.loaded &&
      !this.traffic.held(first.mover) &&
      !first.curve &&
      !first.rolls &&
      !leaving.length
    )
      this.leave(first, dt, traffic);
    for (const cab of [...leaving])
      if (!this.traffic.held(cab.mover)) this.goesOut(cab, dt, traffic);
  }

  /** Where one gets into its lane that leaves the first place. */
  private joinsAt(cab: Cab) {
    const lane = this.lane(this.stand.head + this.stand.joins);
    if (!lane) return;
    const { life } = lane,
      trial = placedIn(lane, cab.mover);
    if (!trial) return;
    const { x, y, hx, hy } = life.pose(trial);
    return { lane, pose: { ...this.net.plan.from(life.tile, { x, y }), hx, hy } };
  }
  private leave(cab: Cab, dt: number, traffic: Traffic) {
    cab.tries += dt;
    const joins = this.joinsAt(cab);
    if (!joins) return;
    const { after, gap } = CABS.tired;
    const { pose } = joins;
    if (!streetClear(traffic(pose), pose, 2.4, lerp(CABS.gap, gap, clamp(cab.tries / after))))
      return;
    this.line.shift();
    this.leaving.push(Object.assign(cab, { curve: curveTo(cab, pose), on: 0, v: 0, tries: 0 }));
  }
  private goesOut(cab: Cab, dt: number, traffic: Traffic) {
    const curve = cab.curve!;
    const ahead = { x: cab.x + cab.hx * 3, y: cab.y + cab.hy * 3 };
    // Someone may have come in there after all.
    const free = cab.on < 1.5 || streetClear(traffic(ahead), ahead, 0.9, 0);
    cab.v = free ? Math.min(CABS.leaves, cab.v + CABS.picks * dt) : Math.max(0, cab.v - 4 * dt);
    cab.on = Math.min(curve.length, cab.on + cab.v * dt);
    follow(cab, curve);
    if (cab.on < curve.length) return;
    const lane = this.joinsAt(cab)?.lane;
    const { mover } = cab;
    if (!lane) {
      if (!mover.extra) this.traffic.gone(mover);
      return void this.leaving.splice(this.leaving.indexOf(cab), 1);
    }
    // It counts among the same share of the traffic as before.
    const { rank } = mover;
    if (this.traffic.handBack(lane.life, mover, lane.line, lane.dir, lane.at, cab.v)) {
      mover.rank = rank;
      this.leaving.splice(this.leaving.indexOf(cab), 1);
      this.given++;
    } else cab.v = 0;
  }
  /** Whether the first one waits for somebody to get in. */
  get ready(): Cab | undefined {
    const [first] = this.line;
    return first && !first.curve && !first.rolls && !first.loaded && first.back < 0.1
      ? first
      : undefined;
  }
}
