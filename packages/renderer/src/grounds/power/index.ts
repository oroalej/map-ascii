/** The power stations and pylon lines of a city (raise.ts), on the flat map and on one that leans. */
import type { PowerLine, PowerStation } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { drawUprights, tileAround, Uprights } from '../../drawings/upright';
import type { Ground } from '../../fields/land';
import { GRAVEL_LOOK, gravelFragment, gravelVertex } from '../../shaders/grounds/gravel';
import { drawSheets, type Laid } from '../drawing';
import { around, Sheet } from '../sheet';
import { STEEL_PICTURES, type SteelPicture } from './pictures';
import { raiseLine, raiseStation, type Detail } from './raise';

/** Up to how much ground a character covers, m, every wire is there; one to a side; and any at all. */
export const POWER = { fine: 0.85, plain: 2.2, far: 9 } as const;
const GRAIN = 1;
const GRAVEL: Laid = {
  name: 'ink-gravel',
  vertex: gravelVertex,
  fragment: gravelFragment,
  far: GRAVEL_LOOK.far,
};

export class Power {
  /** By how much of it there is, each made once it is needed. */
  private readonly lists: Partial<Record<Detail, Uprights<SteelPicture>>> = {};
  private sheets: { sheet: Sheet }[] | undefined;

  constructor(
    private readonly stations: readonly PowerStation[],
    private readonly lines: readonly PowerLine[],
    private readonly ground: Ground,
  ) {}

  /** The gravel under it, among what else lies on the ground. */
  lay: Drawing = (...given) => {
    if (!this.stations.length) return;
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
    if (wide > POWER.far || !(this.stations.length || this.lines.length)) return;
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
