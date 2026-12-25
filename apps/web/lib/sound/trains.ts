import type { Surroundings } from '@atlas/renderer';
import { SHOT_GAIN } from './mix';
import { across } from './travel';
import { ramp } from './view';
import type { Cry } from './wild';

/** From up here a train is no longer heard, and from here on in full. */
const FROM = [13.5, 17] as const;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** One this late is dropped: the map went unwatched while it was on its way. */
const LATE_MS = 500;

/** Each train's horn at one crossing after another, in view or not (life/train-horns.ts). */
export class TrainHorns {
  /** The ones that were told a tick ago: whoever has just begun to listen doesn't hear those. */
  private told: ReadonlySet<string> | undefined;
  /** On their way here, and since when, ms. */
  private coming: { horn: Surroundings['trainHorns'][number]; at: number }[] = [];

  /** What gets here before `now + ahead` ms. */
  step(s: Surroundings, now: number, ahead: number): Cry[] {
    // A city that begins anew counts anew, so the number alone doesn't do.
    const horns = new Map(s.trainHorns.map((horn) => [`${horn.id} ${horn.lng}`, horn]));
    const { told } = this;
    this.told = new Set(horns.keys());
    if (s.past) this.coming = [];
    else if (told)
      for (const [key, horn] of horns) if (!told.has(key)) this.coming.push({ horn, at: now });
    const out: Cry[] = [];
    this.coming = this.coming.filter(({ horn, at }) => {
      const { loud, near, pan, late } = across(s, horn, 'trainHorn');
      const due = at + 1000 * late;
      if (due >= now + ahead) return true;
      const gain = SHOT_GAIN.trainHorn * loud * ramp(...FROM, s.zoom);
      if (gain >= FAINT && due >= now - LATE_MS)
        out.push({
          name: 'trainHorn',
          rate: 1,
          level: { gain, pan: 0.7 * pan, near },
          who: horn.who,
          delay: Math.max(0, due - now) / 1000,
        });
      return false;
    });
    return out;
  }
}
