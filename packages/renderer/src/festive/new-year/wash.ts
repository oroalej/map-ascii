/**
 * The light that fireworks throw over a whole neighborhood: worked out at a character in every few,
 * and even between them, since each of them reaches most of the screen up close (`Stage.glow` is for
 * what is small).
 */
import type { Ink, Stage } from '../../scenes/stage';

const [ACROSS, DOWN] = [4, 2];
/** A character's light where there is none, all of its own color kept (`Stage.open`), as one number. */
const DARK = 0xff000000 | 0;

export class Wash {
  private cols = 0;
  private rows = 0;
  private sums = new Float32Array(0);
  private any = false;

  open({ cols, rows }: Stage) {
    this.cols = Math.ceil(cols / ACROSS) + 1;
    this.rows = Math.ceil(rows / DOWN) + 1;
    const size = this.cols * this.rows * 3;
    if (this.sums.length === size) this.sums.fill(0);
    else this.sums = new Float32Array(size);
    this.any = false;
  }

  add({ wide, tall }: Stage, x: number, y: number, reach: number, color: Ink, strength: number) {
    const { cols, rows, sums } = this;
    const [w, h] = [ACROSS * wide, DOWN * tall];
    const [r, g, b] = [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
    const left = Math.max(0, Math.floor((x - reach) / w)),
      right = Math.min(cols - 1, Math.ceil((x + reach) / w));
    const top = Math.max(0, Math.floor((y - reach) / h)),
      bottom = Math.min(rows - 1, Math.ceil((y + reach) / h));
    const most = reach * reach;
    for (let row = top; row <= bottom; row++) {
      const dy = (row * h - y) ** 2;
      for (let col = left; col <= right; col++) {
        const off = ((col * w - x) ** 2 + dy) / most;
        if (off >= 1) continue;
        const share = strength * (1 - off) ** 2;
        const i = (row * cols + col) * 3;
        sums[i]! += r * share;
        sums[i + 1]! += g * share;
        sums[i + 2]! += b * share;
        this.any = true;
      }
    }
  }

  /** Lays it on the stage; `most` is as bright as it gets, however much goes off at once. */
  lay({ cols, rows, light }: Stage, most: number) {
    if (!this.any) return;
    const { sums } = this;
    const line = this.cols * 3;
    // Most characters have no light yet: those are written in one go, which is several times faster.
    const all = new Int32Array(light.buffer);
    for (let i = 0; i < sums.length; i++) if (sums[i]) sums[i] = most * (1 - Math.exp(-sums[i]!));
    const now = new Float64Array(line);
    for (let row = 0; row < rows; row++) {
      const above = Math.floor(row / DOWN) * line;
      const v = (row % DOWN) / DOWN;
      for (let i = 0; i < line; i++) now[i] = sums[above + i]! * (1 - v) + sums[above + line + i]! * v; // prettier-ignore
      for (let col = 0, at = 0; col < cols; at += 3) {
        const to = Math.min(cols, col + ACROSS);
        let r = now[at]!;
        let g = now[at + 1]!;
        let b = now[at + 2]!;
        const dr = (now[at + 3]! - r) / ACROSS;
        const dg = (now[at + 4]! - g) / ACROSS;
        const db = (now[at + 5]! - b) / ACROSS;
        if (!r && !dr && !g && !dg && !b && !db) {
          col = to;
          continue;
        }
        for (let i = row * cols + col; col < to; col++, i++) {
          if (all[i] === DARK) all[i] = DARK | (b << 16) | (g << 8) | r;
          else {
            light[i * 4] = light[i * 4]! + r;
            light[i * 4 + 1] = light[i * 4 + 1]! + g;
            light[i * 4 + 2] = light[i * 4 + 2]! + b;
          }
          r += dr;
          g += dg;
          b += db;
        }
      }
    }
  }
}
