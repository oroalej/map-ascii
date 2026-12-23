import type { Act } from '../act';
import { carve } from '../crafts';
import { noise } from '../noise';
import { clamp, dimmed, mix, On, type Ink } from '../stage';

/** How far the air takes it until it is gone, m, and how fast, m/s. */
const TRAILS = 26,
  GOES = 3.2;
/** Half as broad as it is where it comes out of a roof, and how much broader it gets, m. */
const NARROW = 0.4,
  SPREADS = 2;
/** From dense, where it comes out of the roof, to thin. */
const BODY = '@8&%%oo=+:.';
const GRAY: Ink = 0xc2c6d2,
  WARM: Ink = 0xe8c8a0;

/** Smoke of cooking fires: from above, thin trails that the air takes from each roof, and frays. */
export const smoke: Act<'smoke'> = (stage, { spots, tall = TRAILS, toward = 75 }, time, seed) => {
  const { wide, tall: high } = stage;
  const angle = ((toward - 90) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // It is a character thick at least.
  const least = (Math.abs(cos) * high + Math.abs(sin) * wide) / 2;
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y, tall)) return;
    const own = seed * 32 + n;
    const long = tall * (0.8 + 0.4 * stage.dice(own, 51));
    const strong = 0.7 + 0.3 * Math.sin(time * 0.13 + stage.dice(own, 52) * 6);
    const pose = { x: x + (cos * long) / 2, y: y + (sin * long) / 2, angle };
    const puffAt = (u: number, v: number) => {
      const up = u / long + 0.5;
      const gone = up * long - time * GOES;
      // What went out together bends together: a sway that goes along with it.
      const middle = (noise(gone / 9, own * 7, 53) - 0.5) * (0.4 + up * 7);
      const half = Math.max(least, NARROW + up * SPREADS + 0.6 * (noise(gone / 5, own, 54) - 0.5));
      const off = Math.abs(v - middle) / half;
      if (off > 1 || up < 0 || up > 1) return undefined;
      const puff = noise(gone / 3.4, v / 1.4 + own * 11, 55);
      const dense = strong * (1 - up) ** 0.9 * (1.1 - 0.5 * off) + (puff - 0.5) * 0.55;
      if (dense < 0.13) return undefined;
      const glyph = BODY[Math.floor(clamp(1 - dense) * (BODY.length - 1))]!;
      return [glyph, dimmed(mix(WARM, GRAY, clamp(up * 5)), clamp(0.12 + up * 0.5 - puff * 0.15))] as const; // prettier-ignore
    };
    carve(stage, pose, [long, SPREADS * 5], puffAt, { flat: true, on: On.over });
  });
};
