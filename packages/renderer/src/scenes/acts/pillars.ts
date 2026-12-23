import type { Act } from '../act';
import { person } from '../people';
import { clamp, dimmed, ease, mix, type Ink } from '../stage';

/** How wide a pillar is, and how far it is from one to the next, in characters. */
const THICK = 3,
  APART = 8;
/** How long each takes, as a share of the time for all of them: they overlap. */
const EACH = 0.55;
const STONE: Ink = 0xf4f0e4,
  WALL: Ink = 0xb8a890,
  POLE: Ink = 0xc08a4c,
  STEP: Ink = 0x9a8c78;

/** From the front: steps, the pillars on them, a wall behind that is as far as they are. */
export const pillars: Act<'pillars'> = (stage, { at, count, tall, seconds, who }, time, seed) => {
  const [x, y] = stage.spot(at);
  const rows = Math.max(9, Math.round(tall / stage.tall));
  const half = Math.round(((count - 1) * APART) / 2) + THICK + 2;
  if (!stage.sees(x, y, half * stage.wide + tall)) return;
  const [middle, foot] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const share = stage.still ? 1 : clamp(time / seconds);
  /** How many rows a pillar has by now. */
  const highOf = (n: number) => {
    const from = (n / Math.max(1, count - 1)) * (1 - EACH);
    return Math.round(rows * ease(from, from + EACH, share));
  };
  const built = Math.round(rows * 0.5 * ease(0, 1, share));

  for (let i = -half - 1; i <= half + 1; i++)
    for (let up = 0; up <= rows + 1; up++) stage.clear(middle + i, foot - up);
  // The wall behind them, with openings for its doors and windows, its top still ragged.
  for (let i = -half + 1; i < half; i++) {
    const ragged = built - (stage.dice(i + 64, 41) < 0.4 ? 1 : 0);
    for (let up = 1; up <= ragged; up++) {
      const opening = (i + 400) % APART >= 3 && (i + 400) % APART <= 5 && up > 1 && up < 5;
      if (!opening) stage.set(middle + i, foot - up, (up + i) & 1 ? '=' : '#', dimmed(WALL, 0.42));
    }
  }
  // Poles and planks of the scaffold, a stage higher than what is built.
  for (let i = -half; i <= half; i += APART / 2)
    for (let up = 1; up <= Math.min(rows + 1, Math.max(4, Math.round(rows * share) + 2)); up++)
      stage.set(middle + i, foot - up, '|', dimmed(POLE, 0.35));
  for (let up = 4; up <= Math.round(rows * share) + 1; up += 4)
    for (let i = -half; i <= half; i++)
      stage.set(middle + i, foot - up, i % (APART / 2) ? '-' : '+', dimmed(POLE, 0.2));

  for (let n = 0; n < count; n++) {
    const col = middle + Math.round((n - (count - 1) / 2) * APART);
    const high = highOf(n);
    for (let up = 1; up <= high; up++) {
      const done = high >= rows;
      const [glyphs, wide] =
        up === 1 ? ['[###]', 5] : done && up === rows ? ['\\###/', 5] : up & 1 ? ['|#|', 3] : ['|H|', 3]; // prettier-ignore
      [...glyphs].forEach((glyph, i) => {
        // Lit from the left, and round.
        const ink = mix(STONE, 0x6a6470, (i / (wide - 1)) * 0.55);
        stage.set(col - (wide >> 1) + i, foot - up, glyph, ink);
      });
    }
    // Whoever is at work on it stands on the planks beside its top, or at its foot at last.
    if (n % 2 === 0 || high < rows) {
      const level = Math.min(rows, Math.floor(Math.max(0, high) / 4) * 4);
      person(stage, who, seed * 64 + n, (col + 4.5) * stage.wide, (foot - level - 0.5) * stage.tall, Math.PI, { does: 'hammers', small: true }); // prettier-ignore
    }
  }
  for (let step = 0; step < 2; step++)
    for (let i = -half - step; i <= half + step; i++)
      stage.set(middle + i, foot + step, step ? '=' : '#', dimmed(STEP, step * 0.2));
};
