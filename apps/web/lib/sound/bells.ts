import type { Surroundings } from '@atlas/renderer';
import { minutesOf, type WorshipSchedule } from '@atlas/shared';
import { SHOT_GAIN, type Level } from './mix';
import type { Site } from './grounds';
import { carryOf } from './carry';
import { closeness, fade, hearFrom, ramp } from './view';

export type BellPlan = {
  towers: readonly Site[];
  angelus: readonly string[];
  worship: readonly WorshipSchedule[];
};

/** Seconds into the ringing at which the bell is struck. */
const ANGELUS = [0, 2.2, 4.4, 9, 11.2, 13.4, 18, 20.2, 22.4];
const SERVICE = [0, 1.7, 3.4, 5.1, 6.8, 8.5, 10.2, 11.9];
/** A visitor who comes up to a church between services hears its bell a few times, softly. */
const GREETING = [0, 2.6, 5.2];
const GREETING_GAIN = 0.45;
/** Greetings keep to waking hours. */
const GREETING_HOURS = [5 * 60, 21 * 60] as const;
const GREET_AGAIN_MS = 5 * 60_000;
/** A bell may start this long after its time. */
const DUE_MINUTES = 2;
/** A stroke this late is dropped: the map went unwatched while the bell rang. */
const LATE_MS = 500;
/** Bells are heard from this zoom. */
const FROM_ZOOM = 14.5;
/** A visitor this close to a church, m, is at it. */
const AT_CHURCH = 90;

/** Every church's bell is cast to a note of its own: semitones over or under the one we make. */
const CASTS = [0, -3, 2, -5, 4, -1];
/** A number for a building, by its id: whatever is its own goes by it. */
export const numberOf = (id: string) =>
  [...id].reduce((total, c) => (total * 31 + c.charCodeAt(0)) % 9973, 0);
/** How fast the bell of this church is played, for its note. */
export const castOf = (id: string) => 2 ** (CASTS[numberOf(id) % CASTS.length]! / 12);

/** A stroke as it is heard, and `who`se bell it is. */
type Ring = Level & { delay: number; rate: number; who: number };
type Stroke = { at: number; tower: Site; gain: number };

/** The strokes of the nearest church's bell, by the clock and by where the visitor looks. */
export class Bells {
  private strokes: Stroke[] = [];
  /** The due time already rung, until its minutes pass: a held clock rings it once. */
  private rung: string | undefined;
  /** The church the visitor is at. */
  private at: string | undefined;
  /** Whose bell would be heard, if it rang now. */
  nearest: number | undefined;
  private readonly greeted = new Map<string, number>();

  constructor(private readonly plan: BellPlan) {}

  /** The bell heard from here, if any. */
  private hear(s: Surroundings, tower: Site): Level & { distance: number } {
    const from = hearFrom(s, tower);
    const near = closeness(from, carryOf('bell'));
    const gain = SHOT_GAIN.bell * fade(near) * ramp(FROM_ZOOM - 0.5, 18, s.zoom);
    return { gain, near, pan: 0.7 * from.pan, distance: from.meters };
  }

  private due({ minutes, weekday }: Surroundings) {
    const isDue = (time: string) => {
      const since = minutes - minutesOf(time);
      return since >= 0 && since < DUE_MINUTES;
    };
    const angelus = this.plan.angelus.find(isDue);
    if (angelus) return { time: angelus, pattern: ANGELUS };
    for (const { weekdays, times } of this.plan.worship) {
      const time = weekdays.includes(weekday) ? times.find(isDue) : undefined;
      if (time) return { time, pattern: SERVICE };
    }
  }

  private ring(tower: Site, now: number, pattern: readonly number[], gain = 1) {
    this.strokes = pattern.map((s) => ({ at: now + s * 1000, tower, gain }));
  }

  /** The strokes that fall before `now + ahead` ms, `delay` seconds from now, at each bell's `rate`. */
  step(s: Surroundings, now: number, ahead: number): Ring[] {
    const nearest = this.plan.towers
      .map((tower) => ({ tower, ...this.hear(s, tower) }))
      .sort((a, b) => b.gain - a.gain || a.distance - b.distance)[0];
    this.nearest = nearest && nearest.gain > 0.01 ? numberOf(nearest.tower.id) : undefined;
    const due = this.due(s);
    const time = due && `${s.weekday}/${due.time}`;
    if (time !== this.rung) this.rung = undefined;
    const here =
      nearest && s.zoom >= 17 && nearest.distance < AT_CHURCH ? nearest.tower : undefined;
    const arrived = here && here.id !== this.at;
    this.at = here?.id;
    if (due && !this.rung && nearest && nearest.gain > 0.01) {
      this.rung = time;
      this.greeted.set(nearest.tower.id, now);
      this.ring(nearest.tower, now, due.pattern);
    } else if (
      arrived &&
      this.strokes.length === 0 &&
      s.minutes >= GREETING_HOURS[0] &&
      s.minutes < GREETING_HOURS[1] &&
      now - (this.greeted.get(here.id) ?? -Infinity) > GREET_AGAIN_MS
    ) {
      this.greeted.set(here.id, now);
      this.ring(here, now, GREETING, GREETING_GAIN);
    }
    const out: Ring[] = [];
    while (this.strokes[0] && this.strokes[0].at < now + ahead) {
      const { at, tower, gain } = this.strokes.shift()!;
      if (at < now - LATE_MS) continue;
      const level = this.hear(s, tower);
      if (level.gain * gain > 0.005)
        out.push({
          gain: level.gain * gain,
          pan: level.pan,
          near: level.near,
          rate: castOf(tower.id),
          who: numberOf(tower.id),
          delay: Math.max(0, at - now) / 1000,
        });
    }
    return out;
  }
}
