/**
 * Solar lights in a road (SPEC.md §4 "Lights in the road"): rows of single characters that shine by
 * themselves from dusk on, whatever the power does, and stand out more the less one sees of the road
 * (shaders/grounds/studs.ts).
 */
import type { RoadStuds } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { meet, type Box, type Ground } from '../../fields/land';
import { Way } from '../../fields/way';
import { blindIn } from '../../life/street-fog';
import { STUDS_LOOK, studsFragment, studsVertex } from '../../shaders/grounds/studs';
import { drawRibbons, type Laid } from '../drawing';
import { Ribbon } from '../ribbon';
import { around } from '../sheet';

const LAID: Laid = {
  name: 'ink-studs',
  vertex: studsVertex,
  fragment: studsFragment,
  far: STUDS_LOOK.far,
  afar: true,
  last: true,
};
/** Its ribbon is so much wider on either side, m, for the glow, and so that a single row has no gaps from afar. */
const MARGIN = 30;
/** How much rain hides of the road, and a wet road by itself. */
const MURK = { rain: 1.2, wet: 0.35 } as const;

/** How far apart they are drawn where a character covers so many m: every one, or every second, fourth and so on. */
export function pitchAt(every: number, meters: number): number {
  let pitch = every;
  while (pitch < STUDS_LOOK.apart * meters) pitch *= 2;
  return pitch;
}
/** How little else is seen of the road, 0-1. */
export const murkOf = (rain: number, wet: number, fog: number) =>
  Math.min(1, Math.max(MURK.rain * rain, MURK.wet * wet, fog));

export class Studs {
  private readonly all: readonly {
    box: Box;
    ribbon: Ribbon;
    every: number;
    uniforms: Record<string, number>;
  }[];

  constructor(
    roads: readonly RoadStuds[],
    private readonly ground: Ground,
  ) {
    this.all = roads.map(({ line, wide, every }) => {
      const way = new Way(line.map((at) => ground.meters(at)));
      return {
        box: around(way.spots, wide / 2 + MARGIN),
        ribbon: new Ribbon(way, wide / 2 + MARGIN),
        every,
        uniforms: { u_edge: wide / 2 - STUDS_LOOK.in, u_long: way.length },
      };
    });
  }

  in = (view: Box) => this.all.some(({ box }) => meet(box, view));

  draw: Drawing = (...given) => {
    if (!this.all.length) return;
    const { weather, view, box, metersPerPx } = given[3];
    const { lng, lat } = view.camera;
    const u_murk = murkOf(weather.rain, weather.wet ?? 0, blindIn(weather.fogLies, [lng, lat]));
    // A box is higher than wide, and a road may run either way.
    const meters = Math.max(...box) * metersPerPx;
    drawRibbons(
      { ...LAID, uniforms: { u_murk } },
      this.ground,
      this.all.map(({ every, uniforms, ...one }) => ({
        ...one,
        uniforms: { ...uniforms, u_pitch: pitchAt(every, meters) },
      })),
      ...given,
    );
  };
}
