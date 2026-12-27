/** The light of many small lamps, and the colors that run through them. */
import { groundLight, seenOf, SOURCES } from '../../life/light-sources';
import type { Ink, Stage } from '../../scenes/stage';

/**
 * What a lamp that shines so far, in halves of a m, adds to the characters round it: for each how far on
 * from its own that is in `Stage.light`, and how much of it gets there; and how many it reaches across
 * and down.
 */
type Kernel = { on: Int32Array; share: Float32Array; across: number; down: number };
let kernels: (Kernel | undefined)[] = [];
let scale = 0,
  width = 0;
function kernelOf({ wide, tall, cols }: Stage, halves: number): Kernel {
  if (scale !== wide || width !== cols) kernels = [];
  scale = wide;
  width = cols;
  let kernel = kernels[halves];
  if (!kernel) {
    const reach = halves / 2;
    const on: number[] = [],
      share: number[] = [];
    const [across, down] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
    for (let row = -down; row <= down; row++)
      for (let col = -across; col <= across; col++) {
        const off = Math.hypot(col * wide, row * tall) / reach;
        if (off >= 1) continue;
        on.push((row * cols + col) * 4);
        share.push((1 - off * off) ** 2);
      }
    kernels[halves] = kernel = { on: Int32Array.from(on), share: Float32Array.from(share), across, down }; // prettier-ignore
  }
  return kernel;
}
const under = (name: 'parol' | 'star' | 'held' | 'string') => seenOf(groundLight(SOURCES[name], 0));
/** How bright the ground looks right under each, 0-1: they are there to be seen, and light little. */
export const GLIMMERS = { parol: under('parol'), star: under('star'), held: under('held'), string: under('string') }; // prettier-ignore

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
  const { on, share, across, down } = kernelOf(stage, Math.max(1, Math.round(reach * 2)));
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  if (col < -across || row < -down || col >= cols + across || row >= rows + down) return;
  // Whatever goes over an edge of the stage is told apart one by one.
  const inside = col >= across && row >= down && col < cols - across && row < rows - down;
  const own = (row * cols + col) * 4;
  const r = (color >> 16) * strength,
    g = ((color >> 8) & 255) * strength,
    b = (color & 255) * strength;
  for (let k = 0; k < on.length; k++) {
    const i = own + on[k]!;
    if (!inside) {
      if (i < 0 || i >= light.length) continue;
      if (Math.abs(((i >> 2) % cols) - col) > across) continue;
    }
    const part = share[k]!;
    light[i] = light[i]! + r * part;
    light[i + 1] = light[i + 1]! + g * part;
    light[i + 2] = light[i + 2]! + b * part;
    light[i + 3] = light[i + 3]! + (255 - light[i + 3]!) * part * 0.8;
  }
}

export const RED: Ink = 0xff4030,
  GREEN: Ink = 0x35e060,
  GOLD: Ink = 0xffcf3a,
  WHITE: Ink = 0xfff4d6,
  WARM: Ink = 0xffc56a;
