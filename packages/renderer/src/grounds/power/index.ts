/** The power stations and pylon lines of a city (raise.ts), on the flat map and on one that leans. */
import type { PowerLine, PowerStation } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { drawUprights, tileAround, Uprights } from '../../drawings/upright';
import { meet, type Box, type Ground } from '../../fields/land';
import type { LngLat } from '../../wildlife/scene';
import { GRAVEL_LOOK, gravelFragment, gravelVertex } from '../../shaders/grounds/gravel';
import { drawSheets, viewed, viewOf, type Laid } from '../drawing';
import { around, Sheet } from '../sheet';
import { STEEL_PICTURES, type SteelPicture } from './pictures';
import { raiseLine, raiseStation, type Detail } from './raise';

/** Up to how much ground a character covers, m, every wire is there; one to a side; and any at all. */
export const POWER = { fine: 0.85, plain: 2.2, far: 9 } as const;
const GRAIN = 1;
/** How far out of its place the top of a pylon may be seen where the map leans, m. */
const LEANS = 30;
const GRAVEL: Laid = {
  name: 'ink-gravel',
  vertex: gravelVertex,
  fragment: gravelFragment,
  far: GRAVEL_LOOK.far,
};

export class Power {
  /** By how much of it there is, each made once it is needed. */
  private readonly lists: Partial<Record<Detail, Uprights<SteelPicture>>> = {};
  /** Where the stations lie; and those with each stretch of a line, from a pylon to the next. */
  private readonly yards: readonly Box[];
  private readonly boxes: readonly Box[];
  private sheets: { sheet: Sheet }[] | undefined;

  constructor(
    private readonly stations: readonly PowerStation[],
    private readonly lines: readonly PowerLine[],
    private readonly ground: Ground,
  ) {
    const boxOf = (places: readonly LngLat[]) => around(places.map((at) => ground.meters(at)), LEANS); // prettier-ignore
    // Some of a station may lie outside of its fence.
    this.yards = stations.map(({ yard, gravel, frames, buses, banks }) => boxOf([yard, ...gravel, ...frames, ...buses, ...banks].flat())); // prettier-ignore
    this.boxes = [...this.yards, ...lines.flatMap(({ towers }) => towers.slice(1).map((at, i) => boxOf([towers[i]!, at])))]; // prettier-ignore
  }

  /** The gravel under it, among what else lies on the ground. */
  lay: Drawing = (...given) => {
    // The sheets are only made for who comes by.
    const there = this.yards.length && viewed(GRAVEL, this.ground, given[3]);
    if (!there || !this.yards.some((yard) => meet(yard, there))) return;
    this.sheets ??= this.stations.flatMap(({ gravel }) =>
      gravel.map((places) => {
        const ring = places.map((at) => this.ground.meters(at));
        const sheet = new Sheet(around(ring, 2), GRAIN);
        sheet.ring(0, ring);
        return { sheet };
      }),
    );
    drawSheets(GRAVEL, this.ground, this.sheets, ...given);
  };

  draw: Drawing = (gl, programs, targets, frame) => {
    const wide = frame.metersPerPx * frame.box[0];
    if (wide > POWER.far) return;
    const there = viewOf(this.ground, frame);
    if (!this.boxes.some((box) => meet(box, there))) return;
    const detail = wide > POWER.plain ? 'far' : wide > POWER.fine ? 'plain' : 'fine';
    const list = (this.lists[detail] ??= this.raise(detail)); // prettier-ignore
    drawUprights(list, !!frame.shown, gl, programs, targets, frame);
  };

  private raise(detail: Detail) {
    const list = new Uprights<SteelPicture>(STEEL_PICTURES);
    const [lng, lat] = this.stations[0]?.yard[0] ?? this.lines[0]!.towers[0]!;
    list.begin(tileAround({ lng, lat }));
    for (const station of this.stations) raiseStation(list, station, this.ground, detail);
    for (const line of this.lines)
      raiseLine(list, line, this.ground, detail, this.stations[0]?.high);
    list.sort();
    return list;
  }
}
