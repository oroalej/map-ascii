/**
 * The river as the dark mirror of all the lights on it. The map's own water is hushed while the
 * procession is on it, so that what floats there stands apart; whatever shines adds its light, and
 * where there is any the ripples catch it: broken strokes of it that come and go.
 */
import { mix, NUMBERS, type Ink, type Stage } from '../../scenes/stage';
import type { Course } from './course';
import { AFLOAT, EMBER, FLAME, floating, isHigh, WARM } from './glim';

/** The few ripples that are left of the water where it is dark, by day and by night. */
const DAY: Ink = 0x1a3f70,
  NIGHT: Ink = 0x142a4a;
/** How much light there is where a ripple is as bright as it gets. */
const FULL = 1.1;
/** From high up a character is broader than a light, and the river is one ribbon of them. */
const RIBBON = 2.2;

const [NONE, STROKE, RIPPLE, BRIGHT] = [...' -~='].map((glyph) => NUMBERS[glyph.charCodeAt(0)]!) as [number, number, number, number]; // prettier-ignore

export class Mirror {
  /** How much light falls on each character of the stage, and which of them are the river's. */
  private light = new Float32Array(0);
  private wet = new Uint8Array(0);
  private cells: number[] = [];
  /** What each of those has of its own. */
  private own: number[] = [];
  private stage!: Stage;
  private steady = new Float32Array(0);
  private kept = '';
  /** From where they were found: they stay the river's while the map holds still. */
  private from = '';

  open(stage: Stage, course: Course) {
    const size = stage.cols * stage.rows;
    const here = course.at(0);
    const from = [stage.cols, stage.rows, stage.wide, here.x, here.y].join();
    this.stage = stage;
    if (from === this.from) {
      for (const at of this.cells) this.light[at] = 0;
      return;
    }
    this.from = from;
    if (this.light.length !== size) {
      this.light = new Float32Array(size);
      this.wet = new Uint8Array(size);
    } else for (const at of this.cells) this.light[at] = this.wet[at] = 0;
    this.cells = [];
    this.own = [];
    const { cols, rows, wide, tall } = stage;
    course.eachPart(({ ax, ay, dx, dy, long, halfA, halfB }) => {
      const half = Math.max(halfA, halfB);
      const [left, right] = [Math.min(ax, ax + dx * long) - half, Math.max(ax, ax + dx * long) + half]; // prettier-ignore
      const [top, bottom] = [Math.min(ay, ay + dy * long) - half, Math.max(ay, ay + dy * long) + half]; // prettier-ignore
      const [c0, c1] = [Math.max(0, Math.floor(left / wide)), Math.min(cols - 1, Math.floor(right / wide))]; // prettier-ignore
      const [r0, r1] = [Math.max(0, Math.floor(top / tall)), Math.min(rows - 1, Math.floor(bottom / tall))]; // prettier-ignore
      for (let row = r0; row <= r1; row++)
        for (let col = c0; col <= c1; col++) {
          const at = row * cols + col;
          if (this.wet[at]) continue;
          const px = (col + 0.5) * wide - ax;
          const py = (row + 0.5) * tall - ay;
          const gone = px * dx + py * dy;
          // Its parts lap over each other at a bend.
          if (gone < -4 || gone > long + 4) continue;
          if (Math.abs(py * dx - px * dy) > halfA + ((halfB - halfA) * gone) / long) continue;
          this.wet[at] = 1;
          this.cells.push(at);
          this.own.push(0.2 * stage.grain(col, row, 72));
        }
    });
  }

  /** Light that stays: it is worked out again only as `key` or the view changes, first of all. */
  keep(key: string, shed: () => void) {
    const now = `${this.from}/${key}`;
    if (now === this.kept) {
      this.light.set(this.steady);
      return;
    }
    this.kept = now;
    shed();
    this.steady = this.light.slice();
  }

  /** Light on the water round a place, `long` m along `angle` and `broad` m across that. */
  shine(x: number, y: number, long: number, strength: number, broad = long, angle = 0) {
    const { stage, light, wet } = this;
    const reach = Math.max(long, broad);
    if (strength <= 0 || !stage.sees(x, y, reach)) return;
    const { cols, rows, wide, tall } = stage;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [c0, c1] = [Math.max(0, Math.floor((x - reach) / wide)), Math.min(cols - 1, Math.floor((x + reach) / wide))]; // prettier-ignore
    const [r0, r1] = [Math.max(0, Math.floor((y - reach) / tall)), Math.min(rows - 1, Math.floor((y + reach) / tall))]; // prettier-ignore
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const at = row * cols + col;
        if (!wet[at]) continue;
        const dx = (col + 0.5) * wide - x;
        const dy = (row + 0.5) * tall - y;
        const u = (dx * cos + dy * sin) / long;
        const v = (dy * cos - dx * sin) / broad;
        const out = u * u + v * v;
        if (out < 1) light[at] = light[at]! + strength * (1 - out) ** 2;
      }
  }

  /** What the ripples make of it all. */
  draw(night: number) {
    const { stage, light } = this;
    const { cols, marks, rules } = stage;
    const dark = mix(DAY, NIGHT, night);
    const [high, on] = [isHigh(stage), floating(stage)];
    // From high up they stay: a character that changes takes a moment to come up again, and the
    // ribbon would be gone half of the time.
    const turn = high ? 0 : stage.beat(1.5);
    const full = FULL / (high ? RIBBON : 1);
    const least = high ? 0.8 : 0.16;
    // Strokes a few characters long that change a row at a time: so flat water breaks up a light.
    let [of, stroke] = [-1, 0];
    const { cells, own } = this;
    // The first of the picture and as many as all the rest, so they are put there without a detour.
    const put = (at: number, glyph: number, ink: Ink, rule: number) => {
      marks[at * 4] = ink >> 16;
      marks[at * 4 + 1] = (ink >> 8) & 255;
      marks[at * 4 + 2] = ink & 255;
      marks[at * 4 + 3] = glyph;
      rules[at] = rule;
    };
    for (let i = 0; i < cells.length; i++) {
      const at = cells[i]!;
      const row = Math.floor(at / cols);
      const col = at - row * cols;
      const lit = light[at]! / full;
      const long = row * 8192 + ((col + row * 2) >> 2);
      if (long !== of) stroke = 0.8 * stage.grain((col + row * 2) >> 2, row, 71 + ((turn + row * 3) >> 2)); // prettier-ignore
      of = long;
      const grain = stroke + own[i]!;
      if (lit < 0.06) {
        put(at, grain < 0.12 ? RIPPLE : grain < 0.17 ? STROKE : NONE, dark, AFLOAT);
        continue;
      }
      const share = Math.min(1, lit);
      if (grain > least + 0.62 * share) put(at, NONE, 0, AFLOAT);
      else put(at, share > 0.34 ? (high ? BRIGHT : RIPPLE) : STROKE, share < 0.5 ? mix(EMBER, WARM, share * 2) : mix(WARM, FLAME, share - 0.5), on); // prettier-ignore
    }
  }
}
