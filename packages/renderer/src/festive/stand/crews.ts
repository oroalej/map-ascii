/**
 * Whoever sits in the boats of the river's procession, on a map that leans: the paddlers of the long
 * boats two and two, their paddles in the air for the barge when it is hailed, and those who came along
 * in small ones. The boats themselves lie as flat as the water.
 */
import { placeOn, type Pose } from '../../scenes/crafts';
import { mix, scaleOf, type Ink } from '../../scenes/stage';
import { AFLOAT, BANDS, GOLD, WHITE } from '../river/glim';
import { RAINCOATS } from '../weather';
import { figure, overhead, SKIN } from './figure';
import type { Relief } from './relief';

/** How high the seats of a boat are, how tall whoever sits there is, and a paddle held up, m. */
const SEAT = 0.25,
  SITS = 1.05,
  PADDLE = 1.3;
const HAIR: Ink = 0x7a5c4c;

export type Crew = {
  /** From the first to the last of them, m ahead of the boat's middle, and how many sit in a row. */
  from: number;
  to: number;
  pairs: boolean;
  shirts: readonly Ink[];
  /** Whether they hold their paddles up. */
  up: boolean;
  /** Nobody in a raincoat, every other one, or all. */
  coats: number;
  bands: boolean;
  /** How far they are bent forward with the stroke, -1 to 1. */
  lean?: number;
};

export function crew(
  relief: Relief,
  pose: Pose,
  { from, to, pairs, shirts, up, coats, bands, lean = 0 }: Crew,
) {
  // prettier-ignore
  const { wide, tall } = relief.stage;
  const [cos, sin] = [Math.cos(pose.angle), Math.sin(pose.angle)];
  const broad = scaleOf(relief.stage) <= 1;
  // Nobody sits in another's lap, whichever way the boat lies.
  const least = Math.min((broad ? 3 : 2) * wide / Math.max(0.05, Math.abs(cos)), tall / Math.max(0.05, Math.abs(sin))); // prettier-ignore
  const pitch = Math.max(1.05, least);
  const count = Math.max(1, Math.floor((to - from) / pitch) + 1);
  for (let i = 0; i < count; i++)
    for (const side of pairs && broad ? [-1, 1] : [0]) {
      const u = (from + to) / 2 + (i - (count - 1) / 2) * pitch;
      const [x, y] = placeOn(pose, u + 0.2 * lean, side * 0.42);
      relief.at(x, y);
      const own = i * 2 + +(side > 0);
      const wears = coats > 1 || (coats === 1 && (i + +(side > 0)) & 1);
      const shirt = shirts[own % shirts.length]!;
      const head = figure(relief, { coat: wears ? mix(shirt, RAINCOATS[0]!, 0.4) : shirt, hair: wears ? RAINCOATS[0]! : bands ? BANDS[own % BANDS.length]! : HAIR, face: !wears && relief.faces(cos, sin) > 0.3 ? SKIN : undefined, arms: up ? (own & 1 ? 'right' : 'left') : 'out', slim: !broad, on: AFLOAT }, SEAT, SITS); // prettier-ignore
      if (!up) continue;
      // The blade flashes overhead.
      const hand = own & 1 ? 1 : -1;
      overhead(relief, head, PADDLE * 0.5, hand, head.x ? '-' : '|', GOLD, AFLOAT);
      overhead(relief, head, PADDLE, hand, '0', WHITE, AFLOAT);
    }
}

/** An umbrella held over whoever sits at a place, m. */
export function shade(relief: Relief, x: number, y: number, ink: Ink) {
  relief.at(x, y).look(1.75);
  const { dc, dr } = relief;
  ['/##\\', '\\##/'].forEach((line, row) =>
    [...line].forEach(
      (glyph, col) =>
      relief.put(dc + col - 1, dr + row - 1, 1.75, glyph, mix(ink, row ? 0 : 0xffffff, row ? 0.26 : 0.1), AFLOAT), // prettier-ignore
    ),
  );
}
