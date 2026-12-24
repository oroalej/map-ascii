/**
 * The light that fireworks throw over a whole neighborhood: worked out at a character in every few,
 * and even between them, since each of them reaches most of the screen up close (`Stage.glow` is for
 * what is small).
 */
import type { Ink, Stage } from '../../scenes/stage';

const [ACROSS, DOWN] = [4, 2];
/** Under what goes off right over it the ground stays this dark, so that sparks stand out from it. */
const SHADE = 0.3;

/** What a stage opens on: no light, and all of its own color (`Stage.open`). */
const FULL = 0xff000000 | 0;
/** How often a second it is worked out: light that swells and fades needs no more. */
const RATE = 6;
/** However much goes off, the light on the ground stays this far under full, 0-255. */
const MOST = 170;

export type Light = {
  x: number;
  y: number;
  /** How far its sparks are, m, and how far it reaches. */
  radius: number;
  reach: number;
  color: Ink;
  strength: number;
};

export class Wash {
  private cols = 0;
  private rows = 0;
  private sums = new Float32Array(0);
  /** What it comes to at each character, as `Stage.light` has it, and for which view and moment. */
  private layer = new Int32Array(0);
  private made = '';

  /**
   * Lays light on the stage, and the whole map darker by `dim`: eyes that look into fireworks see
   * less of the ground. Before anything that shines by itself.
   */
  lay(stage: Stage, dim: number, lights: readonly Light[]) {
    const { cols, rows, wide, corner, time, light } = stage;
    const now = [cols, rows, wide, ...corner, Math.floor(time * RATE)].join();
    if (now !== this.made) {
      this.made = now;
      this.open(stage);
      for (const one of lights) this.add(stage, one);
      this.spread(stage, Math.round(255 * (1 - dim)) << 24, lights.length > 0);
    }
    const { layer } = this;
    const all = new Int32Array(light.buffer);
    for (let i = 0; i < all.length; i++) {
      const mine = layer[i]!;
      if (all[i] === FULL) all[i] = mine;
      else {
        const at = i * 4;
        light[at] = light[at]! + (mine & 255);
        light[at + 1] = light[at + 1]! + ((mine >> 8) & 255);
        light[at + 2] = light[at + 2]! + ((mine >> 16) & 255);
        light[at + 3] = light[at + 3]! * (1 - dim);
      }
    }
  }

  private open({ cols, rows }: Stage) {
    this.cols = Math.ceil(cols / ACROSS) + 1;
    this.rows = Math.ceil(rows / DOWN) + 1;
    const size = this.cols * this.rows * 3;
    if (this.sums.length === size) this.sums.fill(0);
    else this.sums = new Float32Array(size);
    if (this.layer.length !== cols * rows) this.layer = new Int32Array(cols * rows);
  }

  private add({ wide, tall }: Stage, { x, y, radius, reach, color, strength }: Light) {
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
        const within = Math.min(1, (off * most) / (radius * radius));
        const share = strength * (1 - off) ** 2 * (SHADE + (1 - SHADE) * within);
        const i = (row * cols + col) * 3;
        sums[i]! += r * share;
        sums[i + 1]! += g * share;
        sums[i + 2]! += b * share;
      }
    }
  }

  /** Works out each character's from the few it is known at. */
  private spread({ cols, rows }: Stage, dark: number, any: boolean) {
    const { sums, layer } = this;
    layer.fill(dark);
    if (!any) return;
    const line = this.cols * 3;
    for (let i = 0; i < sums.length; i++) if (sums[i]) sums[i] = MOST * (1 - Math.exp(-sums[i]!));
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
          layer[i] = dark | (b << 16) | (g << 8) | r;
          r += dr;
          g += dg;
          b += db;
        }
      }
    }
  }
}
