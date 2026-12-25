/**
 * The barge of the river's procession on a map that leans: a deck low on the water with men shoulder
 * to shoulder all round it, tiers decked with flowers one on the other, both images side by side up
 * there, and over them a canopy with a cross. Reports have its flowers, candles and lights, the men on
 * it, and that such a barge usually has more than one tier (discoverphilippines.org, tourism.naga.gov.ph);
 * its heights and its canopy are illustrative.
 */
import type { Dot, Pose } from '../../scenes/crafts';
import { mix, type Ink } from '../../scenes/stage';
import { AFLOAT, BANDS, FLAME, GOLD, WARM, WHITE } from '../river/glim';
import { BARGE, BULBS, COATS, GARLAND, outOf, SHIRTS, type Shown } from '../river/barge';
import { raincoatsOf } from '../weather';
import { holyFace, virgin } from './andas';
import { figure, SKIN } from './figure';
import type { Relief } from './relief';
import { cloth, pole, solid } from './solid';

/** How high up its deck and its two tiers are, the crowns of the images, and its canopy, m. */
const DECK = 0.9,
  TIERS = [
    { out: 0.6, top: 2.1 },
    { out: 0.37, top: 3.2 },
  ] as const,
  CROWN = 5.4,
  CANOPY = { long: 2.7, broad: 2.2, eaves: 7, top: 7.5, cross: 8.3 } as const;
/** How far a border of flowers reaches down from the edge of each tier, m. */
const BORDER = 0.3;
const WOOD: Ink = 0xa8683a,
  SHEET: Ink = 0xbfe6f4;
/** The rings its men stand in, as shares of the way out, and how far apart they are, m. */
const RINGS = [0.9, 0.75] as const,
  APART = 0.95;

export function pagoda(relief: Relief, pose: Pose, shown: Shown, flare: number, up: boolean) {
  const { stage } = relief;
  const { x, y, angle } = pose;
  const { wide, tall } = stage;
  const { glim, wind, weather } = shown;
  const [half, side] = [BARGE.length / 2, BARGE.width / 2];
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const runs = stage.beat(2.4);
  /** Clear plastic is drawn over whatever is up there in the rain. */
  const dry = (ink: Ink) => (weather.cover > 0.5 ? mix(ink, SHEET, 0.25) : ink);
  /** Of many colors, and white and gold round the images. */
  const flowers = (u: number, v: number, high: number, pale = false): Dot => {
    const own = Math.round(u / wide) * 97 + Math.round(v / wide) * 31 + Math.round(high * 5) + 9000;
    const [form, ink] = [stage.dice(own, 81), stage.dice(own, 82)];
    if (pale) return [form < 0.5 ? '*' : '%', ink < 0.3 ? GOLD : mix(WHITE, 0, 0.2)];
    return ['%&*'[Math.floor(form * 3)]!, GARLAND[Math.floor(ink * GARLAND.length)]!];
  };
  /** Bulbs along an edge, in turns, once they are lit. */
  const bulbs = (u: number, v: number): Dot => {
    const bulb = Math.floor((Math.atan2(v / side, u / half) / (2 * Math.PI) + 1) * BULBS);
    const lit = glim > 0.4 && (((bulb - runs) % 3) + 3) % 3 > 0;
    return lit ? ['*', mix(GOLD, FLAME, 0.4 + 0.6 * glim)] : ['o', mix(GOLD, 0xc87818, 0.4)];
  };
  const step = Math.max(0.16, 0.6 / Math.max(1, CANOPY.top / tall / 4));
  const body = (u: number, v: number, high: number): Dot | undefined => {
    // It is asked for thousands of times a picture: most of it is air, which is soon told.
    const tier = high > TIERS[0].top ? TIERS[1] : high > DECK ? TIERS[0] : undefined;
    const least = Math.max(Math.abs(u / half), Math.abs(v / side));
    if (least > (tier?.out ?? 1)) return undefined;
    const out = outOf(u / half, v / side);
    if (tier) {
      const { out: far, top } = tier;
      if (out > far || high > top) return undefined;
      if (high > top - step) {
        if (out > far - 0.07) return bulbs(u, v);
        // What lies flat is darker than what hangs down before one, so each tier stands out.
        const [glyph, ink] = flowers(u, v, high, far < 0.5);
        return [glyph, mix(ink, 0, 0.5)];
      }
      if (high > top - BORDER) return flowers(u, v, high);
      // White cloth in folds down from it.
      const fold = Math.floor((Math.abs(u / half) > Math.abs(v / side) ? v : u) * 1.8 + 60) & 1;
      const ink = mix(WHITE, WARM, 0.3 * glim);
      return [fold ? '|' : '#', dry(mix(ink, 0, fold ? 0.12 : 0.34))];
    }
    if (out > 1) return undefined;
    if (high > DECK - step) return ['=', mix(WOOD, 0, 0.25)];
    // Its side is hung with green and gold down to the water.
    return high > 0.35 ? flowers(u, v, high) : ['=', mix(WOOD, 0, 0.45)];
  };
  solid(relief, pose, Math.hypot(half, side), TIERS[1].top, body, AFLOAT);

  // The men round it, in two rings, and nobody right behind another.
  const coats = up ? 0 : 0.85 * raincoatsOf(weather);
  const apart = Math.max(APART, wide * 3);
  RINGS.forEach((ring, r) => {
    const count = Math.floor((Math.PI * (half + side) * ring) / apart);
    for (let i = 0; i < count; i++) {
      const at = ((i + r / 2) / count) * 2 * Math.PI;
      const round = ring / outOf(Math.cos(at), Math.sin(at));
      const [u, v] = [Math.cos(at) * round * half, Math.sin(at) * round * side];
      const [ox, oy] = [u * cos - v * sin, u * sin + v * cos];
      relief.at(x + ox, y + oy);
      const own = r * 64 + i;
      const coat = coats > 0 && stage.dice(own, 153) < coats;
      const shirt = (coat ? COATS : SHIRTS)[own % 4]!;
      const waves = up || stage.dice(own, 200 + (stage.beat(0.3, own * 0.61) & 63)) < 0.12;
      figure(relief, { coat: shirt, hair: coat ? shirt : BANDS[own % 5]!, face: relief.faces(ox, oy) > 0.2 ? SKIN : undefined, sleeves: SKIN, arms: up ? 'up' : waves ? 'right' : 'down', pressed: true, on: AFLOAT }, DECK); // prettier-ignore
    }
  });

  // Flags on poles at its four corners.
  for (const [n, [u, v]] of (
    [
      [0.62, -0.62],
      [0.62, 0.62],
      [-0.62, -0.62],
      [-0.62, 0.62],
    ] as const
  ).entries()) {
    // prettier-ignore
    const [pu, pv] = [u * half, v * side];
    relief.at(x + pu * cos - pv * sin, y + pu * sin + pv * cos);
    pole(relief, DECK, 4.6, mix(GOLD, 0, 0.25), AFLOAT);
    cloth(relief, { top: 4.6, hoist: 0.9, long: 2.6 * (1 - 0.4 * weather.cover * (1 - weather.gale)), way: wind, inks: n & 1 ? [0x5fa8ff, WHITE] : [0xffd84a, WHITE], own: n * 2, beats: weather.gale > 0.5 ? 10 : 5, on: AFLOAT }); // prettier-ignore
  }

  // The canopy, on the two of its posts that are behind the images.
  relief.at(x, y);
  const lengthwise = Math.abs(relief.faces(cos, sin)) > 0.7;
  const behind = lengthwise ? -Math.sign(relief.faces(cos, sin)) : -Math.sign(relief.faces(-sin, cos)); // prettier-ignore
  for (const beside of [-1, 1]) {
    const [u, v] = lengthwise ? [behind * CANOPY.long, beside * CANOPY.broad] : [beside * CANOPY.long, behind * CANOPY.broad]; // prettier-ignore
    relief.at(x + 0.85 * (u * cos - v * sin), y + 0.85 * (u * sin + v * cos));
    pole(relief, TIERS[1].top, CANOPY.eaves, mix(GOLD, 0, 0.2), AFLOAT);
  }
  // Both images, side by side whichever way one looks at them.
  const [ax, ay] = [relief.at(x, y).look(CROWN).dc * wide, relief.dr * tall];
  const upright = 1.4 * Math.abs(ay / tall) >= Math.abs(ax / wide);
  const [bx, by] = upright ? [Math.max(3 * wide, 1.3), 0] : [0, Math.max(2 * tall, 1.3)];
  const over = CANOPY.top - TIERS[1].top;
  relief.at(x - bx, y - by);
  virgin(relief, cos, sin, TIERS[1].top, CROWN, AFLOAT, over);
  relief.at(x + bx, y + by);
  holyFace(relief, TIERS[1].top, CROWN - 0.4, AFLOAT, over);

  const roof = (u: number, v: number, high: number): Dot | undefined => {
    if (high < CANOPY.eaves || Math.abs(u) > CANOPY.long || Math.abs(v) > CANOPY.broad)
      return undefined;
    const out = outOf(u / CANOPY.long, v / CANOPY.broad);
    if (out > 1) return undefined;
    if (out > 0.74) return bulbs(u * 3, v * 3);
    const stripe = Math.floor((u + 20) * 1.1) & 1;
    return ['#', dry(mix(stripe ? 0xffb014 : WHITE, stripe ? FLAME : WARM, stripe ? flare : 0.15 * glim))]; // prettier-ignore
  };
  relief.trace();
  solid(relief, pose, Math.hypot(CANOPY.long, CANOPY.broad), CANOPY.top, roof, AFLOAT);
  relief.at(x, y);
  pole(relief, CANOPY.top, CANOPY.cross - 0.2, GOLD, AFLOAT);
  relief.dot(CANOPY.cross, '+', mix(WHITE, FLAME, flare), AFLOAT);
  relief.rim(AFLOAT);
}
