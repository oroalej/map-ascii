/**
 * How a road gets its concrete (`ClosedRoad.paving`): so many m a day from its last point on, the lane
 * on its left first and the other some way behind (shaders/grounds/paving.ts). It goes by the day
 * alone, so that a month that is picked shows how far they are by then.
 */
import type { ClosedRoad } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import type { Box, Ground, Spot } from '../../fields/land';
import type { Way } from '../../fields/way';
import type { StreetWork, WorksThing } from '../../life/street-works';
import {
  PAVING_LOOK,
  pavingFarFragment,
  pavingFarVertex,
  pavingFragment,
  pavingVertex,
} from '../../shaders/grounds/paving';
import { drawRibbons, type Laid } from '../drawing';
import { Ribbon } from '../ribbon';
import { around } from '../sheet';

export type Paving = NonNullable<ClosedRoad['paving']>;

/** Places are m ahead of where the lane on the left ends, and to the right of the middle. */
export const PAVING = {
  /** From how much rain on nobody pours, 0-1. */
  rain: 0.15,
  /** The truck stands in the other lane, and the roller goes to and fro from so far ahead on. */
  truck: [-1.5, 2.2],
  roller: 24,
  things: [
    ['bars', 12, -5.6, 6, 1.4, 'Steel bars'],
    ['gravel', 19, 6, 4.2, 3.2, 'Gravel'],
    ['sand', 13, 6, 3, 2.4, 'Sand'],
    ['hut', 27, -6.4, 3.6, 2.4, 'Workers’ hut'],
  ],
  /** Two spread what comes out of the chute, one smooths it, one ties the bars ahead, and one looks on. */
  hands: [
    { at: [-4.6, -0.7], faces: [0.2, -1], work: 'rake', seconds: 1.8 },
    { at: [-3.2, -3], faces: [-0.6, 1], work: 'rake', seconds: 2.1 },
    { at: [-7.6, -2], faces: [-1, 0.1], work: 'sweep', seconds: 2.6 },
    { at: [4.5, -2.2], faces: [1, 0.4], work: 'hammer', seconds: 1.1 },
    { at: [-9, -5.2], faces: [0.4, 1], work: 'note', seconds: 3 },
  ],
} as const satisfies {
  things: readonly (readonly [WorksThing['kind'], number, number, number, number, string])[];
  hands: readonly { at: Spot; faces: Spot; work: StreetWork; seconds: number }[];
  [more: string]: unknown;
};

/** How far along it they have come by a day (since 1970), m, if they have begun. */
export const frontOn = ({ since, pace }: Paving, day: number | undefined) =>
  day === undefined || day < since ? undefined : (day - since + 0.5) * pace;

const LAID: Laid = {
  name: 'ink-paving',
  vertex: pavingVertex,
  fragment: pavingFragment,
  far: PAVING_LOOK.far,
};

/** From where a street is only a line, up to so much ground to a character, m. */
const FAR: Laid = {
  name: 'ink-paving-far',
  vertex: pavingFarVertex,
  fragment: pavingFarFragment,
  far: 14,
  distant: true,
};
/** Its ribbon is so much wider on either side, m, or a line down its middle would have gaps from afar. */
const MARGIN = 14;

/** The concrete that lies there, and the gravel ahead of it. */
export class Slabs {
  private readonly all: {
    box: Box;
    ribbon: Ribbon;
    paving: Paving;
    uniforms: Record<string, number>;
  }[];

  constructor(
    roads: readonly { way: Way; wide: number; paving: Paving }[],
    private readonly ground: Ground,
    private readonly day: () => number | undefined,
  ) {
    this.all = roads.map(({ way, wide, paving }) => ({
      box: around(way.spots, wide / 2 + MARGIN),
      ribbon: new Ribbon(way, wide / 2 + MARGIN),
      paving,
      uniforms: { u_half: wide / 2, u_pace: paving.pace },
    }));
  }

  draw: Drawing = (...given) => this.lay(LAID, given);
  far: Drawing = (...given) => this.lay(FAR, given);

  private lay(laid: Laid, given: Parameters<Drawing>) {
    if (!this.all.length) return;
    // Before they begin all of it is gravel.
    const day = this.day();
    const there = this.all.map(({ uniforms, ...one }) => ({
      ...one,
      uniforms: { ...uniforms, u_front: frontOn(one.paving, day) ?? 0 },
    }));
    const wet = { uniforms: { u_wet: given[3].weather.wet ?? 0 } };
    drawRibbons({ ...laid, ...wet }, this.ground, there, ...given);
  }
}
