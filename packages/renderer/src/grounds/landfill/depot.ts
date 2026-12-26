/**
 * The bare ground of a yard of road machines or of the power company (`Grounds.depots`), as a landfill has it round its heap:
 * packed earth, and the ruts where its trucks drive. What stands there comes from the simulation
 * (life/depot/).
 */
import type { Depot, LoadingYard, Works } from '@atlas/shared';
import type { Ground } from '../../fields/land';
import { Plan } from '../../life/depot/plan';
import { Plan as Docks } from '../../life/docks/plan';
import type { Painted } from '../drawing';
import { around, Sheet } from '../sheet';

const GRAIN = 0.8;
const TRACK = 3.4;
/** Nothing is tipped or pushed here: both lie far away. */
const FAR = [1e6, 1e6, 1, 0];

export const yardOf = ({ bare, store, ...depot }: Depot, ground: Ground) => bareOf(store ? [bare, store] : [bare], () => new Plan({ ...depot, bare }), ground, true); // prettier-ignore
/** The same of where trucks are unloaded (`Grounds.docks`), if that is bare. */
export const docksOf = (yard: LoadingYard, ground: Ground) =>
  yard.bare ? [bareOf([yard.bare], () => new Docks(yard), ground, false)] : [];

/** Bare ground round what stands at a factory or a farm (`Grounds.works`), with ruts where its truck drives. */
export function plainOf({ gravel, haul }: Works, ring: Depot['bare'], ground: Ground): Painted {
  const metersOf = (line: Depot['bare']) => line.map((at) => ground.meters(at)),
    bare = metersOf(ring),
    box = around(bare, 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, bare);
    if (haul) sheet.line(3, metersOf([...haul.there, ...haul.home]), TRACK);
    return sheet;
  };
  return { box, paint, uniforms: { u_face: FAR, u_open: [gravel ? -2 : -1, 0], u_push: FAR } };
}

function bareOf(
  all: readonly Depot['bare'][],
  planOf: () => Plan | Docks,
  ground: Ground,
  fenced: boolean,
): Painted {
  const rings = all.map((ring) => ring.map((at) => ground.meters(at))),
    box = around(rings.flat(), 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN),
      plan = planOf();
    for (const ring of rings) sheet.ring(0, ring);
    const { ahead } = plan.into(plan.bays.at(-1)!, plan.in);
    sheet.line(3, ahead.spots.map((at) => ground.meters(plan.lngLat(at))), TRACK); // prettier-ignore
    return sheet;
  };
  return { box, paint, uniforms: { u_face: FAR, u_open: [fenced ? 0 : -1, 0], u_push: FAR } };
}
