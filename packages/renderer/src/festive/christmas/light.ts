/** The light of many small lamps, and the colors that run through them. */
import type { Ink, Stage } from '../../scenes/stage';

/**
 * What a lamp that shines so far, in halves of a m, adds to the characters round it: three numbers for
 * each, how far on and down it is and how much it gets.
 */
let kernels: (Float32Array | undefined)[] = [];
let scale = 0;
function kernelOf({ wide, tall }: Stage, halves: number): Float32Array {
  if (scale !== wide) kernels = [];
  scale = wide;
  let kernel = kernels[halves];
  if (!kernel) {
    const reach = halves / 2;
    const out: number[] = [];
    const [cols, rows] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
    for (let row = -rows; row <= rows; row++)
      for (let col = -cols; col <= cols; col++) {
        const off = Math.hypot(col * wide, row * tall) / reach;
        if (off < 1) out.push(col, row, (1 - off * off) ** 2);
      }
    kernels[halves] = kernel = Float32Array.from(out);
  }
  return kernel;
}
/** `Stage.glow` for hundreds of them at once: from the middle of a character, and worked out only once. */
export function shine(
  stage: Stage,
  x: number,
  y: number,
  reach: number,
  color: Ink,
  strength: number,
) {
  const { cols, rows, light } = stage;
  const kernel = kernelOf(stage, Math.max(1, Math.round(reach * 2)));
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const r = (color >> 16) * strength,
    g = ((color >> 8) & 255) * strength,
    b = (color & 255) * strength;
  for (let k = 0; k < kernel.length; k += 3) {
    const c = col + kernel[k]!,
      l = row + kernel[k + 1]!,
      share = kernel[k + 2]!;
    if (c < 0 || l < 0 || c >= cols || l >= rows) continue;
    const i = (l * cols + c) * 4;
    light[i] = light[i]! + r * share;
    light[i + 1] = light[i + 1]! + g * share;
    light[i + 2] = light[i + 2]! + b * share;
    light[i + 3] = light[i + 3]! + (255 - light[i + 3]!) * share * 0.8;
  }
}

export const RED: Ink = 0xff4030,
  GREEN: Ink = 0x35e060,
  GOLD: Ink = 0xffcf3a,
  WHITE: Ink = 0xfff4d6,
  WARM: Ink = 0xffc56a;
