/** How often places get brighter, for tests: none may do so more than twice in a second (WCAG 2.3.1). */
import { localMetricProjection } from '@atlas/shared';
import { luminance } from '../fire/testing';
import type { LiveTouch, Pen } from '../touch/touches';
import { Together } from './calm';

export type Seen = { glyph: string; col: number; row: number; color: number; glows: boolean };
type Look = { wide: number; tall: number; night?: number; time?: number };
/**
 * What touches draw, in characters that cover so much ground, counted from the first one's place or
 * `from` another one. `together` keeps those that billow calm from one frame to the next, as the map does.
 */
export function drawnBy(
  touches: readonly LiveTouch[],
  { wide, tall, night = 0, time = 0 }: Look,
  { from = touches[0]?.at, together = new Together() }: { from?: LiveTouch['at'] | undefined; together?: Together } = {}, // prettier-ignore
): Seen[] {
  const seen: Seen[] = [];
  for (const { draw, age, at, calm } of touches) {
    const [east, north] = localMetricProjection([...from!]).to([...at]);
    const mark: Pen['mark'] = (glyph, across, down, color, glows = false) => {
      const [col, row] = [Math.round(across + east / wide), Math.round(down - north / tall)];
      if (calm) together.put(col, row, glyph, color, glows);
      else seen.push({ glyph, col, row, color, glows });
    };
    draw?.({ age, wide, tall, night, mark } as unknown as Pen);
  }
  together.show(wide, time, night, (spot) => seen.push(spot));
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
