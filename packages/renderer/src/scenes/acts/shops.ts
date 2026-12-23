import type { SceneActOf, SceneWare } from '@atlas/shared';
import type { Act } from '../act';
import { person } from '../people';
import { clamp, dimmed, mix, type Ink, type Stage } from '../stage';

/** How long the roof of a shop is and how deep, m, and the counter along its front. */
const LONG = 4.6,
  DEEP = 3.8,
  COUNTER = 1.2;

type Look = { lit: Ink; shaded: Ink; edge: Ink; post: Ink; glyphs: string };
const LOOKS: Readonly<Record<SceneActOf<'shops'>['look'], Look>> = {
  // Thatch in bundles, or tiles in rows.
  bamboo: { lit: 0xf0cc80, shaded: 0xa07a3e, edge: 0xffe4a4, post: 0xe0b870, glyphs: '#%' },
  stone: { lit: 0xf08a58, shaded: 0xa84e30, edge: 0xffc09a, post: 0xe4dccc, glyphs: '==' },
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

/**
 * Small shops that go up one after another, and open: from above a roof with a ridge, and along the
 * street the goods on a counter that comes out from under it.
 */
export const shops: Act<'shops'> = (stage, { spots, look: of, seconds = 0, sells }, time, seed) => {
  const { wide, tall } = stage;
  const look = LOOKS[of];
  const later = Math.max(0, seconds - TAKES) / Math.max(1, spots.length - 1);
  const cols = Math.max(1, Math.round(LONG / wide)),
    roof = Math.max(1, Math.round(DEEP / tall)),
    front = COUNTER > tall * 0.5 ? Math.max(1, Math.round(COUNTER / tall)) : 0;
  spots.forEach((at, n) => {
    const [x, y] = stage.spot(at);
    if (!stage.sees(x, y, LONG)) return;
    const own = seed * 256 + n;
    const [left, top] = [Math.round(x / wide - cols / 2), Math.round(y / tall - (roof + front) / 2)]; // prettier-ignore
    const done = seconds ? clamp((time - n * later) / TAKES) : 1;
    if (done === 0) return pile(stage, left, top + roof - 1, cols, own);
    const ware = WARES[sells[Math.floor(stage.dice(own, 1) * sells.length)]!];
    // A margin keeps it apart from what it stands on.
    for (let row = -1; row <= roof + front; row++)
      for (let col = -1; col <= cols; col++) stage.clear(left + col, top + row);
    for (let row = 0; row < roof; row++)
      for (let col = 0; col < cols; col++) {
        const own2 = own * 64 + row * 9 + col;
        const [edgeX, edgeY] = [col === 0 || col === cols - 1, row === 0 || row === roof - 1];
        // Posts first, then a frame, and the roof is laid from one end to the other.
        if (done < THATCH + (OPENS - THATCH) * (col / cols)) {
          if (edgeX && edgeY) stage.set(left + col, top + row, 'o', look.post);
          else if (done > FRAME && (edgeX || edgeY))
            stage.set(left + col, top + row, edgeX ? '|' : '-', dimmed(look.post, 0.2));
          continue;
        }
        const down = (row + 0.5) / roof;
        // Its ridge runs along it; the light comes from the upper left.
        const ridge = roof > 2 && row === (roof - 1) >> 1;
        const light = clamp((down < 0.5 ? 0.85 : 0.35) - 0.2 * (col / cols) + 0.3 * (stage.dice(own2, 3) - 0.5)); // prettier-ignore
        stage.set(
          left + col,
          top + row,
          ridge ? '=' : look.glyphs[Math.floor(stage.dice(own2, 4) * 1.4)]!,
          ridge || (col === 0 && cols > 2) ? look.edge : mix(look.shaded, look.lit, light),
        );
      }
    for (let row = 0; row < front && done > OPENS; row++)
      for (let col = 0; col < cols; col++) {
        const at = (col + row * 2) % ware[0].length;
        const ink = ware[1][Math.floor(stage.dice(own * 64 + row * 16 + col, 2) * ware[1].length)]!;
        stage.set(left + col, top + roof + row, ware[0][at]!, ink);
      }
    if (done < 1) person(stage, 'villager', own, (left - 1.5) * wide, (top + roof) * tall, -0.6, { does: 'hammers' }); // prettier-ignore
  });
};

/** What a shop will be built of, where it will stand. */
function pile(stage: Stage, left: number, row: number, cols: number, own: number) {
  for (let i = cols > 3 ? 1 : 0; i < cols - (cols > 3 ? 1 : 0); i++)
    stage.set(left + i, row, '=', dimmed(0xd8b46a, 0.35 + 0.2 * stage.dice(own + i, 6)));
}
