import { dueAt } from '@atlas/shared';
import type { FestiveSound } from './types';

/** A season's bell: it rings at its set times only, once at each, also while the clock stands still. */
export class Toll {
  private due: number | undefined;
  private from = 0;
  private rung = 0;

  /** `strokes`: s into the ringing at which it is struck. */
  constructor(private readonly strokes: readonly number[]) {}

  /** Tells it the clock even while nobody can hear it, so that the same time rings again another day. */
  watch(times: readonly number[] | undefined, minutes: number) {
    if (!times || dueAt(times, minutes) !== this.due) this.due = undefined;
  }

  /** Its last stroke `time` s into the scene, while one is due by the city's clock. */
  step(
    times: readonly number[] | undefined,
    minutes: number,
    time: number,
  ): Required<Pick<FestiveSound, 'id' | 'age'>> | undefined {
    const due = times && dueAt(times, minutes);
    if (due !== undefined && due !== this.due) {
      this.from = time;
      this.rung++;
    }
    this.due = due;
    if (due === undefined) return undefined;
    const since = time - this.from;
    const struck = this.strokes.filter((at) => at <= since).length;
    if (!struck) return undefined;
    return {
      id: this.rung * this.strokes.length + struck,
      age: since - this.strokes[struck - 1]!,
    };
  }
}
