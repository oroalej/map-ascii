/**
 * The light that fireworks throw over a whole neighborhood: worked out at a character in every few,
 * and even between them, since each of them reaches most of the screen up close (`Stage.glow` is for
 * what is small).
 */
import { BURST } from '../../life/light-sources';
import type { Ink, Stage } from '../../scenes/stage';

const [ACROSS, DOWN] = [4, 2];
/** How little of its light is right under it, so that its rays stand out from the ground. */
const UNDER = 0.12;

/** What a stage opens on: no light, and all of its own color (`Stage.open`). */
const FULL = 0xff000000 | 0;
/** How often a second it is worked out: light that swells and fades needs no more. */
const RATE = 6;
/** However much goes off, the light on the ground stays this far under full, 0-255. */
const MOST = 150;
/** What is known at each: red, green, blue, and how dark it is behind a burst. */
const PARTS = 4;

export type Light = {
  x: number;
  y: number;
  /** How far its sparks are, m, and how far it reaches. */
  radius: number;
  reach: number;
  color: Ink;
  strength: number;
  /** How dark the map is where its sparks are, 0-1. */
  shade: number;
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
      this.spread(stage, 1 - dim, lights.length > 0);
    }
    // Each of them is high over everybody, whose shadows are short and move as it falls.
    for (const { x, y, reach, strength } of lights)
      if (strength > 0) stage.lamps.push({ x, y, reach, ...BURST, strength: (MOST / 255) * (1 - Math.exp(-strength)) }); // prettier-ignore
    const { layer } = this;
    const { marks } = stage;
    const all = new Int32Array(light.buffer);
    for (let i = 0; i < all.length; i++) {
      const mine = layer[i]!;
      if (all[i] === FULL) all[i] = mine;
      else {
        const at = i * 4;
        light[at] = light[at]! + (mine & 255);
        light[at + 1] = light[at + 1]! + ((mine >> 8) & 255);
        light[at + 2] = light[at + 2]! + ((mine >> 16) & 255);
        light[at + 3] = light[at + 3]! * ((mine >>> 24) / 255);
      }
      // What others have put there goes dark with the map, lamps too.
      const left = (mine >>> 24) / 255;
      const at = i * 4;
      if (left > 0.4 || !marks[at + 3]) continue;
      for (let n = 0; n < 3; n++) marks[at + n] = marks[at + n]! * (0.25 + left);
    }
  }

  private open({ cols, rows }: Stage) {
    this.cols = Math.ceil(cols / ACROSS) + 1;
    this.rows = Math.ceil(rows / DOWN) + 1;
    const size = this.cols * this.rows * PARTS;
    if (this.sums.length === size) this.sums.fill(0);
    else this.sums = new Float32Array(size);
    if (this.layer.length !== cols * rows) this.layer = new Int32Array(cols * rows);
  }

  private add({ wide, tall }: Stage, { x, y, radius, reach, color, strength, shade }: Light) {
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
        const past = (off * most) / (radius * radius);
        const within = Math.min(1, past);
        const share = strength * (1 - off) ** 2 * (UNDER + (1 - UNDER) * within);
        const i = (row * cols + col) * PARTS;
        sums[i]! += r * share;
        sums[i + 1]! += g * share;
        sums[i + 2]! += b * share;
        // It ends softly just past its last sparks.
        if (shade && past < 1.3)
          sums[i + 3] = Math.max(sums[i + 3]!, shade * Math.min(1, (1.3 - past) / 0.4));
      }
    }
  }

  /** Works out each character's from the few it is known at. */
  private spread({ cols, rows }: Stage, bright: number, any: boolean) {
    const { sums, layer } = this;
    layer.fill(Math.round(255 * bright) << 24);
    if (!any) return;
    const line = this.cols * PARTS;
    for (let i = 0; i < sums.length; i++) if (sums[i] && i % PARTS < 3) sums[i] = MOST * (1 - Math.exp(-sums[i]!)); // prettier-ignore
    const now = new Float64Array(line);
    for (let row = 0; row < rows; row++) {
      const above = Math.floor(row / DOWN) * line;
      const v = (row % DOWN) / DOWN;
      for (let i = 0; i < line; i++) now[i] = sums[above + i]! * (1 - v) + sums[above + line + i]! * v; // prettier-ignore
      for (let col = 0, at = 0; col < cols; at += PARTS) {
        const to = Math.min(cols, col + ACROSS);
        let r = now[at]!;
        let g = now[at + 1]!;
        let b = now[at + 2]!;
        let shade = now[at + 3]!;
        const dr = (now[at + 4]! - r) / ACROSS;
        const dg = (now[at + 5]! - g) / ACROSS;
        const db = (now[at + 6]! - b) / ACROSS;
        const ds = (now[at + 7]! - shade) / ACROSS;
        if (!r && !dr && !g && !dg && !b && !db && !shade && !ds) {
          col = to;
          continue;
        }
        for (let i = row * cols + col; col < to; col++, i++) {
          layer[i] = (Math.round(255 * bright * (1 - shade)) << 24) | (b << 16) | (g << 8) | r;
          r += dr;
          g += dg;
          b += db;
          shade += ds;
        }
      }
    }
  }
}
