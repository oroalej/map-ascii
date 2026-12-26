/**
 * Whether somebody sets out on their next trip: each makes up their mind where it begins, and keeps to
 * it until they are back, so that nobody is suddenly there or gone as the hour or the rain changes.
 */
import { mod } from '../math';

/** If another hour is picked than their trip would have got to, they are asked anew, min. */
const LEAPS = 12;

export class SettingOff {
  /** Who set off on the trip they are on, and at what minute of the day that was asked. */
  private readonly asked = new Map<number, { trip: number; minutes: number; out: boolean }>();

  /** `since` min ago they were asked; `sets` says by the minute of the day then whether they go. */
  isOut(
    id: number,
    trip: number,
    minutes: number,
    since: number,
    sets: (began: number) => boolean,
  ) {
    const known = this.asked.get(id);
    const began = mod(minutes - since, 24 * 60);
    const leaps = known && Math.abs(mod(known.minutes - began + 720, 1440) - 720) > LEAPS;
    if (known?.trip === trip && !leaps) return known.out;
    const out = sets(began);
    this.asked.set(id, { trip, minutes: began, out });
    return out;
  }
  clear() {
    this.asked.clear();
  }
}
