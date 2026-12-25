/** How often places get brighter, for tests: none may do so more than twice in a second (WCAG 2.3.1). */
import type { LiveTouch, Pen } from '../touch/touches';

/** How bright a color is to the eye, 0-1. */
const luminance = (color: number) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const part = ((color >> (16 - 8 * i)) & 255) / 255;
    return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);

export type Seen = { glyph: string; col: number; row: number; color: number; glows: boolean };
/** What touches draw, each counted from its own place, m, in characters that cover so much ground. */
export function drawnBy(
  touches: readonly LiveTouch[],
  { wide, tall, night = 0 }: { wide: number; tall: number; night?: number },
): Seen[] {
  const seen: Seen[] = [];
  const mark: Pen['mark'] = (glyph, col, row, color, glows = false) =>
    seen.push({ glyph, col, row, color, glows });
  for (const { draw, age } of touches) draw?.({ age, wide, tall, night, mark } as unknown as Pen);
  return seen;
}

/** Counts what is put on `see` frame after frame: `worst` is how often one place got brighter within a second. */
export class Flashes {
  private readonly places = new Map<string, { up: boolean; edge: number; ups: number[] }>();
  worst = 0;
  see(marks: readonly Seen[], time: number, night = 0) {
    const bright = new Map(marks.map(({ col, row, color, glows }) => [`${Math.round(col)} ${Math.round(row)}`, luminance(color) * (night && !glows ? 0.5 : 1)])); // prettier-ignore
    for (const at of bright.keys())
      if (!this.places.has(at)) this.places.set(at, { up: false, edge: 0.05, ups: [] });
    for (const [at, was] of this.places) {
      const now = bright.get(at) ?? 0.05;
      if (was.up ? now < was.edge - 0.1 : now <= was.edge + 0.1) {
        was.edge = was.up ? now : Math.min(was.edge, now);
        was.up = false;
      } else if (was.up) was.edge = Math.max(was.edge, now);
      else {
        const ups = [...was.ups.filter((up) => time - up < 1), time];
        this.places.set(at, { up: true, edge: now, ups });
        this.worst = Math.max(this.worst, ups.length);
      }
    }
  }
}
