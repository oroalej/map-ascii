import type { Surroundings } from '@atlas/renderer';
import { numberOf, strokesOf } from '@atlas/shared';
import { SHOT_GAIN, type Level } from './mix';
import type { Site } from './grounds';
import { across } from './travel';
import { hearFrom, ramp } from './view';

/** A visitor who comes up to a church between services hears its bell a few times, softly. */
const GREETING = [0, 2.6, 5.2];
const GREETING_GAIN = 0.45;
/** Greetings keep to waking hours. */
const GREETING_HOURS = [5 * 60, 21 * 60] as const;
const GREET_AGAIN_MS = 5 * 60_000;
/** A stroke this late is dropped: the map went unwatched while the bell rang. */
const LATE_MS = 500;
/** Bells are heard from this zoom. */
const FROM_ZOOM = 14.5;
/** A visitor this close to a church, m, is at it. */
const AT_CHURCH = 90;

/** Every church's bell is cast to a note of its own: semitones over or under the one we make. */
const CASTS = [0, -3, 2, -5, 4, -1];
/** How fast the bell of this church is played, for its note. */
export const castOf = (id: string) => 2 ** (CASTS[numberOf(id) % CASTS.length]! / 12);

/** A stroke as it is heard, and `who`se bell it is. */
type Ring = Level & { delay: number; rate: number; who: number };
type Stroke = { at: number; tower: Site; gain: number };

/** So many churches are heard at once: the loudest. */
const AT_ONCE = 4;
/**
 * The strokes of the churches' bells, by the clock and by where the visitor looks. They all begin at
 * their time, and the farther ones are heard later and softer.
 */
export class Bells {
  /** The ones that have yet to get here, and when they are struck, ms. */
  private strokes: Stroke[] = [];
  /** The ringing that is under way, or was the last (church-bells.ts): when it began, ms. */
  private began: number | undefined;
  /** The church the visitor is at. */
  private at: string | undefined;
  /** Whose bells would be heard, if they rang now. */
  near: readonly number[] = [];
  private readonly greeted = new Map<string, number>();

  constructor(private readonly towers: readonly Site[]) {}

  /** A bell as it is heard from here. */
  private hear(s: Surroundings, tower: Site): Level & { late: number } {
    const { loud, near, pan, late } = across(s, tower, 'bell');
    const gain = SHOT_GAIN.bell * loud * ramp(FROM_ZOOM - 0.5, 18, s.zoom);
    return { gain, near, pan: 0.7 * pan, late };
  }

  private ring(towers: readonly Site[], at: number, pattern: readonly number[], gain = 1) {
    this.strokes = towers.flatMap((tower) =>
      strokesOf(tower.id, pattern).map((s) => ({ at: at + s * 1000, tower, gain })),
    );
  }

  /** The strokes that get here before `now + ahead` ms, `delay` seconds from now, at each bell's `rate`. */
  step(s: Surroundings, now: number, ahead: number): Ring[] {
    const levels = new Map(this.towers.map((tower) => [tower, this.hear(s, tower)]));
    const heard = [...levels]
      .map(([tower, { gain }]) => ({ tower, gain }))
      .filter(({ gain }) => gain > 0.01)
      .sort((a, b) => b.gain - a.gain)
      .slice(0, AT_ONCE);
    this.near = heard.map(({ tower }) => numberOf(tower.id));
    const nearest = heard[0]?.tower;
    const here =
      nearest && s.zoom >= 17 && hearFrom(s, nearest).meters < AT_CHURCH ? nearest : undefined;
    const arrived = here && here.id !== this.at;
    this.at = here?.id;
    if (s.ringing && s.ringing.at !== this.began) {
      this.began = s.ringing.at;
      for (const { id } of this.towers) this.greeted.set(id, now);
      this.ring(this.towers, s.ringing.at, s.ringing.strokes);
    } else if (
      arrived &&
      this.strokes.length === 0 &&
      s.minutes >= GREETING_HOURS[0] &&
      s.minutes < GREETING_HOURS[1] &&
      now - (this.greeted.get(here.id) ?? -Infinity) > GREET_AGAIN_MS
    ) {
      this.greeted.set(here.id, now);
      this.ring([here], now, GREETING, GREETING_GAIN);
    }
    const out: Ring[] = [];
    this.strokes = this.strokes.filter(({ at, tower, gain }) => {
      const { late, ...level } = levels.get(tower)!;
      const due = at + 1000 * late;
      if (due >= now + ahead) return true;
      const strong = level.gain * gain;
      if (due >= now - LATE_MS && strong > 0.005 && heard.some((one) => one.tower === tower))
        out.push({
          ...level,
          gain: strong,
          rate: castOf(tower.id),
          who: numberOf(tower.id),
          delay: Math.max(0, due - now) / 1000,
        });
      return false;
    });
    return out;
  }
}
