/**
 * What a fire is put together in before it is drawn: one character to a place, so that flames, smoke
 * and water never lie over each other in one box. Places are characters from the middle of the house.
 */
import { between } from '../touch/ink';
import type { Meters } from '../life/sky';
import type { Calm } from '../rise/calm';
import type { Pen } from '../touch/touches';

/** So much of the way from one color to another, 0xRRGGBB. */
export const mixed = (from: number, to: number, share: number) =>
  [16, 8, 0].reduce(
    (all, by) => all * 256 + Math.round(between([(from >> by) & 255, (to >> by) & 255], share)),
    0,
  );

/** Which of two goes over the other. `pall`: the smoke over the far side of the house, flames and all. */
export const Over = { ash: 0, ember: 1, smoke: 2, flame: 3, pall: 4, steam: 5, water: 6, spark: 7 } as const; // prettier-ignore

export type Mark = {
  col: number;
  row: number;
  glyph: string;
  color: number;
  glows: boolean;
  /** One of `Over`, and up to 1 more of what lies over others of its kind. */
  over: number;
};

export class Cells {
  private marks = new Map<number, Mark>();
  /** How many characters its middle is from that of what it is `beside`. */
  private off: readonly [cols: number, rows: number] = [0, 0];
  /** `sees`: whether a place is on the screen, with a little to spare. */
  constructor(
    readonly wide: number,
    readonly tall: number,
    readonly sees: (col: number, row: number) => boolean = () => true,
  ) {}

  /** Puts a character there, `glows` if it shines by itself in the dark, unless something lies over it. */
  set(here: number, there: number, glyph: string, color: number, over: number, glows = false) {
    if (!this.sees(here, there)) return;
    const [col, row] = [here + this.off[0], there + this.off[1]];
    const key = (row + 4096) * 8192 + col + 4096;
    if ((this.marks.get(key)?.over ?? -1) > over) return;
    this.marks.set(key, { col, row, glyph, color, glows, over });
  }
  at(col: number, row: number): Readonly<Mark> | undefined {
    const [cols, rows] = this.off;
    return this.marks.get((row + rows + 4096) * 8192 + col + cols + 4096);
  }
  /**
   * The same characters for one of the houses, counted from its middle, so many m east and south, and
   * covering less ground each where it is seen so many times larger.
   */
  beside([east, south]: Meters, larger = 1): Cells {
    const off = [Math.round(east / this.wide), Math.round(south / this.tall)] as const;
    const sees = (col: number, row: number) => this.sees(col + off[0], row + off[1]);
    const [wide, tall] = [this.wide / larger, this.tall / larger];
    return Object.assign(new Cells(wide, tall, sees), { marks: this.marks, off });
  }
  get size() {
    return this.marks.size;
  }
  /** `calm` keeps it from flashing, at Life's `time`, s, together with what was drawn `under` it. */
  draw({ mark, night }: Pick<Pen, 'mark' | 'night'>, calm?: Calm<Mark>, time = 0, under?: Cells) {
    calm?.next(this.wide);
    const show = (put: Mark, key: number) => {
      const kept = calm ? calm.keep(key, put, time, night) : put;
      if (!kept || kept.glyph === ' ' || kept === under?.marks.get(key)) return;
      const { col, row, glyph, color, glows } = kept;
      mark(glyph, col, row, color, glows);
    };
    this.marks.forEach(show);
    under?.marks.forEach((put, key) => this.marks.has(key) || show(put, key));
  }
}
