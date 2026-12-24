/** A sheet of canvas stretched over somebody in the rain, seen from above: strips of it that ripple, and its ropes. */
import { mix, On, type Ink, type Stage } from '../../scenes/stage';
import { from, placed, type Place } from './block';

const ROPE: Ink = 0xb8a070;
/** How far its ropes reach out from its corners, m, and how broad a strip of it is. */
const ROPES = 2.2,
  STRIP = 1.7;

/** Over the ground from `out[0]` to `out[1]` m ahead of a place, `aside[0]` to `aside[1]` to its right; `gale` 0-1. */
export function canvas(
  stage: Stage,
  place: Place,
  out: readonly [number, number],
  aside: readonly [number, number],
  inks: readonly Ink[],
  gale: number,
) {
  const { wide, tall, time } = stage;
  const [mx, my] = placed(place, (out[0] + out[1]) / 2, (aside[0] + aside[1]) / 2);
  const reach = Math.hypot(out[1] - out[0], aside[1] - aside[0]) / 2;
  if (out[1] - out[0] < tall / 2 || !stage.sees(mx, my, reach + ROPES)) return false;
  if (wide < 1.6)
    for (const [o, way] of [[out[0], -1], [out[1], 1]] as const) // prettier-ignore
      for (const [a, side] of [[aside[0], -1], [aside[1], 1]] as const) // prettier-ignore
        stage.line(placed(place, o, a), placed(place, o + way * ROPES * 0.7, a + side * ROPES), ROPE, { on: On.land }); // prettier-ignore
  const [col0, row0] = [Math.floor(mx / wide), Math.floor(my / tall)];
  const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  for (let row = row0 - down; row <= row0 + down; row++)
    for (let col = col0 - across; col <= col0 + across; col++) {
      const [o, a] = from(place, (col + 0.5) * wide, (row + 0.5) * tall);
      if (o < out[0] || o > out[1] || a < aside[0] || a > aside[1]) continue;
      // The wind runs under it, and hard in a storm; water drips from its edge.
      const wave = Math.sin(a * 0.8 + o * 0.5 - time * (1.1 + 2.4 * gale)) * (0.4 + 0.6 * gale);
      const rim = o < out[0] + tall * 0.7 || o > out[1] - tall * 0.7 || a < aside[0] + wide || a > aside[1] - wide; // prettier-ignore
      const ink = inks[Math.floor((a - aside[0]) / STRIP) % inks.length]!;
      const glyph = rim ? '#' : wave > 0.3 ? '=' : wave < -0.8 ? '~' : '#';
      stage.set(col, row, glyph, mix(ink, wave > 0 ? 0xffffff : 0, 0.28 * Math.abs(wave) + (rim ? 0.08 : 0)), On.land | On.lit); // prettier-ignore
    }
  return true;
}
