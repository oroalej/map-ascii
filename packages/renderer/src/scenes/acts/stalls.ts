import { ARTS } from '../../drawings/stamps';
import type { Act } from '../act';
import { person, roomOf } from '../people';
import { mix, On, type Paints } from '../stage';

/** The stripes of their awnings, and the goods: greens and grain, then what is ripe. */
const AWNINGS: readonly Paints[] = [
  { paint: 0xe8604a, accent: 0xfff0d8, crown: 0x8fc860 },
  { paint: 0x4f9ad8, accent: 0xfff0d8, crown: 0xe8a050 },
  { paint: 0xe8b040, accent: 0xb8543a, crown: 0x9fd070 },
  { paint: 0x5fb878, accent: 0xfff0d8, crown: 0xe87858 },
];
/** Greens, fish and jars or baskets: the drawings of a cart that suit any age (figures/stalls.ts). */
const WARES = 3;
/** Which size of those drawings to take, from how many meters a character on. */
const SIZES = [2.6, 4.5, 8];
/** How long a buyer takes to come or go, and how long until the next one takes the place, s. */
const COMES = 2.6,
  TURN = 13;

export const stalls: Act<'stalls'> = (
  stage,
  { spots, who = 'townsfolk', lanterns },
  _time,
  seed,
) => {
  const size = SIZES.filter((from) => stage.wide >= from).length;
  const drawings = ARTS.cart[size]!;
  const [wide, tall] = roomOf(stage);
  // Those further up the screen first, or their buyers would be drawn over the next awning.
  const places = spots.map((at, i) => [i, ...stage.spot(at)] as const).sort((a, b) => a[2] - b[2]);
  for (const [i, x, y] of places) {
    const own = seed * 512 + i;
    const broad = drawings[0]![0]![0].length * stage.wide,
      deep = drawings[0]!.length * stage.tall;
    if (!stage.sees(x, y, broad + wide * 3)) continue;
    const paints = AWNINGS[Math.floor(stage.dice(own, 1) * AWNINGS.length)]!;
    const wares = Math.floor(stage.dice(own, 2) * WARES);
    // The seller stands behind it, and talks to whoever comes.
    const busy = stage.beat(0.4, stage.dice(own, 3));
    person(stage, who, own * 8, x + (stage.dice(own, 4) - 0.5) * broad * 0.4, y - deep / 2 - tall * 0.45, Math.PI / 2, { stands: stage.dice(own + busy * 64, 5) < 0.5 ? 0 : 6 }); // prettier-ignore
    for (let n = 0; n < 3; n++) {
      const buyer = own * 8 + 1 + n;
      if (stage.dice(buyer, 6) < 0.25) continue;
      const at = stage.time / TURN + stage.dice(buyer, 7) * 7;
      const [turn, into] = [Math.floor(at), (at % 1) * TURN];
      const side = stage.dice(buyer + turn * 97, 8) < 0.5 ? -1 : 1;
      const spot = x + (n - 1) * wide * 0.85,
        below = y + deep / 2 + tall * 0.55;
      const come = Math.max(0, 1 - into / COMES),
        go = Math.max(0, 1 - (TURN - into) / COMES);
      const off = side * wide * 3 * (come - go);
      const walks = come || go;
      person(
        stage,
        who,
        buyer + turn * 8191,
        spot + off,
        below + (come + go) * tall * 0.8,
        walks ? (side > 0 ? Math.PI : 0) : -Math.PI / 2,
        {
          // prettier-ignore
          small: size > 0,
          ...(walks
          ? { walks: stage.beat(3.6, stage.dice(buyer, 2)) & 3 }
          : { stands: stage.dice(buyer + stage.beat(0.35, stage.dice(buyer, 9)) * 31, 10) < 0.6 ? 0 : 8 }), // prettier-ignore
        },
      );
    }
    const sway = stage.beat(1.1, stage.dice(own, 11)) & 1;
    const look = drawings.length > 6 ? wares * 2 + sway : wares % drawings.length;
    stage.art(`stall${size}/${look}`, drawings[look]!, x, y, paints);
    if (!lanterns) continue;
    // Strung along the front of the awning.
    const row = y - deep / 2 + stage.tall * 0.5;
    for (let c = -2; c <= 2; c++) {
      const warm = mix(0xff9a40, 0xffe08a, stage.dice(stage.beat(3, c * 0.21), i));
      stage.mark(x + (c * broad) / 4.6, row, 'o', warm, On.lit);
    }
    stage.glow(x, row, broad * 0.8, 0xffa040, 0.2 + 0.25 * stage.night);
  }
};
