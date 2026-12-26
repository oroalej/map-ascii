/**
 * The bare earth of ground where somebody builds (`Grounds.sites`), as it is drawn. Who works there, and
 * the buildings that rise there, come from the simulation (life/building-ground/).
 */
import type { BuildingGround } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import type { Ground, Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { Lanes } from '../../life/building-ground/lanes';
import { SHOVEL } from '../../life/building-ground/shovel';
import {
  buildingFragment,
  buildingVertex,
  CLEARED_LOOK,
} from '../../shaders/grounds/building-ground';
import { drawSheets, type Laid, type Painted } from '../drawing';
import { around, Sheet } from '../sheet';

/** How much ground a texel is, m, and how far to a side the trucks have driven. */
const GRAIN = 0.8;
const TRACK = 4.4;
const EARTHS: Laid = {
  name: 'ink-building-ground',
  vertex: buildingVertex,
  fragment: buildingFragment,
  far: CLEARED_LOOK.far,
};

export class Cleared {
  private readonly sheets: readonly Painted[];
  constructor(
    sites: readonly BuildingGround[],
    private readonly ground: Ground,
  ) {
    this.sheets = sites.map((site) => earthOf(site, ground));
  }

  draw: Drawing = (...given) => {
    const { wet = 0 } = given[3].weather;
    if (this.sheets.length)
      drawSheets({ ...EARTHS, uniforms: { u_wet: wet } }, this.ground, this.sheets, ...given);
  };
}

function earthOf({ ring, haul, push, digs, buildings }: BuildingGround, ground: Ground): Painted {
  const spots = (places: BuildingGround['ring']) => places.map((at) => ground.meters(at));
  const outline = spots(ring),
    track = spots(haul);
  const box = around(outline, 2);
  const [first, second] = [track[0]!, track[1]!],
    out = unit(less(first, second)),
    to = ground.meters(push);
  const paint = () => {
    const sheet = new Sheet(box, GRAIN);
    sheet.ring(0, outline);
    sheet.line(1, track, TRACK);
    // Where they turn off and back up.
    const lanes = new Lanes(track, outline);
    for (const end of ['loads', 'tips'] as const) {
      const { ahead, back } = lanes.way(end);
      sheet.line(1, [ahead.spot(ahead.length - 12), ...back.spots], TRACK * 0.7);
    }
    // Where it is dug away, and where it is spread again.
    const [near, far] = SHOVEL.reach;
    const pit = (at: Spot, way: Spot) => {
      const [x, y] = plus(at, way, (near + far) / 2);
      sheet.oval(2, [x, y, 4, 7, Math.atan2(way[1], way[0])]);
    };
    pit(first, out);
    for (const [stands, digging] of digs)
      pit(ground.meters(stands), unit(less(ground.meters(digging), ground.meters(stands))));
    const last = track.at(-1)!;
    sheet.line(3, [last, to], 9);
    // Round each building the ground is trodden down.
    for (const { at, way, long } of buildings) {
      const middle = ground.meters(at),
        along: Spot = [Math.cos(way), Math.sin(way)];
      sheet.line(3, [plus(middle, along, -long / 2), plus(middle, along, long / 2)], 13);
    }
    return sheet;
  };
  return { box, paint, uniforms: { u_way: unit(less(to, track.at(-1)!)) } };
}
