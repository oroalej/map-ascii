import type { Surroundings } from '@atlas/renderer';
import { numberOf, strokesOf } from '@atlas/shared';
import { SHOT_GAIN, type Level } from './mix';
import type { Site } from './grounds';
import { across } from './travel';
import { ramp } from './view';

/** A stroke this late is dropped: the map went unwatched while the bell rang. */
const LATE_MS = 500;
/** Bells are heard from this zoom. */
const FROM_ZOOM = 14.5;

/** Every church's bell is cast to a note of its own: semitones over or under the one we make. */
const CASTS = [0, -3, 2, -5, 4, -1];
/** How fast the bell of this church is played, for its note. */
export const castOf = (id: string) => 2 ** (CASTS[numberOf(id) % CASTS.length]! / 12);

/** A stroke as it is heard, and `who`se bell it is. */
type Ring = Level & { delay: number; rate: number; who: number };
type Stroke = { at: number; tower: Site };

/** So many churches are heard at once: the loudest. */
const AT_ONCE = 4;
/**
 * The strokes of the churches' bells, by the clock alone (a clicked one is taps.ts's). They all begin
 * at their time, and the farther ones are heard later and softer.
 */
export class Bells {
  /** The ones that have yet to get here, and when they are struck, ms. */
  private strokes: Stroke[] = [];
  /** The ringing that is under way, or was the last (church-bells.ts): when it began, ms. */
  private began: number | undefined;
  /** Whether any bell would be heard, if it rang now. */
  near = false;

  constructor(private readonly towers: readonly Site[]) {}

  /** A bell as it is heard from here. */
  private hear(s: Surroundings, tower: Site): Level & { late: number } {
    const { loud, near, pan, late } = across(s, tower, 'bell');
    const gain = SHOT_GAIN.bell * loud * ramp(FROM_ZOOM - 0.5, 18, s.zoom);
    return { gain, near, pan: 0.7 * pan, late };
  }

  /** The strokes that get here before `now + ahead` ms, `delay` seconds from now, at each bell's `rate`. */
  step(s: Surroundings, now: number, ahead: number): Ring[] {
    const levels = new Map(this.towers.map((tower) => [tower, this.hear(s, tower)]));
    const heard = [...levels]
      .map(([tower, { gain }]) => ({ tower, gain }))
      .filter(({ gain }) => gain > 0.01)
      .sort((a, b) => b.gain - a.gain)
      .slice(0, AT_ONCE);
    this.near = heard.length > 0;
    if (s.ringing && s.ringing.at !== this.began) {
      const { at, strokes } = s.ringing;
      this.began = at;
      this.strokes = this.towers.flatMap((tower) =>
        strokesOf(tower.id, strokes).map((s) => ({ at: at + s * 1000, tower })),
      );
    }
    const out: Ring[] = [];
    this.strokes = this.strokes.filter(({ at, tower }) => {
      const { late, ...level } = levels.get(tower)!;
      const due = at + 1000 * late;
      if (due >= now + ahead) return true;
      if (due >= now - LATE_MS && level.gain > 0.005 && heard.some((one) => one.tower === tower))
        out.push({
          ...level,
          rate: castOf(tower.id),
          who: numberOf(tower.id),
          delay: Math.max(0, due - now) / 1000,
        });
      return false;
    });
    return out;
  }
}
