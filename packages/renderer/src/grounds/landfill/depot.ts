/**
 * The bare ground of a yard of road machines or of the power company (`Grounds.depots`), as a landfill has it round its heap:
 * packed earth, and the ruts where its trucks drive. What stands there comes from the simulation
 * (life/depot/).
 */
import type { Depot } from '@atlas/shared';
import type { Ground } from '../../fields/land';
import { Plan } from '../../life/depot/plan';
import type { Painted } from '../drawing';
import { around, Sheet } from '../sheet';

const GRAIN = 0.8;
const TRACK = 3.4;
/** Nothing is tipped or pushed here: both lie far away. */
const FAR = [1e6, 1e6, 1, 0];

export function yardOf(depot: Depot, ground: Ground): Painted {
  const rings = [depot.bare, ...(depot.store ? [depot.store] : [])].map((ring) =>
      ring.map((at) => ground.meters(at)),
    ),
    box = around(rings.flat(), 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN),
      plan = new Plan(depot);
    for (const ring of rings) sheet.ring(0, ring);
    const { ahead } = plan.into(plan.bays.at(-1)!, plan.in);
    sheet.line(3, ahead.spots.map((at) => ground.meters(plan.lngLat(at))), TRACK); // prettier-ignore
    return sheet;
  };
  return { box, paint, uniforms: { u_face: FAR, u_open: [0, 0], u_push: FAR } };
}
