/**
 * The tide of a working day among the vehicles (SPEC.md §4 "Crowds"): in the morning those of the
 * side streets rather take the turns that lead out to a main street and stay on it, in the evening
 * they rather turn off it. There are as many as ever; only where they go is another matter.
 */
import { FOLLOW } from '../config';
import { LifeLine } from '../geometry';
import { strollOf } from '../market-street';
import { type CraftType, VEHICLES } from '../vehicles';
import type { Mover } from './actors';
import { lastVertex } from './lines';
import type { TileLife } from './tile-life';

export const DRIFT = {
  /** How much it is to each of them; it is nothing to a bus, a jeepney or a truck on its route. */
  minds: { tricycle: 1, motorcycle: 0.8, car: 0.6, suv: 0.6 } as Readonly<
    Partial<Record<CraftType, number>>
  >,
  /** So many times as often they take a turn that goes with it as one that goes against it. */
  with: 3,
  /** From a main street more turn off than there are to go round, so there it counts for less. */
  off: 2.2,
  /** So many times as much of the traffic comes in by the side streets, or by the main ones. */
  comes: 2,
  /**
   * Nobody is drawn to a street that is packed: at least two stand in that direction and take up more
   * than the first share of its lanes. It stays so until they take up less than the second, and is
   * looked at every so many s.
   */
  packed: [0.35, 0.2],
  looks: 1,
  /** How much rather a tricycle turns to where people wait for one. */
  called: 7,
  /** And how much rather everybody goes where people are out for the evening, at its fullest. */
  evening: 1.5,
  /** It rises and falls in steps of so much. */
  step: 0.25,
} as const;

const isMain = (life: TileLife, line: number) => life.geo.kinds[line]! < LifeLine.roadMinor;

/**
 * The ways out of a junction, as exits, that lead into standing traffic, where nobody is drawn to.
 * `before`: those of the last look.
 */
export function packedStreets(life: TileLife, before?: ReadonlySet<number>): ReadonlySet<number> {
  const standing = new Map<number, { count: number; metres: number }>();
  for (const m of life.movers) {
    if (!m.vehicle || (m.v ?? m.speed) > 0.5 * life.perMeter) continue;
    const way = m.line * 2 + (m.dir === 1 ? 0 : 1),
      one = standing.get(way) ?? { count: 0, metres: 0 };
    one.count++;
    one.metres += VEHICLES[m.vehicle].length + FOLLOW.minGap;
    standing.set(way, one);
  }
  const packed = new Set<number>();
  for (const [way, { count, metres }] of standing) {
    const line = way >> 1,
      room = (life.lineLength(line) / life.perMeter) * life.directionalLanes(line).count;
    if (count > 1 && metres > room * DRIFT.packed[before?.has(way) ? 1 : 0]) packed.add(way);
  }
  return packed;
}

/** How far it is from each end of each street to a main one, tile units, as far as its tile knows. */
function toMain(life: TileLife): Map<number, number> {
  if (life.toMain) return life.toMain;
  const far = new Map<number, number>();
  const { kinds } = life.geo;
  const ends = (line: number) => [
    life.endKey(life.first(line)),
    life.endKey(lastVertex(life, line)),
  ];
  const sides: number[] = [];
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line]! > LifeLine.roadMinor) continue;
    if (isMain(life, line)) for (const end of ends(line)) far.set(end, 0);
    else sides.push(line);
  }
  // Streets are few and short, so going over them until nothing changes takes no time.
  for (let pass = 0; pass < 40; pass++) {
    let changed = false;
    for (const line of sides) {
      const [a, b] = ends(line) as [number, number],
        length = life.lineLength(line);
      for (const [here, there] of [
        [a, b],
        [b, a],
      ] as const) {
        const by = (far.get(there) ?? Infinity) + length;
        if (by < (far.get(here) ?? Infinity)) {
          far.set(here, by);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return (life.toMain = far);
}

/** How much rather than another a vehicle takes an exit, by the tide. */
function pull(life: TileLife, m: Mover, vertex: number, code: number, tide: number): number {
  if (life.packed?.has(code)) return 1;
  const line = code >> 1,
    main = isMain(life, line);
  const far = toMain(life),
    here = far.get(life.endKey(vertex)),
    there = far.get(life.endKey(code & 1 ? life.first(line) : lastVertex(life, line)));
  // Out of its tile nobody knows where a street leads.
  if (here === undefined || (!main && there === undefined)) return 1;
  const out = main || there! < here;
  if (out !== tide > 0) return 1;
  const most = tide < 0 && isMain(life, m.line) ? DRIFT.off : DRIFT.with;
  return 1 + Math.abs(tide) * (most - 1);
}

/** How much rather than another a vehicle takes an exit into a street full of people in the evening. */
function lively(life: TileLife, code: number): number {
  const row = life.marketLines.get(code >> 1);
  if (!row || !strollOf(row.row) || life.packed?.has(code)) return 1;
  return 1 + DRIFT.evening * row.full;
}

/** The exit that a share from 0 to 1 stands for: any as likely as another but for the tide. */
export function drawExit(
  life: TileLife,
  m: Mover,
  vertex: number,
  exits: readonly number[],
  share: number,
): number {
  const tide = life.drift * (DRIFT.minds[m.vehicle!] ?? 0),
    called = life.called?.[m.vehicle!],
    evening = life.marketLines.size > 0;
  if (!(tide || called || evening) || exits.length < 2)
    return exits[Math.floor(share * exits.length)]!;
  // Whoever is sent for knows the way: always nearer.
  if (called && m.sought && (m.routing?.turns ?? 0) < m.sought) {
    const near = (code: number) => called.get(code) ?? 0,
      best = exits.reduce((a, b) => (near(b) > near(a) ? b : a));
    if (near(best) > 0) return best;
  }
  const weight = (code: number) =>
    (tide ? pull(life, m, vertex, code, tide) : 1) *
    (evening ? lively(life, code) : 1) *
    (1 + DRIFT.called * (called?.get(code) ?? 0));
  let left = share * exits.reduce((all, code) => all + weight(code), 0);
  for (const code of exits) if ((left -= weight(code)) < 0) return code;
  return exits.at(-1)!;
}

/** How much more traffic comes in by a street of that kind than on another hour. */
export const comesBy = (kind: number, tide: number) =>
  kind < LifeLine.roadMinor === tide < 0 ? 1 + (DRIFT.comes - 1) * Math.abs(tide) : 1;
