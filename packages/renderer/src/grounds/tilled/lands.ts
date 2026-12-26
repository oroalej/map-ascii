/**
 * How tractors go over a large field (SPEC.md §4 "Red fields"): it is cut into as many lands as there
 * are of them, each land into strips as wide as what they pull, and they go up one strip and down the
 * next. The first plows, the second harrows what was plowed, the third plants, and when all are done
 * each goes on to the next land. Where they are is a sum over the clock, and the ground is drawn from
 * the same one (shader.ts), so a furrow always ends at its tractor.
 */
import { TILLED, type TilledField, type TilledStage } from '@atlas/shared';
import { clamp, mod } from '../../math';
import type { Spot } from '../../fields/land';
import { bend, type Way } from '../../fields/way';
import {
  doneAt,
  landOf,
  layLanes,
  poseAt,
  runOf,
  type Done,
  type Land,
  type Lanes,
} from '../lanes';

export const TILL = {
  /** How wide a strip is, m, and how much of the field's edge is left to turn on, and how long a strip is at least. */
  strip: 3.2,
  headland: 12,
  least: 30,
  /** How wide a bend a tractor takes, m, how far behind its middle what it pulls works, and how fast it goes, m/s. */
  round: 4.6,
  tool: 3.3,
  speed: 2.1,
  /** From one land to the next: how fast, m/s. */
  moves: 3,
  /** When somebody is out there, minutes past midnight. */
  hours: [5.5 * 60, 18.5 * 60],
} as const;
const LANDS = TILLED.length;
const DAY = 86400;

export type LaidField = Lanes & {
  field: TilledField;
  /** None where nobody works. */
  lands: Land[];
  /** From the end of each land to the start of the next, and how long the tractors take for a land with that, s. */
  moves: Way[];
  seconds: number;
};

export function layField(field: TilledField, meters: (at: Spot) => Spot): LaidField {
  const lanes = layLanes(field.ring.map(meters), field.way, TILL);
  const laid: LaidField = { ...lanes, field, lands: [], moves: [], seconds: Infinity };
  const { strips } = lanes;
  const each = Math.ceil(strips.length / LANDS);
  if (!field.worked || each < 2) return laid;
  const lands = Array.from({ length: LANDS }, (_, i) => landOf(strips.slice(i * each, (i + 1) * each), TILL)); // prettier-ignore
  const moves = lands.map((land, i) => {
    const next = lands[(i + 1) % LANDS]!;
    const last = land.strips.length - 1;
    const out = runOf(land.strips[last]!, last, TILL),
      into = runOf(next.strips[0]!, 0, TILL);
    return bend(
      { at: [out.to, land.strips[last]!.v], way: [Math.sign(out.to - out.from), 0] },
      { at: [into.from, next.strips[0]!.v], way: [Math.sign(into.to - into.from), 0] },
      TILL.round,
    );
  });
  const seconds = Math.ceil(Math.max(...lands.map(({ way }) => way.length)) / TILL.speed) + movesFor(moves); // prettier-ignore
  return { ...laid, lands, moves, seconds };
}
/** So long all of them have to get to their next land, s. */
const movesFor = (moves: readonly Way[]) =>
  Math.ceil(Math.max(...moves.map(({ length }) => length)) / TILL.moves) + 4;

/**
 * The clock the work goes by, s, which stands still from the evening to the morning: `time` is shared
 * real seconds and `midnight` when the day began, or none where the visitor has picked an hour.
 */
export function tillClock(time: number, minutes: number, midnight?: number): number {
  const [from, to] = TILL.hours;
  const day = (to - from) * 60;
  if (midnight === undefined)
    return minutes >= from && minutes < to ? time : Math.floor(time / DAY) * day;
  return Math.floor(midnight / DAY) * day + clamp(time - midnight - from * 60, 0, day);
}
export const atWork = (minutes: number) => minutes >= TILL.hours[0] && minutes < TILL.hours[1];

/** What a land looks like: what is done to it makes of one stage the next. */
export type Tilth = Omit<Done, 'works'> & { before: TilledStage; after: TilledStage };
export type Tractor = {
  /** What it pulls. */
  does: TilledStage;
  at: Spot;
  way: Spot;
  /** Whether what it pulls is in the ground, how fast it goes, m/s, and how far it has gone since the morning of time, m. */
  works: boolean;
  speed: number;
  along: number;
};

/** Which land each stage's tractor is on in a round, and what was done to a land before. */
const landIn = (round: number, stage: number) => mod(2 * stage + round, LANDS);
const stageIn = (round: number, land: number) => mod(round + 2 * land, LANDS);

/** How far everybody is at a moment of the field's clock, s. */
export function tillageAt(
  laid: LaidField,
  clock: number,
): { tilths: Tilth[]; tractors: Tractor[] } {
  const { lands, moves, seconds, field } = laid;
  if (!lands.length)
    return { tilths: [{ before: field.lies, after: field.lies, done: 0, front: 0, dir: 1 }], tractors: [] }; // prettier-ignore
  const round = Math.floor(clock / seconds);
  const since = clock - round * seconds;
  const moving = movesFor(moves);
  const tilths: Tilth[] = [];
  const tractors: Tractor[] = [];
  for (let stage = 0; stage < LANDS; stage++) {
    const j = landIn(round, stage);
    const land = lands[j]!,
      { way } = land;
    const speed = way.length / (seconds - moving);
    const gone = Math.min(since * speed, way.length);
    const { works, ...done } = doneAt(land, gone, TILL);
    tilths[j] = { before: TILLED[stageIn(round - 1, j)]!, after: TILLED[stage]!, ...done };
    const left = since - (seconds - moving);
    const move = moves[j]!;
    const [on, far, pace] = left > 0 ? [move, Math.min(move.length, left * TILL.moves), left * TILL.moves < move.length ? TILL.moves : 0] : [way, gone, speed]; // prettier-ignore
    tractors.push({
      ...{ does: TILLED[stage]!, ...poseAt(on, far), works: left <= 0 && works, speed: pace },
      along: round * (way.length + move.length) + (left > 0 ? way.length : 0) + far,
    });
  }
  return { tilths, tractors };
}
