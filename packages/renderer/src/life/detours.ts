/**
 * What those at the wheel do about a street where something is in the way (SPEC.md §4 "Road
 * accidents"). Once the queue can be seen from its corner most of them go another way, so the side
 * streets fill up, and here and there one who has been stuck in it for a while turns back. All of
 * that is over as soon as the street is free. Without such a street nobody's way is any different.
 */
import { inTile } from './geometry';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';
import { VEHICLES, type CraftType } from './vehicles';
import { onCall } from './wade';

export const DETOUR = {
  /** Whoever is slower than this, m/s, is in the queue, if they are this near behind the last one, m. */
  stands: 1,
  near: 16,
  /** It shows from the corner if it ends this near to it, m, and until it is this far off again. */
  sight: 50,
  gone: 80,
  /** So many turn off then, of all who come along; and once it stands in the crossing itself. */
  shuns: 0.65,
  full: { within: 8, shuns: 0.9 },
  /** So many of those who wait lose patience, after so long, s, one of them every so many s at most. */
  back: { share: 0.6, after: [12, 34], every: 6, tries: 14 },
} as const;
/** Who can turn round in a street, or tries to. */
const TURNS: ReadonlySet<CraftType> = new Set(['car', 'tricycle', 'pedicab', 'motorcycle']);
/** What somebody makes of something, 0-1: always the same. */
const chance = ({ rank, routing }: Mover, about: number) =>
  sample(routing?.seed ?? (rank * 2 ** 32) >>> 0, about, 61);

/** One way of a street that is blocked. */
export type Blocked = {
  line: number;
  dir: 1 | -1;
  /** Where the first one has to wait, m along it that way. */
  stop: number;
  /** Decides who does what about it. */
  seed: number;
};
export type Queue = Blocked & {
  /** What leads into it and nowhere else, itself included, as exits (`RoadAhead.code`). */
  into: ReadonlySet<number>;
  waiting: Mover[];
  /** How much of the street is left behind them, m. */
  left: number;
  /** Whether it can be seen from the corner. */
  shows: boolean;
};

/** The same for all who drive about in a tile. */
export class Detours {
  queues: Queue[] = [];
  /** How long they have been in one, s; and who of them turns back now, for how long already. */
  private readonly stuck = new Map<Mover, number>();
  private turning: { m: Mover; dir: 1 | -1; since: number } | undefined;
  private rests = 0;
  /** Those who have just thought better of it. */
  readonly changed: Mover[] = [];

  constructor(private readonly life: TileLife) {}

  /** The streets that are blocked now, and what the last `dt` s have made of them. */
  step(blocked: readonly Blocked[], dt: number, mayTurn: (m: Mover) => boolean) {
    this.queues = blocked.map((one) => {
      const had = this.queues.find(({ line, dir }) => line === one.line && dir === one.dir);
      if (had) return Object.assign(had, one);
      return { ...one, into: this.into(one), waiting: [], left: Infinity, shows: false };
    });
    this.changed.length = 0;
    const waits = new Set<Mover>();
    for (const queue of this.queues) {
      this.survey(queue);
      for (const m of queue.waiting) {
        waits.add(m);
        this.stuck.set(m, (this.stuck.get(m) ?? 0) + dt);
      }
    }
    for (const m of this.stuck.keys()) if (!waits.has(m)) this.stuck.delete(m);
    this.losePatience(dt, mayTurn);
  }

  /** Where one can go on from the end of a street. */
  private next(code: number): number[] {
    const { starts } = this.life.geo,
      line = code >> 1,
      dir = code & 1 ? -1 : 1;
    return this.life.exitOptions(
      { kind: 'vehicle', line, dir },
      dir === 1 ? starts[line + 1]! - 1 : starts[line]!,
    );
  }
  private into({ line, dir }: Blocked): ReadonlySet<number> {
    const { kinds } = this.life.geo;
    const into = new Set([line * 2 + (dir === 1 ? 0 : 1)]);
    for (let grows = true; grows;) {
      grows = false;
      for (let code = 0; code < kinds.length * 2; code++) {
        if (into.has(code) || kinds[code >> 1] !== kinds[line]) continue;
        const next = this.next(code);
        if (!next.length || !next.every((one) => into.has(one))) continue;
        into.add(code);
        grows = true;
      }
    }
    return into;
  }

  private survey(queue: Queue) {
    const { life } = this,
      { perMeter: pm } = life,
      { line, dir, stop } = queue;
    const there = life.movers
      .flatMap((m) => {
        if (m.kind !== 'vehicle' || !m.vehicle || m.offRoad) return [];
        if (m.line !== line || m.dir !== dir) return [];
        const along = life.alongLine(m),
          at = (dir === 1 ? along : life.lineLength(line) - along) / pm,
          half = VEHICLES[m.vehicle].length / 2;
        return at + half > stop + 0.6 ? [] : [{ m, at, half }];
      })
      .sort((a, b) => b.at - a.at);
    let tail = stop;
    queue.waiting = [];
    for (const { m, at, half } of there) {
      if ((m.v ?? m.speed) / pm >= DETOUR.stands || tail - at - half > DETOUR.near) break;
      queue.waiting.push(m);
      tail = at - half;
    }
    queue.left = queue.waiting.length ? tail : Infinity;
    queue.shows = queue.left < (queue.shows ? DETOUR.gone : DETOUR.sight);
  }

  /** Whether somebody who sees that queue goes another way. */
  shuns(m: Mover, queue: Queue): boolean {
    const { full, shuns } = DETOUR;
    if (!queue.shows) return false;
    return chance(m, queue.seed) < (queue.left < full.within ? full.shuns : shuns);
  }
  /** Whoever is sent somewhere goes there whatever is in the way. */
  private bound(m: Mover) {
    return !!m.emergency || !!m.service || onCall(m) || this.life.scenes.services.has(m);
  }
  /** Of the ways on from a corner, those that a driver would take now. */
  open(m: Mover, exits: readonly number[]): readonly number[] {
    if (exits.length < 2 || this.bound(m)) return exits;
    const queue = this.queues.find((one) => exits.some((code) => one.into.has(code)));
    if (!queue || !this.shuns(m, queue)) return exits;
    const others = exits.filter((code) => !queue.into.has(code));
    return others.length ? others : exits;
  }
  /** Whether a driver no longer goes the way they had chosen. */
  shut(m: Mover, exit: number, exits: readonly number[]): boolean {
    if (this.bound(m)) return false;
    const queue = this.queues.find(({ into }) => into.has(exit));
    if (!queue || !this.shuns(m, queue) || exits.every((code) => queue.into.has(code)))
      return false;
    this.changed.push(m);
    return true;
  }

  /** Now and then one of those in the middle of the queue has had enough of it. */
  private losePatience(dt: number, mayTurn: (m: Mover) => boolean) {
    const { share, after, every, tries } = DETOUR.back,
      { turning, life } = this,
      { starts, coords } = life.geo;
    if (turning) {
      turning.since += dt;
      const { m } = turning;
      if (m.dir === turning.dir && (m.v ?? 0) < life.perMeter && turning.since < tries) return;
      this.turning = undefined;
      this.rests = every;
      return;
    }
    if ((this.rests -= dt) > 0) return;
    for (const { waiting, seed, line, dir } of this.queues) {
      if (life.geo.oneway?.[line]) continue;
      // Back at the corner there has to be another way than this one; it may be in the next tile.
      const back = dir === 1 ? starts[line]! : starts[line + 1]! - 1,
        corner = { x: coords[back * 2]!, y: coords[back * 2 + 1]! };
      if (inTile(corner) && !this.next(line * 2 + (dir === 1 ? 1 : 0)).length) continue;
      for (const [i, m] of waiting.entries()) {
        if (!i || !TURNS.has(m.vehicle!) || m.maneuver || !mayTurn(m)) continue;
        if (chance(m, seed + 3) >= share || (m.v ?? 0) > 0.05 * life.perMeter) continue;
        const patience = after[0] + (after[1] - after[0]) * chance(m, seed + 4);
        if (this.stuck.get(m)! < patience) continue;
        this.turning = { m, dir, since: 0 };
        return;
      }
    }
  }
  /** Has somebody who is stuck somewhere else turn back: whether they try to. */
  sendBack(m: Mover): boolean {
    if (this.turning || m.maneuver) return false;
    this.turning = { m, dir: m.dir, since: 0 };
    return true;
  }
  /** Whether one turns back just now, as soon as there is room. */
  turnsBack(m: Mover): boolean {
    return this.turning?.m === m;
  }
}
