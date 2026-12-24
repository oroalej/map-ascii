/**
 * What a fire is put together in before it is drawn: one character to a place, so that flames, smoke
 * and water never lie over each other in one box. Places are characters from the middle of the house.
 */
import type { Pen } from '../touch/touches';

/** Which of two goes over the other. */
export const Over = { ash: 0, ember: 1, smoke: 2, flame: 3, steam: 4, water: 5, spark: 6 } as const;
export type Over = (typeof Over)[keyof typeof Over];

type Mark = { col: number; row: number; glyph: string; color: number; glows: boolean; over: Over };

export class Cells {
  private readonly marks = new Map<number, Mark>();
  /** `within`: whether a place is on the screen, with a little to spare. */
  constructor(
    readonly wide: number,
    readonly tall: number,
    private readonly within: (col: number, row: number) => boolean = () => true,
  ) {}

  /** Puts a character there, `glows` if it shines by itself in the dark, unless something lies over it. */
  set(col: number, row: number, glyph: string, color: number, over: Over, glows = false) {
    if (!this.within(col, row)) return;
    const key = (row + 4096) * 8192 + col + 4096;
    const there = this.marks.get(key);
    if (there && there.over > over) return;
    this.marks.set(key, { col, row, glyph, color, glows, over });
  }
  at(col: number, row: number): Readonly<Mark> | undefined {
    return this.marks.get((row + 4096) * 8192 + col + 4096);
  }
  get size() {
    return this.marks.size;
  }
  draw({ mark }: Pick<Pen, 'mark'>) {
    for (const { col, row, glyph, color, glows } of this.marks.values())
      if (glyph !== ' ') mark(glyph, col, row, color, glows);
  }
}
