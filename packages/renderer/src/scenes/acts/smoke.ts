import type { Act } from '../act';
import { noise } from '../noise';
import { clamp, dimmed, mix, type Ink } from '../stage';

/** How high a column is seen to go, m, and how fast it rises, m/s. */
const TALL = 26,
  RISES = 3.2;
/** From dense, where it comes out of the roof, to thin. */
const BODY = '@8&%%oo=+:.';
const GRAY: Ink = 0xc2c6d2,
  WARM: Ink = 0xe8c8a0;

/** Smoke of cooking fires: thin columns that bend, sway and thin out, one from each roof. */
export const smoke: Act<'smoke'> = (stage, { spots, tall = TALL, toward = 75 }, time, seed) => {
  const { wide, tall: high } = stage;
  const turn = ((toward - 90) * Math.PI) / 180;
  // It rises up the screen, and the air takes it off bit by bit.
  const [ax, ay] = [Math.cos(turn), Math.sin(turn)];
  const rows = Math.max(4, Math.round(tall / high));
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y - tall / 2, tall)) return;
    const own = seed * 32 + n;
    const size = 0.8 + 0.4 * stage.dice(own, 51);
    const strong = 0.7 + 0.3 * Math.sin(time * 0.13 + stage.dice(own, 52) * 6);
    for (let i = 0; i < rows * size; i++) {
      const up = i / (rows * size);
      const climbed = i * high - time * RISES;
      // What went out together bends together: a sway that travels up with it.
      const sway = (noise(climbed / 9, own * 7, 53) - 0.5) * 2;
      const middle = x / wide + ax * up * up * rows * 0.9 + sway * (0.4 + up * 5);
      const row = Math.floor(y / high - i + ay * up * up * rows * 0.25);
      const half = 0.6 + up * 1.7 + 0.5 * noise(climbed / 5, own, 54);
      for (let col = Math.ceil(middle - half - 0.5); col <= middle + half - 0.5; col++) {
        const off = Math.abs(col + 0.5 - middle) / half;
        const puff = noise(climbed / 3.4, col * 0.5 + own * 11, 55);
        const dense = strong * (1 - up) ** 0.9 * (1.1 - 0.5 * off) + (puff - 0.5) * 0.55;
        if (dense < 0.13) continue;
        const glyph = BODY[Math.floor(clamp(1 - dense) * (BODY.length - 1))]!;
        const ink = dimmed(mix(WARM, GRAY, clamp(up * 5)), clamp(0.12 + up * 0.5 - puff * 0.15));
        stage.set(col, row, glyph, ink);
      }
    }
  });
};
