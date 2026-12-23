/**
 * What plays on the map in another year (SPEC.md §7): the scene of the story that is open, and while
 * there is none, the everyday life of the year. Each has a clock of its own, which runs only while
 * it is drawn.
 */
import type { HistoryLife, HistoryScene } from '@atlas/shared';

/** A scene goes on where it was after frames that took longer than this, ms, or a hidden tab. */
const STEP_MS = 250;

/** How long it has played, s, and when that was last told, ms. */
type Part = { of: HistoryScene; time: number; at?: number };
/** What to draw, and the second of it; and whether it is everyday life, which stays in the background. */
export type Playing = { of: HistoryScene; time: number; everyday: boolean };

export class Playbill {
  private scene: Part | undefined;
  private life: Part | undefined;

  /** The story that is open, if any. */
  get story(): HistoryScene | undefined {
    return this.scene?.of;
  }
  /** From its start, or as it was when it is the one that plays already: then nothing changes. */
  open(of: HistoryScene | undefined): boolean {
    if (of === this.scene?.of) return false;
    this.scene = of && { of, time: 0 };
    return true;
  }
  /** What goes on in the year that the map shows. */
  live(of: HistoryLife | undefined): boolean {
    if (of === this.life?.of) return false;
    this.life = of && { of, time: 0 };
    return true;
  }
  get empty() {
    return !this.scene && !this.life;
  }

  /** What plays, for a frame that draws it `now`; a `still` one shows the second that is best. */
  frame(now: number, still: boolean): Playing | undefined {
    const part = this.scene ?? this.life;
    if (!part) return undefined;
    if (part.at !== undefined) part.time += Math.min(STEP_MS, now - part.at) / 1000;
    part.at = now;
    return { of: part.of, time: still ? part.of.still : part.time, everyday: !this.scene };
  }
  /** What the last frame drew; none if it has not begun. */
  get shown(): Playing | undefined {
    const part = this.scene ?? this.life;
    if (part?.at === undefined) return undefined;
    return { of: part.of, time: part.time, everyday: !this.scene };
  }
}
