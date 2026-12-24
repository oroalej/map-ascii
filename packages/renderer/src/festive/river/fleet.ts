/** The boats of the river's procession as the simulation has them: which is which, and where. */
import { VEHICLES } from '../../life/vehicles';
import type { FestiveFrame, LngLat } from '../types';
import { BARGE } from './barge';

/** One of the procession's boats, on the map: its place, a meter ahead, and which of its kind. */
export type Hull = {
  at: LngLat;
  ahead: LngLat;
  of: 'barge' | 'towing' | 'ahead' | 'behind';
  n: number;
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
    const hull = { at, ahead: agent.ahead, of, n, name: `${of}${n}` };
    if (of === 'barge') lead = hull;
    fleet.hulls.push(hull);
  }
  return fleet;
}

/** Whichever of the boats is there. */
export function hullAt(at: LngLat, hulls: readonly Hull[], more: number): Hull | undefined {
  const kx = 111_320 * Math.cos((at[1] * Math.PI) / 180);
  let best: Hull | undefined;
  let least = Infinity;
  for (const hull of hulls) {
    const off = Math.hypot((hull.at[0] - at[0]) * kx, (hull.at[1] - at[1]) * 111_320);
    const reach = hull.of === 'barge' ? BARGE.length / 2 + 0.5 : hull.of === 'towing' ? VEHICLES.voyador.length / 2 : 3; // prettier-ignore
    // The barge is under whoever is beside it.
    if (off > reach + more || off - reach >= least) continue;
    least = off - reach;
    best = hull;
  }
  return best;
}
