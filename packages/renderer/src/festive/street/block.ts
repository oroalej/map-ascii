/**
 * People close together in rows, who fill a piece of ground as large as it is however far one looks:
 * a choir, a band. From above each is a head with a shoulder beside it.
 */
import { mix, On, scaleOf, type Ink, type Stage } from '../../scenes/stage';

/** Where a piece of ground lies: `out` m ahead of a place on the stage, and `aside` to its right. */
export type Place = { x: number; y: number; cos: number; sin: number };
export const placed = ({ x, y, cos, sin }: Place, out: number, aside: number) =>
  [x + cos * out - sin * aside, y + sin * out + cos * aside] as const;
/** The other way round: of a place on the stage. */
export const from = ({ x, y, cos, sin }: Place, px: number, py: number) =>
  [(px - x) * cos + (py - y) * sin, (py - y) * cos - (px - x) * sin] as const;

export type Dressed = {
  coats: readonly Ink[];
  caps: readonly Ink[];
  /** What some of them hold, and the share of them. */
  holds?: { glyphs: string; ink: Ink; share: number };
};

/** Fills from `out[0]` to `out[1]` m ahead, `aside[0]` to `aside[1]` m to the right; `sway` in characters. */
export function block(
  stage: Stage,
  place: Place,
  out: readonly [number, number],
  aside: readonly [number, number],
  { coats, caps, holds }: Dressed,
  sway = 0,
) {
  const { wide, tall } = stage;
  const [mx, my] = placed(place, (out[0] + out[1]) / 2, (aside[0] + aside[1]) / 2);
  const reach = Math.hypot(out[1] - out[0], aside[1] - aside[0]) / 2;
  if (!stage.sees(mx, my, reach)) return;
  const small = scaleOf(stage) > 2;
  const shift = Math.round(sway);
  const beat = stage.beat(3);
  const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
  const [col0, row0] = [Math.floor(mx / wide), Math.floor(my / tall)];
  for (let row = row0 - down; row <= row0 + down; row++)
    for (let col = col0 - across; col <= col0 + across; col++) {
      const [o, a] = from(place, (col + 0.5) * wide, (row + 0.5) * tall);
      if (o < out[0] || o > out[1] || a < aside[0] || a > aside[1]) continue;
      const at = col - shift + row;
      const n = (at >> 1) * 61 + row * 7;
      const head = !(at & 1);
      const own = stage.dice(n, 71);
      const { stand } = stage;
      if (stand) {
        // Every other one of them, in full: a row of heads over the shoulders of the row before.
        if (at & 3) continue;
        const { relief } = stand;
        const faces = relief.stand(col, row).faces(place.cos, place.sin) > 0.3;
        const cap = caps[Math.floor(own * 53) % caps.length]!;
        const coat = coats[Math.floor(own * 97) % coats.length]!;
        const head = stand.figure(relief, { coat, hair: cap, face: faces ? stand.SKIN : undefined, hat: ['_', cap], on: On.land }); // prettier-ignore
        // What they hold is before them: seen from behind only a little of it shows.
        if (holds && (at >> 2) % 5 < 5 * holds.share + 1)
          relief.put(head.across - head.x + (head.x ? 0 : 1), head.down - head.y + (head.x ? 1 : 0), 1.45, holds.glyphs[(at >> 2) % holds.glyphs.length]!, holds.ink, On.land); // prettier-ignore
        continue;
      }
      if (holds && !head && own < holds.share) {
        const { glyphs, ink } = holds;
        const glyph = glyphs[Math.floor(own * 991 + (stage.dice(n, beat) < 0.3 ? 1 : 0)) % glyphs.length]!; // prettier-ignore
        stage.set(col, row, glyph, ink, On.land);
        continue;
      }
      const coat = coats[Math.floor(own * 97) % coats.length]!;
      const cap = caps[Math.floor(own * 53) % caps.length]!;
      stage.set(col, row, head ? (small ? 'o' : '@') : '#', head ? cap : mix(coat, 0, 0.12), On.land); // prettier-ignore
    }
}
