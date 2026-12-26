/**
 * A landfill's ground (`Grounds.landfills`), as it is drawn. Who works there comes from the simulation
 * (life/landfill/), as its trucks come through the city's traffic.
 */
import type { Depot, Landfill } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { less, unit } from '../../fields/way';
import { Yard, YARD } from '../../life/landfill/yard';
import { apart } from '../../math';
import { LANDFILL_LOOK, landfillFragment, landfillVertex } from '../../shaders/grounds/landfill';
import { drawSheets, viewed, type Laid } from '../drawing';
import { around, Sheet } from '../sheet';
import { depotBox, layDepot } from './depot';

/** How much ground a texel is, m, and how wide the track is that the trucks drive on. */
const GRAIN = 0.8;
const TRACK = 3.4;
const FILLS: Laid = {
  name: 'ink-landfill',
  vertex: landfillVertex,
  fragment: landfillFragment,
  far: LANDFILL_LOOK.far,
};

type Made = { sheet: Sheet; uniforms: NonNullable<Laid['uniforms']> };

/** The bare ground of landfills, and of the yards of road machines. */
export class Fills {
  private readonly laid: { box: Box; lay: () => Made; made?: Made }[];
  constructor(
    landfills: readonly Landfill[],
    depots: readonly Depot[],
    private readonly ground: Ground,
  ) {
    this.laid = [
      ...landfills.map((landfill) => {
        const box = around(landfill.yard.map((at) => ground.meters(at)), 2); // prettier-ignore
        return { box, lay: () => this.lay(landfill, box) };
      }),
      ...depots.map((depot) => ({ box: depotBox(depot, ground), lay: () => layDepot(depot, ground) })), // prettier-ignore
    ];
  }

  draw: Drawing = (...given) => {
    const [, , , frame] = given;
    const view = this.laid.length ? viewed(FILLS, this.ground, frame) : undefined;
    // Each is laid out as it first comes into view.
    const seen = view ? this.laid.flatMap((one) => (meet(one.box, view) ? [(one.made ??= one.lay())] : [])) : []; // prettier-ignore
    if (!seen.length) return;
    const { wet = 0 } = frame.weather;
    drawSheets({ ...FILLS, uniforms: { u_wet: wet } }, this.ground, seen, ...given);
  };

  private lay(landfill: Landfill, box: Box) {
    const { ground } = this;
    const spots = (places: Landfill['yard']) => places.map((at) => ground.meters(at));
    const ends = ([a, b]: Landfill['face']): [Spot, Spot] => [ground.meters(a), ground.meters(b)];
    const { yard, heap, pit, way, face, deep, push = face } = landfill;
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, spots(yard));
    sheet.ring(1, spots(heap));
    if (pit) sheet.ring(2, spots(pit));
    // In from the road, and along the face, where they turn and back up.
    const plan = new Yard(landfill);
    const by = -(YARD.gap + YARD.round + 3.75);
    const row: Spot[] = [0, plan.wide].map((along) => ground.meters(plan.lngLat(plan.at(along, by)))); // prettier-ignore
    sheet.line(3, [...spots(way), ...row], TRACK);
    // The shader has it on the right.
    const [from, to] = ends(plan.hand === 1 ? face : [face[1], face[0]]),
      [first, last] = ends(push);
    const uniforms = {
      u_face: [...from, ...unit(less(to, from))],
      u_open: [apart(from, to), deep],
      u_push: [...first, ...unit(less(last, first))],
    };
    return { sheet, uniforms };
  }
}
