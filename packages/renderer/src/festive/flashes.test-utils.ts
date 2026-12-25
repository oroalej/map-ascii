import type { Stage } from '../scenes/stage';
import { On } from '../scenes/stage';
import { LETTERS } from '../shaders/ascii';

/** What each byte of a color adds to how bright it is to the eye, 0-1. */
const LINEAR = Float32Array.from({ length: 256 }, (_, byte) => {
  const part = byte / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
});
const luminance = (r: number, g: number, b: number) =>
  0.2126 * LINEAR[Math.min(255, r)]! + 0.7152 * LINEAR[Math.min(255, g)]! + 0.0722 * LINEAR[Math.min(255, b)]!; // prettier-ignore
const BLANK = LETTERS.indexOf(' ') + 1;
/** How bright the ground's own characters are that light falls on, 0-255. */
const GROUND = 150;
/** As WCAG 2.3.1 has it, a flash is up by a tenth of all there is, and down again before the next. */
const RISE = 0.1;

/**
 * Counts how often each place of a stage gets brighter, with the light on the ground and whatever
 * stands there: `look` at one picture after another, `times` they had more than two rises in a second.
 */
export class Flashes {
  private readonly edges: Float32Array;
  private readonly up: Uint8Array;
  /** When the last two began at each place, s. */
  private readonly last: Float64Array;
  readonly found: { col: number; row: number; time: number; glyph: number }[] = [];
  /** How many rises there were at all. */
  rises = 0;

  constructor(
    private readonly size: number,
    private readonly marks = true,
  ) {
    this.edges = new Float32Array(size).fill(NaN);
    this.up = new Uint8Array(size);
    this.last = new Float64Array(size * 2).fill(-Infinity);
  }

  look({ light, marks, rules, cols }: Stage, time: number) {
    for (let i = 0; i < this.size; i++) {
      const at = i * 4;
      const own = light[at + 3]! / 255;
      const glyph = marks[at + 3]!;
      let bright: number;
      if (glyph && this.marks) {
        const share = rules[i]! & On.lit ? 1 : own;
        bright = glyph === BLANK ? 0 : luminance(Math.round(marks[at]! * share), Math.round(marks[at + 1]! * share), Math.round(marks[at + 2]! * share)); // prettier-ignore
      } else {
        const left = Math.round(GROUND * own);
        bright = luminance(left + light[at]!, left + light[at + 1]!, left + light[at + 2]!);
      }
      const edge = this.edges[i]!;
      if (Number.isNaN(edge)) this.edges[i] = bright;
      else if (this.up[i]) {
        if (bright > edge) this.edges[i] = bright;
        else if (bright < edge - RISE) [this.up[i], this.edges[i]] = [0, bright];
      } else if (bright < edge) this.edges[i] = bright;
      else if (bright > edge + RISE) {
        [this.up[i], this.edges[i]] = [1, bright];
        this.rises++;
        if (time - this.last[i * 2]! <= 1) this.found.push({ col: i % cols, row: Math.floor(i / cols), time, glyph }); // prettier-ignore
        this.last[i * 2] = this.last[i * 2 + 1]!;
        this.last[i * 2 + 1] = time;
      }
    }
  }
}
