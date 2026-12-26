/**
 * A landfill's ground (`Grounds.landfills`), as it is drawn. Who works there comes from the simulation
 * (life/landfill/), as its trucks come through the city's traffic.
 */
import type { Depot, Landfill, LoadingYard, Works } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import type { Ground, Spot } from '../../fields/land';
import { less, unit } from '../../fields/way';
import { Yard, YARD } from '../../life/landfill/yard';
import { apart } from '../../math';
import { LANDFILL_LOOK, landfillFragment, landfillVertex } from '../../shaders/grounds/landfill';
import { drawSheets, type Laid, type Painted } from '../drawing';
import { around, Sheet } from '../sheet';
import { docksOf, plainOf, yardOf } from './depot';

/** How much ground a texel is, m, and how wide the track is that the trucks drive on. */
const GRAIN = 0.8;
const TRACK = 3.4;
const FILLS: Laid = {
  name: 'ink-landfill',
  vertex: landfillVertex,
  fragment: landfillFragment,
  far: LANDFILL_LOOK.far,
};

/** The bare ground of landfills, of the yards of road machines, of where trucks are unloaded, and round a farm's barns. */
export class Fills {
  private readonly sheets: readonly Painted[];
  constructor(
    landfills: readonly Landfill[],
    depots: readonly Depot[],
    docks: readonly LoadingYard[],
    works: readonly Works[],
    private readonly ground: Ground,
  ) {
    this.sheets = [
      ...landfills.map((landfill) => fillOf(landfill, ground)),
      ...depots.map((depot) => yardOf(depot, ground)),
      ...docks.flatMap((yard) => docksOf(yard, ground)),
      ...works.flatMap((one) => (one.bare ? [plainOf(one, one.bare, ground)] : [])),
    ];
  }

  draw: Drawing = (...given) => {
    const { wet = 0 } = given[3].weather;
    if (this.sheets.length)
      drawSheets({ ...FILLS, uniforms: { u_wet: wet } }, this.ground, this.sheets, ...given);
  };
}

function fillOf(landfill: Landfill, ground: Ground): Painted {
  const spots = (places: Landfill['yard']) => places.map((at) => ground.meters(at));
  const ends = ([a, b]: Landfill['face']): [Spot, Spot] => [ground.meters(a), ground.meters(b)];
  const { yard, heap, pit, way, face, deep, push = face } = landfill;
  const plan = new Yard(landfill);
  const box = around(spots(yard), 2);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, spots(yard));
    sheet.ring(1, spots(heap));
    if (pit) sheet.ring(2, spots(pit));
    // In from the road, and along the face, where they turn and back up.
    const by = -(YARD.gap + YARD.round + 3.75);
    const row: Spot[] = [0, plan.wide].map((along) => ground.meters(plan.lngLat(plan.at(along, by)))); // prettier-ignore
    sheet.line(3, [...spots(way), ...row], TRACK);
    return sheet;
  };
  // The shader has it on the right.
  const [from, to] = ends(plan.hand === 1 ? face : [face[1], face[0]]),
    [first, last] = ends(push);
  const uniforms = {
    u_face: [...from, ...unit(less(to, from))],
    u_open: [apart(from, to), deep],
    u_push: [...first, ...unit(less(last, first))],
  };
  return { box, paint, uniforms };
}
