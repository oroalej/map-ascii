/** The large fields that tractors work (lands.ts): their ground, and who is out there. */
import { TILLED, type TilledField } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { soilUniforms } from '../../drawings/quarters';
import type { Ground, Spot } from '../../fields/land';
import { drawSeedOf } from '../../life/exhaust';
import { VEHICLES } from '../../life/vehicles';
import { TILLED_LOOK, tilledFragment, tilledVertex } from '../../shaders/grounds/tilled';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { drawSheets, type Laid, type Painted } from '../drawing';
import { Drivers, type Machine } from '../drivers';
import { landUniform, onGround, wayOn } from '../lanes';
import { around, Sheet } from '../sheet';
import { atWork, layField, tillageAt, tillClock, TILL, type LaidField } from './lands';

const GRAIN = 1.6;
const FIELDS: Laid = {
  name: 'ink-tilled',
  vertex: tilledVertex,
  fragment: tilledFragment,
  far: TILLED_LOOK.far,
};
const LABELS = {
  plowed: 'Tractor plowing',
  harrowed: 'Tractor harrowing',
  planted: 'Tractor planting cane',
} as const;
/** How much dust each raises beside a car on a dirt road: the plow turns up what is still wet. */
const DUST = { plowed: 0.7, harrowed: 1.3, planted: 0.6 } as const;
const NOBODY: Wild = {};
const ringOf = ({ origin: [x, y], corners }: LaidField) =>
  corners.map(([u, v]): Spot => [x + u, y + v]);

export class Tilling implements Troop {
  private readonly fields: readonly LaidField[];
  private readonly sheets: readonly Painted[];
  /** The clock its work goes by, s, as it was last. */
  private clock = 0;
  private readonly drivers: Drivers;

  constructor(
    fields: readonly TilledField[],
    private readonly ground: Ground,
  ) {
    this.fields = fields.map((field) => layField(field, (at) => ground.meters(at)));
    const clock = () => this.clock;
    this.sheets = this.fields.map((field) => {
      const ring = ringOf(field),
        box = around(ring, 2);
      const paint = () => {
        const sheet = new Sheet(box, GRAIN);
        sheet.ring(0, ring);
        return sheet;
      };
      // As its work stands when it is drawn.
      return { box, paint, get uniforms() { return looks(field, clock()); } }; // prettier-ignore
    });
    this.drivers = new Drivers(ground);
  }

  draw: Drawing = (gl, programs, targets, frame) => {
    if (!this.sheets.length) return;
    const { wet = 0 } = frame.weather;
    const own: Laid['own'] = (info) => ({ ...soilUniforms(gl, info, frame), u_wet: wet });
    drawSheets({ ...FIELDS, own }, this.ground, this.sheets, gl, programs, targets, frame);
  };

  update(scene: WildScene): Wild {
    if (!this.fields.length) return NOBODY;
    this.clock = tillClock(scene.time, scene.minutes, scene.midnight);
    const busy = !scene.storm && atWork(scene.minutes);
    return this.drivers.update(scene, () => this.tractors(busy), TILL.moves);
  }
  /** They stay where the evening or the rain has found them. */
  private tractors(busy: boolean): Machine[] {
    return this.fields.flatMap((field, i) =>
      tillageAt(field, this.clock).tractors.map(({ does, at, way }) => {
        const pulls = TILLED.indexOf(does) as 0 | 1 | 2;
        return {
          ...{ id: drawSeedOf(0x7ac7 + i, pulls), at: onGround(field, at), way: wayOn(field, way) },
          look: { vehicle: 'tractor', paint: VEHICLES.tractor.paints[pulls]!, pulls },
          ...{ busy, label: busy ? LABELS[does] : 'Tractor, resting', dust: DUST[does] },
        } as const;
      }),
    ); // prettier-ignore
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
    u_lands: of.flatMap((tilth, i) => landUniform(laid, laid.lands[i], tilth, TILL)),
    u_looks: of.flatMap(({ dir, before, after }) => [dir, TILLED.indexOf(before), TILLED.indexOf(after)]), // prettier-ignore
  };
}
