/**
 * The bare ground of a yard of road machines (`Grounds.depots`), as a landfill has it round its heap:
 * packed earth, and the ruts where its trucks drive. What stands there comes from the simulation
 * (life/depot/).
 */
import type { Depot } from '@atlas/shared';
import type { Ground, Spot } from '../../fields/land';
import { Plan } from '../../life/depot/plan';
import { around, Sheet } from '../sheet';

const GRAIN = 0.8;
const TRACK = 3.4;

export const depotBox = ({ bare }: Depot, ground: Ground) => around(bare.map((at) => ground.meters(at)), 2); // prettier-ignore

export function layDepot(depot: Depot, ground: Ground) {
  const plan = new Plan(depot);
  const spots = (places: readonly Spot[]) => places.map((at) => ground.meters(plan.lngLat(at)));
  const sheet = new Sheet(depotBox(depot, ground), GRAIN);
  sheet.ring(
    0,
    depot.bare.map((at) => ground.meters(at)),
  );
  const last = plan.bays.at(-1)!;
  const { ahead } = plan.into(last, plan.in);
  sheet.line(3, spots(ahead.spots), TRACK);
  // Nothing is tipped or pushed here: both lie far away.
  const far = [1e6, 1e6, 1, 0];
  return { sheet, uniforms: { u_face: far, u_open: [0, 0], u_push: far } };
}
