/**
 * An image on its way through the streets, on a map that leans: the andas on its wheels, hung with
 * dark red cloth and gold fringe and banked with flowers, the image upright on it, over the heads of
 * all, and over that the dome on its four posts. The image is crowned and in a wide mantle, with a
 * halo of rays round her (epa.culturalcenter.gov.ph 82/2249; the Divino Rostro is a face in a frame).
 * How large any of it is, is illustrative: no measures of the andas were found.
 */
import type { Dot } from '../../scenes/crafts';
import { mix, On, type Ink } from '../../scenes/stage';
import { PLATFORM, petalsAt, type Holy } from '../street/image';
import type { Relief } from './relief';
import { pole, solid } from './solid';

/** How high its floor is, its flowers, where the image stands, and its crown; and where the dome begins, m. */
export const ANDAS = { floor: 1.2, flowers: 1.5, feet: 1.5, crown: 3.7, eaves: 5.2, top: 5.6 } as const; // prettier-ignore
/** Half of how long and how broad its dome is, m, and how far in from the edge its posts are. */
const DOME = { long: 1.35, broad: 1.1 } as const;
const VELVET: Ink = 0xa02638,
  GOLD: Ink = 0xffc832,
  WHITE: Ink = 0xffffff,
  FACE: Ink = 0xf0b890;
const METAL = { gold: 0xffd24a, silver: 0xdfe8f2 } as const;
const ON = On.land | On.lit;
/** How far her mantle spreads to a side at its hem, m. */
const HEM = 1.05;
/** Clear plastic over it in the rain. */
const CLEAR: Ink = 0xd8ecfa;

/** Draws one with its middle at a place, heading `angle`; `cover`: how far it is covered from the rain. */
export function andas(
  relief: Relief,
  of: Exclude<Holy, 'statue'>,
  x: number,
  y: number,
  angle: number,
  cover: number,
) {
  const { stage } = relief;
  const [long, broad] = [PLATFORM.long / 2, PLATFORM.broad / 2];
  if (!stage.sees(x, y, 9)) return;
  const beat = stage.beat(3);
  const wet = (ink: Ink) => (cover > 0.5 ? mix(ink, CLEAR, 0.22) : ink);
  const body = (u: number, v: number, high: number): Dot | undefined => {
    const [a, b] = [Math.abs(u), Math.abs(v)];
    if (a > long || b > broad) return undefined;
    if (high > ANDAS.floor) {
      // The bank of flowers is the highest round the image.
      const bank = ANDAS.floor + (ANDAS.flowers - ANDAS.floor) * (1 - (a / long) ** 4);
      if (high > bank) return undefined;
      const own = Math.round(u * 9) * 64 + Math.round(v * 9);
      const [glyph, ink] = petalsAt(of, u, v, stage.dice(own + 9000, beat));
      return [glyph, wet(ink)];
    }
    if (high > ANDAS.floor - 0.3) return ['=', GOLD];
    // Folds of cloth, down to a hem just over the street.
    const along = a / long > b / broad ? v : u;
    if (high < 0.28) return ['"', mix(GOLD, 0, 0.35)];
    const fold = Math.floor(along * 1.6 + 40) & 1;
    return [fold ? '|' : '#', mix(VELVET, 0, fold ? 0.1 : 0.38)];
  };
  relief.trace();
  solid(relief, { x, y, angle }, Math.hypot(long, broad), ANDAS.flowers, body, ON);

  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const metal = METAL[of];
  // The two posts behind the image: those in front of it would be drawn right over it.
  for (const side of [-1, 1]) {
    const [u, v] = [side * DOME.long * 0.9, side * DOME.broad * 0.9];
    const across = relief.at(x, y).faces(cos, sin) ** 2 > 0.5;
    const [pu, pv] = across ? [-Math.sign(relief.faces(cos, sin)) * Math.abs(u), v] : [u, -Math.sign(relief.faces(-sin, cos)) * Math.abs(v)]; // prettier-ignore
    relief.at(x + pu * cos - pv * sin, y + pu * sin + pv * cos);
    pole(relief, ANDAS.flowers, ANDAS.eaves, mix(metal, 0, 0.35), ON);
  }
  relief.at(x, y);
  if (of === 'gold') virgin(relief, cos, sin, ANDAS.feet, ANDAS.crown, ON, ANDAS.top - ANDAS.feet);
  else holyFace(relief, ANDAS.feet, ANDAS.crown, ON, ANDAS.top - ANDAS.feet);

  // Metal that shines where it faces the sun, in the northwest, and a cross on its knob.
  const dome = (u: number, v: number, high: number): Dot | undefined => {
    const off = Math.hypot(u / DOME.long, v / DOME.broad);
    if (off > 1 || high < ANDAS.eaves) return undefined;
    if (off > 0.78) return ['0', mix(metal, 0, 0.28)];
    const sunny = -(u * (cos + sin) + v * (cos - sin)) / DOME.long;
    return ['O', sunny > 0.5 ? mix(metal, WHITE, 0.7) : sunny < -0.4 ? mix(metal, 0, 0.35) : metal]; // prettier-ignore
  };
  solid(relief, { x, y, angle }, DOME.long, ANDAS.top, dome, ON);
  relief.at(x, y);
  relief.dot(ANDAS.top + 0.4, '+', WHITE, ON);
  relief.rim(ON);
}

/**
 * Our Lady, from her feet to the top of her halo so many m up: her crown and the rays round it, her
 * face, and the mantle that spreads from her shoulders. From behind that is all one sees of her.
 */
export function virgin(
  relief: Relief,
  cos: number,
  sin: number,
  feet: number,
  crown: number,
  on: number,
  /** How much higher what is over her begins, m. */
  over = 0,
) {
  const [c0, r0] = [relief.look(feet).dc, relief.dr];
  const [dc, dr] = [relief.look(crown).dc - c0, relief.dr - r0];
  const upright = 1.4 * Math.abs(dr) >= Math.abs(dc);
  // Never smaller than what one knows her by: a crown, a face and a mantle.
  const least = Math.max(2, Math.round((crown - feet) / 1.3 / relief.stage.tall));
  const far = Math.max(least, upright ? Math.abs(dr) : Math.abs(dc));
  const way = upright ? Math.sign(dr) || -1 : Math.sign(dc);
  const front = relief.faces(cos, sin) > -0.35;
  const blue: Ink = 0x4f86ff;
  // From the side one looks in under the dome, and she is before it; from above it is over her.
  const before = dr || dc ? over : 0;
  const put = (up: number, side: number, glyph: string, ink: Ink) =>
    relief.put(c0 + (upright ? side : way * up), r0 + (upright ? way * up : side), before + feet + ((crown - feet) * up) / far, glyph, ink, on); // prettier-ignore
  // Whatever is behind her is kept a character off, so all of her stands out.
  const { wide, tall } = relief.stage;
  /** How far the mantle spreads to a side so many up: the farther down the farther. */
  const spread = (up: number) => 1 + Math.round(Math.max(0, HEM / (upright ? wide : tall) - 1) * (1 - up / Math.max(1, far - 1))); // prettier-ignore
  for (let up = 0; up <= far; up++)
    for (const side of [-1, 1]) put(up, side * (1 + (up < far - 1 ? spread(up) : 1)), ' ', 0);
  const flips = upright && way > 0;
  const [left, right] = flips ? ['\\', '/'] : ['/', '\\'];
  for (let up = 0; up <= far - 2; up++) {
    const out = spread(up);
    for (let side = -out; side <= out; side++) {
      const edge = Math.abs(side) === out;
      // Embroidered in gold, over a white dress.
      const robe = front && Math.abs(side) < Math.max(1, out - 1);
      const glyph = edge ? (upright ? (side < 0 ? left : right)! : '=') : robe || (side + up) & 1 ? '#' : '*'; // prettier-ignore
      const ink = robe ? 0xf4f0ff : edge && !up && out > 1 ? GOLD : glyph === '*' ? GOLD : blue;
      put(up, side, glyph, side > 0 && ink === blue ? mix(blue, 0, 0.18) : ink);
    }
  }
  put(far - 1, 0, '@', front ? FACE : GOLD);
  if (upright) {
    put(far - 1, -1, '(', GOLD);
    put(far - 1, 1, ')', GOLD);
    put(far, -1, "'", GOLD);
    put(far, 1, "'", GOLD);
  } else for (const side of [-1, 1]) put(far - 1, side, '-', GOLD);
  put(far, 0, flips ? 'W' : 'M', mix(GOLD, WHITE, 0.45));
}

/** The Divino Rostro, a face in a frame of silver and gold, as far up. */
export function holyFace(relief: Relief, feet: number, crown: number, on: number, over = 0) {
  const [c0, r0] = [relief.look(feet).dc, relief.dr];
  const [dc, dr] = [relief.look(crown).dc - c0, relief.dr - r0];
  const upright = 1.4 * Math.abs(dr) >= Math.abs(dc);
  const far = Math.max(2, upright ? Math.abs(dr) : Math.abs(dc));
  const way = upright ? Math.sign(dr) || -1 : Math.sign(dc);
  const before = dr || dc ? over : 0;
  const put = (up: number, side: number, glyph: string, ink: Ink) =>
    relief.put(c0 + (upright ? side : way * up), r0 + (upright ? way * up : side), before + feet + ((crown - feet) * up) / far, glyph, ink, on); // prettier-ignore
  for (let up = 0; up <= far; up++) for (const side of [-2, 2]) put(up, side, ' ', 0);
  const SILVER: Ink = 0xe6eef8;
  const [side, rail] = upright ? ['|', '='] : ['-', '|'];
  for (let up = 0; up <= far; up++) {
    const edge = up === 0 || up === far;
    for (const at of [-1, 0, 1])
      if (edge) put(up, at, rail, GOLD);
      else if (at) put(up, at, side, SILVER);
      else put(up, at, up === far - 1 ? '@' : '#', up === far - 1 ? FACE : 0x7a4a3a);
  }
}
