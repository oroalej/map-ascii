/**
 * How traffic gets through a junction whose lights tell it nothing (SPEC.md §4 "Crossings and signals"):
 * without power, drivers hesitate, nose in and hold each other up, so its streets jam; at rest late at
 * night they slow down for the blinking amber and take turns. One that an enforcer directs is none of
 * these. In whose turn it is it goes by the rules of any junction without lights (junctions.ts): all
 * there is here only puts a turn off, or slows down who has it, so nobody goes without one.
 */
import { EXTENT } from '../raster/tile-space';
import { COS20, JUNCTION, kinematicsOf } from './config';
import { isUrgent } from './emergency';
import type { Movement } from './junctions';
import { approach } from './motion';
import { reach } from './occupancy';
import { sample } from './random';
import type { Mover, TileLife } from './simulate';

export const UNLIT = {
  /**
   * Once the last one is past the middle, or the lights have gone out, nobody dares to go for so long,
   * s: longer where others wait in another street, as then it is anybody's turn.
   */
  pause: { alone: [2, 4], rivals: [4.5, 8.5] },
  /** Whoever has waited the longest dares first; the others do if it still hasn't gone so much later, s. */
  after: 1.2,
  /** Nobody drives straight in: whoever comes to the line first looks for so long, s. */
  look: [1.5, 3.5],
  /** So often whoever is next in the same street goes along with the one that has just gone, within s. */
  along: { chance: 0.25, within: 2.5 },
  /**
   * While they wait those at the lines inch on, `by` m at a time and `most` m past it in all, but
   * only `onto` m of the stripes, so that people still get by.
   */
  nose: { chance: 0.6, by: [0.4, 0.9], most: 2.2, onto: 0.6 },
  /** How fast they go up to the line in the end, `from` m before it, and to the middle, m/s. */
  creep: { pace: 3, from: 6, brake: 1 },
  across: [2.2, 3.8],
  /** So many of them stop short once more to look, so long after they went, for so long, s. */
  halt: { chance: 0.55, at: [1.1, 2], for: [0.5, 1.3] },
  /** At a blinking amber: they slow down to `pace`, m/s, by `from` m before the line, and drive on. */
  rest: { pace: 4.5, from: 3, brake: 1.1 },
  /** Whoever finds out late slows down no harder than this, m/s². */
  brake: 2,
} as const;
/** A turn is over once nobody who has it was on the way to the middle for so long, s: longer than any step. */
const OVER = 0.25;
/** Slower than this, m/s, someone stands. */
const STANDS = 0.1;
/** Who has stood at a blinking amber for so long, s, is letting others go first. */
const YIELDS = 0.6;
const TAG = {
  pause: 0x51d3a1,
  along: 0x51d3a2,
  look: 0x51d3a3,
  nose: 0x51d3a4,
  noseAt: 0x51d3a5,
  noseBy: 0x51d3a6,
  across: 0x51d3a7,
  halt: 0x51d3a8,
  haltAt: 0x51d3a9,
  haltFor: 0x51d3aa,
} as const;

const within = ([least, most]: readonly [number, number], share: number) =>
  least + (most - least) * share;
/** Drivers are told apart by their `rank`, which goes with them everywhere (temperament.ts). */
const chance = (m: Mover, seed: number, turn: number, tag: number) =>
  sample(((m.rank * 0x1_0000_0000) >>> 0) ^ seed, turn, tag);

/** How things stand at one junction without power: the wait is the junction's, not a driver's. */
type Turns = {
  /** Since when its lights are out, s. */
  out: number;
  /** How many there were, when the last one began, and until when it went on, s. */
  count: number;
  since: number;
  busy: number;
  /** The way they went in. */
  hx: number;
  hy: number;
  /** Who waits the longest of those at the lines, for how long, and when that was, s. */
  first?: Mover | undefined;
  waited: number;
  at: number;
  /** Which way whoever was last asked there goes in, and when two streets last had someone, s. */
  asked: { hx: number; hy: number; at: number };
  rivals: number;
};

export class UnlitJunctions {
  private readonly turns = new Map<string, Turns>();
  /** When the lights of a controller went out, s, by its seed. */
  private readonly outages = new Map<number, number>();
  /** How far past the line someone at one junction may go to wait, m, and the turn that was for. */
  private readonly noses = new WeakMap<Mover, { key: string; far: number; turn: number }>();

  /** The lights of a controller have no power any more: nobody knows yet who goes first. */
  goesOut(seed: number, clock: number) {
    this.outages.set(seed, clock);
  }

  /** Whether a driver at a junction whose lights are out may not go yet: only then is it asked. */
  waits(life: TileLife, m: Mover, movement: Movement, atLine: boolean, clock: number): boolean {
    const dark = life.signals.darkAt(movement);
    const hold = holdAt(life, m, movement.key);
    if (hold?.since !== undefined) {
      // Whoever had its green when the lights went out drives on, if it can't well stop any more.
      if (!hold.inside && !atLine && stops(life, m, movement)) return true;
      if (dark !== undefined && !over(m, movement)) this.goes(dark, movement, clock);
      return false;
    }
    // Whoever is first at each line takes turns, and nobody behind them books theirs.
    if (!atLine) return true;
    if (dark === undefined) {
      if (
        (m.v ?? 0) < STANDS * life.perMeter &&
        life.junctionTable.waited(m, movement.key) > YIELDS
      )
        life.overtakes.yields(m);
      return false;
    }
    const turns = this.at(dark, movement.key);
    if (clock - turns.busy < OVER && turns.count) {
      return !(
        clock - turns.since < UNLIT.along.within &&
        movement.inHx * turns.hx + movement.inHy * turns.hy > COS20 &&
        sample(dark, turns.count, TAG.along) < UNLIT.along.chance
      );
    }
    const waited = life.junctionTable.waited(m, movement.key);
    if (clock - turns.at > OVER || waited > turns.waited) turns.first = m;
    const first = turns.first === m;
    if (first) {
      turns.waited = waited;
      turns.at = clock;
    }
    const { inHx: hx, inHy: hy } = movement,
      { asked } = turns;
    if (clock - asked.at < OVER && hx * asked.hx + hy * asked.hy < COS20) turns.rivals = clock;
    turns.asked = { hx, hy, at: clock };
    const pause = within(
      clock - turns.rivals < OVER ? UNLIT.pause.rivals : UNLIT.pause.alone,
      sample(dark, turns.count, TAG.pause),
    );
    this.inch(life, m, movement, clock - turns.busy, pause, first, dark);
    return (
      clock < turns.busy + pause + (first ? 0 : UNLIT.after) ||
      waited < within(UNLIT.look, chance(m, dark, 0, TAG.look))
    );
  }
  private at(seed: number, key: string): Turns {
    const out = this.outages.get(seed) ?? -Infinity;
    let turns = this.turns.get(key);
    if (turns?.out !== out) {
      const never = { hx: 0, hy: 0, at: -Infinity };
      turns = {
        out,
        count: 0,
        since: -Infinity,
        busy: out,
        hx: 0,
        hy: 0,
        waited: 0,
        at: -Infinity,
        asked: never,
        rivals: -Infinity,
      };
      this.turns.set(key, turns);
    }
    return turns;
  }
  /** Someone has its turn there. */
  private goes(dark: number, { key, inHx, inHy }: Movement, clock: number) {
    const turns = this.at(dark, key);
    if (clock - turns.busy > OVER || !turns.count) {
      turns.count++;
      turns.since = clock;
      turns.hx = inHx;
      turns.hy = inHy;
      turns.first = undefined;
      turns.at = -Infinity;
    }
    turns.busy = clock;
  }

  /**
   * Has someone at a line go a little further some time in the `pause`, `since` s of which are over.
   * As others do too, two of them start and both stop again.
   */
  private inch(
    life: TileLife,
    m: Mover,
    movement: Movement,
    since: number,
    pause: number,
    first: boolean,
    dark: number,
  ) {
    const { count } = this.at(dark, movement.key),
      { nose } = UNLIT,
      pm = life.perMeter;
    if (
      since >= pause ||
      since < pause * (0.15 + 0.6 * chance(m, dark, count, TAG.noseAt)) ||
      (m.v ?? 0) >= STANDS * pm ||
      movement.line !== m.line ||
      m.maneuver ||
      m.swing
    )
      return;
    const was = this.noses.get(m),
      far = was?.key === movement.key ? was.far : 0;
    if (far && was!.turn === count) return;
    if (!first && chance(m, dark, count, TAG.nose) >= nose.chance) return;
    // Another tile would take its nose for one that is in the junction already.
    const x = m.x + m.hx * nose.most * pm,
      y = m.y + m.hy * nose.most * pm;
    if (x < 0 || y < 0 || x > EXTENT || y > EXTENT) return;
    const by = within(nose.by, chance(m, dark, count, TAG.noseBy));
    this.noses.set(m, {
      key: movement.key,
      far: Math.max(far, Math.min(nose.most, stripesFrom(life, movement) + nose.onto, far + by)),
      turn: count,
    });
  }
  /** Whoever has its nose past the line still waits before the junction, until it has its turn. */
  nose(life: TileLife, m: Mover, movements: readonly Movement[]) {
    const nose = movements.length ? this.noses.get(m) : undefined;
    if (!nose) return;
    if (holdAt(life, m, nose.key)?.inside) {
      this.noses.delete(m);
      return;
    }
    for (const p of movements) if (p.key === nose.key) p.ahead += nose.far * life.perMeter;
  }
  /** How far past a line it may be and still wait there, m. */
  nosed(m: Mover): number {
    return this.noses.get(m)?.far ?? 0;
  }

  /** How fast it goes up to one and across it at most, m/s; undefined as fast as it likes. */
  pace(life: TileLife, m: Mover, dt: number, clock: number): number | undefined {
    const { signals, perMeter: pm } = life;
    const ahead = signals.muteAhead(m);
    // Whoever is in a junction without power has left the line behind it.
    const crossing = signals.broken?.size ? this.across(life, m, clock) : undefined;
    if ((ahead === undefined && crossing === undefined) || isUrgent(m)) return undefined;
    let pace = crossing;
    if (pace === undefined) {
      const { pace: least, from, brake } = ahead!.dark ? UNLIT.creep : UNLIT.rest;
      pace = approach(Math.max(0, ahead!.far - from), least, brake);
    }
    return Math.max(pace, (m.v ?? m.speed) / pm - UNLIT.brake * dt);
  }
  /** How fast someone who has its turn at a junction without power goes. */
  private across(life: TileLife, m: Mover, clock: number): number | undefined {
    for (const { since, inside, movement } of life.junctionTable.holds(m)) {
      if (
        since === undefined ||
        (!inside && movement.ahead > JUNCTION.atLine * life.perMeter) ||
        over(m, movement)
      )
        continue;
      const dark = life.signals.darkAt(movement);
      if (dark === undefined) continue;
      const { count } = this.at(dark, movement.key),
        { halt } = UNLIT;
      const share = (tag: number) => chance(m, dark, count, tag);
      const from = since + within(halt.at, share(TAG.haltAt));
      const halts =
        share(TAG.halt) < halt.chance &&
        clock >= from &&
        clock < from + within(halt.for, share(TAG.haltFor));
      return halts ? 0 : within(UNLIT.across, share(TAG.across));
    }
    return undefined;
  }
}
/** From where a vehicle has to stop to the stripes before the junction, m. */
export function stripesFrom(
  life: TileLife,
  { entry, junction, dir, inHx, inHy }: Movement,
): number {
  const pm = life.perMeter;
  let from = Infinity;
  if (!entry) return from;
  const stop =
    entry.stopAlong === undefined
      ? junction.radius / pm + JUNCTION.gap
      : (dir * (entry.along - entry.stopAlong)) / pm;
  for (const { body } of life.junctionCrossings.forArm(junction, entry)) {
    const before =
      ((entry.x ?? junction.x) / pm - body.x) * inHx +
      ((entry.y ?? junction.y) / pm - body.y) * inHy;
    from = Math.min(from, stop - before - reach(body, inHx, inHy));
  }
  return from;
}
function holdAt(life: TileLife, m: Mover, key: string) {
  for (const hold of life.junctionTable.holds(m)) if (hold.movement.key === key) return hold;
  return undefined;
}
/** Whether someone is past the middle of a junction, and off into the street it takes. */
const over = (m: Mover, { exit, junction, outHx, outHy }: Movement) =>
  (m.x - (exit.x ?? junction.x)) * outHx + (m.y - (exit.y ?? junction.y)) * outHy > 0;
/** Whether someone can well stop at its line yet. */
const stops = (life: TileLife, m: Mover, { ahead }: Movement) =>
  (m.v ?? m.speed) ** 2 / (2 * kinematicsOf(m.vehicle).brake * life.perMeter) <= ahead;
