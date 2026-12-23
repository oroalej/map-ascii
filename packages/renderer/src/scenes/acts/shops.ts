import type { SceneActOf, SceneWare } from '@atlas/shared';
import type { Act } from '../act';
import { person } from '../people';
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../stage';

/**
 * A shop from the front, its counter open to the street: `r` roof, `e` its edge, `p` posts, `g`
 * goods, `c` the counter, and `_` the dark behind it.
 */
const NEAR = {
  glyphs: [' ,#####, ', '/#%#%#%#\\', '|       |', '|=======|'],
  parts: [' errrrre ', 'errrrrrre', 'p_ggggg_p', 'pcccccccp'],
};
const FAR = {
  glyphs: [' ,###, ', '/#%#%#\\', '|=====|'],
  parts: [' errre ', 'errrrre', 'p_ggg_p'],
};
/** From how many meters a character on the smaller one is drawn. */
const SMALLER = 1.9;

type Look = { roof: Ink; shaded: Ink; edge: Ink; post: Ink; counter: Ink; tile?: string };
const LOOKS: Readonly<Record<SceneActOf<'shops'>['look'], Look>> = {
  bamboo: { roof: 0xe6bc68, shaded: 0xa87e40, edge: 0xffe4a4, post: 0xe0b870, counter: 0xb88848 },
  stone: { roof: 0xe07848, shaded: 0xa84e30, edge: 0xffc09a, post: 0xe4dccc, counter: 0xc8bfae, tile: '=' }, // prettier-ignore
};
const WARES: Readonly<Record<SceneWare, readonly [glyphs: string, inks: readonly Ink[]]>> = {
  fruit: ['oO%@o', [0xff9a2e, 0xffd23a, 0x8fd04a]],
  greens: ['%&%&%', [0x7fe05a, 0x4fae4a, 0xb488e8]],
  fish: ['<><><', [0xd8ecf8, 0x8fc4ec, 0xf0b0b0]],
  cloth: ['#=#=#', [0xf0509a, 0x3fc8c0, 0xffd24a]],
  flowers: ['*@*@*', [0xff86c0, 0xffffff, 0xffe04a]],
};
/** Seconds that one shop takes, and when its frame, its roof and its goods come, as shares of it. */
const TAKES = 2.6;
const FRAME = 0.18,
  THATCH = 0.45,
  OPENS = 0.92;
const SKIN: readonly Ink[] = [0xe8b088, 0xd09468];

/** Small shops that go up one after another, and open: somebody sells in each. */
export const shops: Act<'shops'> = (stage, { spots, look: of, seconds = 0, sells }, time, seed) => {
  const plan = stage.wide >= SMALLER ? FAR : NEAR;
  const [cols, rows] = [plan.glyphs[0]!.length, plan.glyphs.length];
  const look = LOOKS[of];
  const later = Math.max(0, seconds - TAKES) / Math.max(1, spots.length - 1);
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y, cols * stage.wide)) return;
    const own = seed * 256 + n;
    const [left, top] = [Math.round(x / stage.wide - cols / 2), Math.round(y / stage.tall - rows / 2)]; // prettier-ignore
    const done = seconds ? clamp((time - n * later) / TAKES) : 1;
    if (done === 0) return pile(stage, left, top + rows - 1, own);
    const ware = WARES[sells[Math.floor(stage.dice(own, 1) * sells.length)]!];
    const middle = (cols - 1) / 2;
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++) {
        const part = plan.parts[row]![col]!;
        const own2 = own * 64 + row * 9 + col;
        if (part === ' ') continue;
        let glyph = plan.glyphs[row]![col]!;
        let ink: Ink;
        if (part === 'p') ink = look.post;
        else if (part === '_') [glyph, ink] = [' ', 0];
        else if (part === 'c') ink = look.counter;
        else if (part === 'g') {
          const from = col - 2;
          glyph = ware[0][from % ware[0].length]!;
          ink = ware[1][Math.floor(stage.dice(own2, 2) * ware[1].length)]!;
        } else {
          if (look.tile && part === 'r') glyph = look.tile;
          // The light comes from the upper left.
          const light = clamp(0.75 - 0.35 * (col / cols) - 0.15 * row + 0.25 * stage.dice(own2, 3));
          ink = part === 'e' ? look.edge : mix(look.shaded, look.roof, light);
        }
        // Posts first, then a frame, and the roof is laid from one end to the other.
        const roof = part === 'r' || part === 'e';
        if (roof && done < FRAME) continue;
        if (roof && done < THATCH + (OPENS - THATCH) * (col / cols)) {
          const frame = part === 'e' || row === 0;
          glyph = frame ? (row === 0 && part === 'r' ? '-' : glyph) : col === middle ? '|' : ' ';
          ink = dimmed(look.post, 0.25);
        }
        if ((part === 'g' || part === 'c') && done < OPENS) [glyph, ink] = [' ', 0];
        stage.set(left + col, top + row, glyph, ink);
      }
    if (done < 1) {
      person(stage, 'villager', own, (left - 1) * stage.wide, (top + rows - 0.5) * stage.tall, -0.6, { does: 'hammers', small: true }); // prettier-ignore
      return;
    }
    // Whoever sells there looks out over the counter, now to one side and now to the other.
    const looks =
      Math.floor(stage.dice(own + stage.beat(0.35, stage.dice(own, 4)) * 31, 5) * 3) - 1;
    if (plan === NEAR)
      stage.set(left + middle + looks, top + 2, '@', SKIN[own % SKIN.length]!, On.land);
  });
};

/** What a shop will be built of, where it will stand. */
function pile(stage: Stage, left: number, row: number, own: number) {
  for (let i = 0; i < 5; i++)
    stage.set(left + 2 + i, row, i === 0 || i === 4 ? 'o' : '=', dimmed(0xd8b46a, 0.35 + 0.2 * stage.dice(own + i, 6))); // prettier-ignore
}
