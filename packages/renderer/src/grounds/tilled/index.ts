/** The large fields that tractors work (lands.ts): their ground, and who is out there. */
import { TILLED, type TilledField } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { soilUniforms } from '../../drawings/quarters';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { TILLED_LOOK, tilledFragment, tilledVertex } from '../../shaders/grounds/tilled';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { drawSheets, viewed, type Laid } from '../drawing';
import { around, Sheet } from '../sheet';
import { layField, tillageAt, tillClock, TILL, type LaidField } from './lands';
import { Drivers } from './drivers';

const GRAIN = 1.6;
const FIELDS: Laid = {
  name: 'ink-tilled',
  vertex: tilledVertex,
  fragment: tilledFragment,
  far: TILLED_LOOK.far,
};
const NOBODY: Wild = {};
const ringOf = ({ origin: [x, y], corners }: LaidField) =>
  corners.map(([u, v]): Spot => [x + u, y + v]);

export class Tilling implements Troop {
  private readonly fields: readonly LaidField[];
  /** The box round each, m, and its sheet once it has been in view. */
  private readonly boxes: readonly Box[];
  private readonly sheets: (Sheet | undefined)[] = [];
  /** The clock its work goes by, s, as it was last. */
  private clock = 0;
  private readonly drivers: Drivers;

  constructor(
    fields: readonly TilledField[],
    private readonly ground: Ground,
  ) {
    this.fields = fields.map((field) => layField(field, (at) => ground.meters(at)));
    this.boxes = this.fields.map((field) => around(ringOf(field), 2));
    this.drivers = new Drivers(ground);
  }

  private lay(i: number): Sheet {
    const sheet = new Sheet(this.boxes[i]!, GRAIN);
    sheet.ring(0, ringOf(this.fields[i]!));
    return sheet;
  }

  draw: Drawing = (gl, programs, targets, frame) => {
    const view = this.fields.length ? viewed(FIELDS, this.ground, frame) : undefined;
    if (!view) return;
    const now = this.fields.flatMap((field, i) => {
      if (!meet(this.boxes[i]!, view)) return [];
      return [{ sheet: (this.sheets[i] ??= this.lay(i)), uniforms: looks(field, this.clock) }];
    });
    if (!now.length) return;
    const { wet = 0 } = frame.weather;
    const own: Laid['own'] = (info) => ({ ...soilUniforms(gl, info, frame), u_wet: wet });
    drawSheets({ ...FIELDS, own }, this.ground, now, gl, programs, targets, frame);
  };

  update(scene: WildScene): Wild {
    if (!this.fields.length) return NOBODY;
    this.clock = tillClock(scene.time, scene.minutes, scene.midnight);
    return this.drivers.update(scene, this.fields, this.clock);
  }
  poke(at: LngLat) {
    this.drivers.poke(at);
  }
  clear() {
    this.drivers.clear();
  }
}

/** What the shader has to know of a field at a moment. */
function looks(laid: LaidField, clock: number) {
  const { tilths } = tillageAt(laid, clock);
  const of = [0, 1, 2].map((i) => tilths[i] ?? tilths[0]!);
  return {
    u_middle: [...laid.origin],
    u_along: [...laid.along],
    u_first: laid.first,
    u_lands: of.flatMap(({ done, front }, i) => {
      const strips = laid.lands[i]?.strips ?? [];
      const first = strips.length ? Math.round((strips[0]!.v - laid.first) / TILL.strip - 0.5) : 0;
      return [first, strips.length, done, front];
    }),
    u_looks: of.flatMap(({ dir, before, after }) => [dir, TILLED.indexOf(before), TILLED.indexOf(after)]), // prettier-ignore
  };
}
