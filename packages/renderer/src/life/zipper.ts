/**
 * Where two lanes run into one, vehicles take turns like the teeth of a zipper, one from each side
 * (docs/SPEC.md §4 "Merging"). Everyone who comes near gets a place in one line for both lanes, and
 * keeps behind whoever has the place before it: while they roll it falls back in time, and at the end
 * of its lane it waits until that one has gone.
 */
import { laneIndex } from './lane-choice';
import { isUrgent } from './emergency';
import type { JunctionTable } from './junctions';
import type { Mover } from './tile/actors';
import { laneInto, lanesEnd } from './tile/carriageway';
import { stopTarget } from './tile/pace';
import type { TileLife } from './tile/tile-life';
import { VEHICLES } from './vehicles';

export const ZIPPER = {
  /** Places are given out from here on, m before the lanes meet. */
  reach: 32,
  /** Nobody waits for one from the other side who is so much further off, m. */
  abreast: 9,
  /** Room behind the one before it, m, for as long as that one is under way. */
  gap: 1.5,
  /** From where on it falls back for that, m before that one gets to the end. */
  opens: 16,
  /** Lanes that meet where there is no junction do so over the last so many m. */
  taper: 6,
  /** One slower than this, m/s, stands, and the ones behind it only roll up to the end of their lane. */
  rolling: 1.5,
  stands: 0.3,
  /** Whoever is so far past the end of its lane, m, is through. */
  past: 0.5,
  /** Whoever stands so far short of the end, m, for so many seconds loses its place to who waits. */
  short: 3,
  patience: 2.5,
  /** Whoever stood for so long for its turn may thank the one who let it go first, s. */
  waited: 1,
  /** Whoever leaves its lane to the side by so much, m, blinks for it from so far off, m. */
  signal: { shift: 0.6, from: 25 },
} as const;

type Place = {
  m: Mover;
  lane: number;
  /** How far its nose is from the end of its lane, and along the line, m. */
  left: number;
  progress: number;
  /** How far to the right it comes out of its lane, m. */
  shift: number;
  /** For how long it has stood at the end for its turn, s. */
  stood: number;
  /** Whether it asks for a junction there, and may go into that one. */
  asks: boolean;
  goes: boolean;
};
type Merge = {
  line: Place[];
  /** The lane that somebody came out of last. */
  last?: number;
  /** Whose turn it is, and for how long that one has stood short of the end, s. */
  head?: Mover | undefined;
  waits: number;
  /** Who lost its turn for that, and has it again once it moves. */
  passed?: Mover | undefined;
  seen: number;
};

/** What the one before it in the line keeps a vehicle to, m. */
type Turn = {
  before: Mover;
  /** To the end of its own lane, and what is left there for the one before it. */
  left: number;
  ahead: number;
  /** Between the two of them along the street, below 0 where they are beside each other. */
  room: number;
};

export class Zipper {
  private readonly turns = new Map<Mover, Turn>();
  /** Who blinks, as its lane ends. */
  readonly signals = new Map<Mover, 'left' | 'right'>();
  private readonly places = new Map<Mover, { line: Place[]; lane: number; nth: number }>();
  private readonly merges = new Map<number, Merge>();
  private step = 0;
  constructor(private readonly life: TileLife) {}

  prepare(table: JunctionTable, dt: number): void {
    this.turns.clear();
    this.signals.clear();
    this.places.clear();
    this.step++;
    const { life } = this;
    for (const [code, group] of life.trafficGroups) {
      const line = code >> 1,
        count = life.directionalLanes(line).count;
      if (count < 2 || !lanesEnd(life, line, code & 1 ? 1 : -1)) continue;
      const found = new Map<number, Place[]>();
      for (const index of group) {
        const m = life.movers[index]!,
          place = this.placeOf(m, count, table);
        if (!place) continue;
        const list = found.get(place.to);
        if (list) list.push(place.at);
        else found.set(place.to, [place.at]);
      }
      for (const [to, places] of found) this.arrange((code * 4096 + (to % 4096)) | 0, places, dt);
    }
    for (const [key, merge] of this.merges) if (merge.seen !== this.step) this.merges.delete(key);
  }

  /** Where a vehicle is on its way to a lane that others may come into as well. */
  private placeOf(m: Mover, count: number, table: JunctionTable) {
    const { life } = this;
    if (m.kind !== 'vehicle' || !m.vehicle) return;
    // Along the curb there is room beside the others. The others make way for a siren, and somebody
    // the visitor holds stays where it is.
    if (VEHICLES[m.vehicle].curb || isUrgent(m) || life.inspected === m) return;
    const exit = m.junctionRoute?.exits[0] ?? m.routing?.plan?.exit ?? m.next;
    if (exit === undefined || exit < 0) return;
    const { perMeter: pm } = life,
      half = VEHICLES[m.vehicle].length / 2,
      end = life.lineLength(m.line) / pm - life.travelled(m);
    if (end - half > 2 * ZIPPER.reach) return;
    let left = end - half - ZIPPER.taper,
      asks = false,
      goes = false;
    for (const { movement, carried } of table.holds(m))
      if (!carried && movement.line === m.line && movement.dir === m.dir) {
        left = movement.ahead / pm;
        asks = true;
        goes = table.canEnter(m, movement.key);
        break;
      }
    if (left > ZIPPER.reach) return;
    const { lane, shift } = laneInto(life, m, exit >> 1);
    const target =
      m.maneuver?.kind === 'lane' && !m.maneuver.returning ? m.maneuver.target : undefined;
    return {
      to: exit * 8 + lane,
      at: {
        m,
        lane: laneIndex(target ?? m.chosenLane ?? m.lane, count),
        left,
        progress: life.travelled(m),
        shift,
        stood: 0,
        asks,
        goes,
      } satisfies Place,
    };
  }

  private arrange(key: number, places: Place[], dt: number): void {
    const { life } = this;
    let merge = this.merges.get(key);
    if (!merge) this.merges.set(key, (merge = { line: [], waits: 0, seen: this.step }));
    merge.seen = this.step;
    places.sort((a, b) => a.left - b.left);
    const now = new Map(places.map((place) => [place.m, place]));
    for (const old of merge.line) {
      const place = now.get(old.m);
      if (place) place.stood = old.stood;
      // Whoever is through leaves the front of the line, and its lane has had its turn.
      else if (old.left <= 0) {
        merge.last = old.lane;
        const next = merge.line.find(({ m, lane }) => lane !== old.lane && now.has(m));
        if (next && old.stood >= ZIPPER.waited) life.overtakes.turn(old.m, next.m);
      }
    }
    const line = (merge.line = this.inTurn(places, merge, dt));
    if (line.every(({ lane }) => lane === line[0]!.lane)) return;
    this.signal(line);
    line.forEach(({ m, lane }, nth) => this.places.set(m, { line, lane, nth }));
    for (let i = 1; i < line.length; i++) {
      const place = line[i]!,
        before = line[i - 1]!;
      if (place.lane === before.lane) continue;
      const halves = (VEHICLES[place.m.vehicle!].length + VEHICLES[before.m.vehicle!].length) / 2;
      this.turns.set(place.m, {
        before: before.m,
        left: place.left,
        ahead: before.left,
        room: before.progress - place.progress - halves,
      });
      if (place.left < ZIPPER.short && this.stands(place.m)) place.stood += dt;
    }
  }

  private stands(m: Mover): boolean {
    return Math.abs(m.v ?? m.speed) < ZIPPER.stands * this.life.perMeter;
  }

  /** One line of all who come, the nearest first within each lane and one from each lane in turn. */
  private inTurn(places: readonly Place[], merge: Merge, dt: number): Place[] {
    // Nobody is called back from beyond the end of its lane.
    const line = places.filter(({ left }) => left < -ZIPPER.past),
      rest = places.slice(line.length);
    if (merge.passed && !this.stands(merge.passed)) merge.passed = undefined;
    let waits = 0,
      head: Mover | undefined;
    while (rest.length) {
      const last = line.at(-1)?.lane ?? merge.last,
        first = rest[0]!;
      // Whoever is about to go does, though somebody from the other side may have caught up.
      const kept = head ? -1 : rest.findIndex(({ m }) => m === merge.head);
      let next = Math.max(
        0,
        kept >= 0
          ? rest.findIndex(({ lane }) => lane === rest[kept]!.lane)
          : last === undefined
            ? 0
            : rest.findIndex(({ lane }) => lane !== last),
      );
      const { m, lane, left, asks, goes } = rest[next]!;
      if (left - first.left > ZIPPER.abreast) next = 0;
      else if (!head && this.stands(m)) {
        const other = rest.findIndex(
          (place) => place.lane !== lane && (place.left < ZIPPER.short || this.stands(place.m)),
        );
        if (other >= 0) {
          // The junction decides who goes first where only one of them may go into it.
          const turn = rest[other]!;
          if (!goes && turn.goes) next = other;
          // Whoever has its turn but doesn't come loses it to the one who waits in the other lane.
          // Even one that may go: that one may stand in its way, with its nose over the line.
          else if (goes ? turn.goes : left > ZIPPER.short || !asks) {
            waits = merge.waits + dt;
            if (waits >= ZIPPER.patience && turn.m !== merge.passed) {
              merge.passed = m;
              waits = 0;
            }
            if (merge.passed === m) next = other;
          }
        }
      }
      head ??= rest[next]!.m;
      line.push(...rest.splice(next, 1));
    }
    merge.waits = waits;
    merge.head = head;
    return line;
  }

  /** The lane that ends is the one that lies furthest off the way on, else the left one. */
  private signal(line: readonly Place[]): void {
    const ends = line.reduce((a, b) =>
      Math.abs(b.shift) > Math.abs(a.shift) + 0.1 ||
      (Math.abs(b.shift) > Math.abs(a.shift) - 0.1 && b.lane < a.lane)
        ? b
        : a,
    );
    if (Math.abs(ends.shift) < ZIPPER.signal.shift) return;
    for (const { m, lane, left } of line)
      if (lane === ends.lane && left < ZIPPER.signal.from && !m.routing?.plan?.side)
        this.signals.set(m, ends.shift > 0 ? 'right' : 'left');
  }

  /** Whether it stays in its lane, as there are others beside it who come out there as well. */
  holds(m: Mover): boolean {
    return this.places.has(m);
  }

  /** Whether it comes out before one from the other lane, however far ahead that one waits. */
  leads(m: Mover, other: Mover): boolean {
    const at = this.places.get(m),
      after = at && this.places.get(other);
    return !!after && after.line === at.line && after.lane !== at.lane && after.nth > at.nth;
  }

  /** Keeps a vehicle behind whoever goes before it: `speeds` and `caps` are in tile units. */
  limit(m: Mover, speeds: Float64Array, caps: Float64Array, index: number, dt: number): void {
    const turn = this.turns.get(m);
    if (!turn) return;
    const { life } = this,
      { perMeter: pm } = life,
      lead = Math.max(0, turn.before.v ?? turn.before.speed),
      free = turn.room - ZIPPER.gap,
      // Up to the end of its lane it may always roll.
      end = Math.max(0, turn.left);
    speeds[index] = Math.min(
      speeds[index]!,
      Math.max(stopTarget(life, m, end * pm), free > 0 ? stopTarget(life, m, free * pm, lead) : 0),
    );
    if (turn.left > 0) caps[index] = Math.min(caps[index]!, (Math.max(free, end) * pm) / dt);
    // While both of them drive it falls back little by little, to have the room once they meet.
    if (free >= 0 || turn.ahead <= 0 || turn.ahead > ZIPPER.opens || lead < ZIPPER.rolling * pm)
      return;
    const pace = lead * (1 + free / Math.max(turn.ahead, -free));
    speeds[index] = Math.min(speeds[index], Math.max(pace, ZIPPER.rolling * pm));
  }
}
