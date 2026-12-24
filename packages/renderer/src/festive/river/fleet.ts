/** The boats of the river's procession as the simulation has them: which is which, and where. */
import { VEHICLES } from '../../life/vehicles';
import type { FestiveFrame, LngLat } from '../types';
import { BARGE } from './barge';
import type { Course } from './course';

/** One of the procession's boats, on the map: its place, a meter ahead, and which of its kind. */
export type Hull = {
  at: LngLat;
  ahead: LngLat;
  of: 'barge' | 'towing' | 'ahead' | 'behind';
  n: number;
  /** Of those who tow: which file it is in, and how many ranks ahead of the barge. */
  file: number;
  rank: number;
  /** Its own, for as long as the procession lasts. */
  name: string;
};
export type Fleet = { hulls: Hull[]; ropes: (readonly LngLat[])[] };

/** Whether it is drawn here, and not with whoever else the simulation has out. */
export const isOurs = ({ event, kind, aboard }: FestiveFrame['agents'][number]) =>
  !!event && (kind === 'boat' || !!aboard);

/** The simulation's boats by what they are: they come in the same order every time. */
export function fleetOf({ agents }: FestiveFrame): Fleet {
  const fleet: Fleet = { hulls: [], ropes: [] };
  const counts = { barge: 0, towing: 0, ahead: 0, behind: 0 };
  let lead: Hull | undefined;
  for (const agent of agents) {
    if (!agent.event || agent.kind !== 'boat') continue;
    if (agent.line) {
      if (!agent.line.tip) fleet.ropes.push(agent.line.points);
      continue;
    }
    if (!agent.vehicle || !agent.ahead) continue;
    const at = [agent.lng, agent.lat] as const;
    let of: Hull['of'] = 'behind';
    if (agent.vehicle === 'pagoda') of = 'barge';
    else if (agent.vehicle === 'voyador') of = 'towing';
    else if (lead) {
      const [east, north] = [lead.ahead[0] - lead.at[0], lead.ahead[1] - lead.at[1]];
      if ((at[0] - lead.at[0]) * east + (at[1] - lead.at[1]) * north > 0) of = 'ahead';
    }
    const n = counts[of]++;
    const hull = { at, ahead: agent.ahead, of, n, file: 0, rank: 0, name: `${of}${n}` };
    if (of === 'barge') lead = hull;
    fleet.hulls.push(hull);
  }
  return fleet;
}

/** The outer files are so many on a side at most, and each falls back so far behind the last, m. */
const OUTER = 2,
  BACK = 3.5;
/** How much water a boat of theirs needs beside it, m, and how far ahead its bow is. */
const ROOM = 1.8,
  BOW = VEHICLES.voyador.length / 2;
/** Whether it is one of those that the simulation knows nothing of. */
export const isOuter = ({ name }: Hull) => name.includes('/');

/**
 * More than a hundred paddled boats tow the barge, and the simulation has a few files of them: more
 * files join on either side as far as there is water for them, and all are tied to each other.
 */
export function joined({ hulls, ropes }: Fleet, course: Course): Fleet {
  const towing = hulls.filter(({ of }) => of === 'towing');
  const barge = hulls.find(({ of }) => of === 'barge');
  if (!towing.length) return { hulls, ropes };
  const lies = towing.map((hull) => ({ hull, at: course.find(hull.at) }));
  // Those abreast of the first are as many as there are files.
  const files = lies.filter(({ at }) => Math.abs(at[0] - lies[0]!.at[0]) < BOW).length;
  const more: Hull[] = [];
  const tied = [...ropes];
  /** The rank before: where the bow of each file's boat is. */
  let last = new Map<number, LngLat>();
  for (let r = 0; r * files < lies.length; r++) {
    const rank = lies.slice(r * files, (r + 1) * files).sort((a, b) => a.at[1] - b.at[1]);
    rank.forEach(({ hull }, i) => Object.assign(hull, { file: i + OUTER, rank: r }));
    const [left, right] = [rank[0]!.at, rank.at(-1)!.at];
    const gap = Math.max(4, rank.length > 1 ? (right[1] - left[1]) / (rank.length - 1) : 0);
    const bows = new Map<number, LngLat>();
    for (const { hull, at } of rank) bows.set(hull.file, course.lngLat(at[0] + BOW, at[1]));
    for (const side of [-1, 1])
      for (let j = 1; j <= OUTER; j++) {
        const [s0, off0] = side < 0 ? left : right;
        const [s, off] = [s0 - j * BACK, off0 + side * j * gap];
        if (Math.abs(off) + ROOM > course.halfAt(s)) break;
        const file = side < 0 ? OUTER - j : OUTER + files - 1 + j;
        const { hull } = side < 0 ? rank[0]! : rank.at(-1)!;
        more.push({ at: course.lngLat(s, off), ahead: course.lngLat(s + 1, off), of: 'towing', n: hull.n, file, rank: r, name: `${hull.name}/${side * j}` }); // prettier-ignore
        bows.set(file, course.lngLat(s + BOW, off));
        const behind = last.get(file) ?? (r ? undefined : barge && course.lngLat(course.find(barge.at)[0] + BARGE.length / 2 - 1, side * (BARGE.width / 2 - 1))); // prettier-ignore
        if (behind) tied.push([behind, course.lngLat(s - BOW, off)]);
      }
    // And from boat to boat across the river.
    for (const [file, bow] of bows) {
      const next = bows.get(file + 1);
      if (next) tied.push([bow, next]);
    }
    last = bows;
  }
  return { hulls: [...hulls, ...more], ropes: tied };
}

/** Whichever of the boats is there. */
export function hullAt(at: LngLat, hulls: readonly Hull[], more: number): Hull | undefined {
  const kx = 111_320 * Math.cos((at[1] * Math.PI) / 180);
  let best: Hull | undefined;
  let least = Infinity;
  for (const hull of hulls) {
    const off = Math.hypot((hull.at[0] - at[0]) * kx, (hull.at[1] - at[1]) * 111_320);
    const reach = hull.of === 'barge' ? BARGE.length / 2 + 0.5 : isOuter(hull) ? 2.5 : hull.of === 'towing' ? BOW : 3; // prettier-ignore
    // The barge is under whoever is beside it.
    if (off > reach + more || off - reach >= least) continue;
    least = off - reach;
    best = hull;
  }
  return best;
}
