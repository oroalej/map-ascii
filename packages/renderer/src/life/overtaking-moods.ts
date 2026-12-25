/**
 * What drivers show and sound while one overtakes another (SPEC.md §4 "Overtaking"): often a short
 * horn as it pulls out, and now and then what either of them thinks of it. So do a rider who has got
 * to the front at a red light, whom it left behind, and whoever lets another go first late at night. A horn is the `honk` mood,
 * whose bubble is heard as the vehicle's own horn; at night most blink their headlights instead
 * (lamps.ts `FLASH`). Nothing here draws from a random stream of the
 * traffic, so who overtakes is the same whether anybody looks or not.
 */
import type { EmojiMood } from '@atlas/shared';
import { flashAt } from './lamps';
import { sample } from './random';
import type { Mover } from './simulate';
import { hasTurnSignals } from './turn-signals';

export const OVERTAKING = {
  /** How many sound their horn as they pull out over the middle, and into the next lane. */
  horn: { middle: 0.6, lane: 0.2 },
  /** The same driver does so again only after this long, s, or is sorry again to back up. */
  every: 25,
  /**
   * How many of them still sound it while the headlights are on. The rest blink those, but no two on
   * a tile within so many seconds, so that a street never flickers.
   */
  night: { horn: 0.1, apart: 1.5 },
  /** How often the one who is past shows something, and whom it passed; never both at once. */
  past: 0.3,
  passed: 0.35,
  /** And one who falls back, because somebody came. */
  back: 0.6,
  /**
   * On a narrow street: how often one who got its turn thanks whoever waited for it, or else that one
   * shows something, and how often one who has to back up does.
   */
  turn: 0.3,
  waited: 0.2,
  retreat: 0.5,
  /** Whom it passed takes so long to make up their mind, s. */
  after: 0.6,
  /**
   * The same at a red light, for a rider who stands before the queue and the one beside it; and how
   * often somebody who has waited at a light that only blinks waves the others on. Once in a stop.
   */
  front: 0.4,
  behind: 0.3,
  yields: 0.5,
  /** In words a thumb up is a thank you, so only those show it who were let through. */
  moods: {
    past: ['cool', 'happy', 'thumbs', 'wave'],
    passed: ['impatient', 'sideeye', 'cool', 'wave'],
    back: ['scared', 'sorry'],
    turn: ['wave', 'thumbs', 'happy'],
    waited: ['wave', 'impatient'],
    retreat: ['sorry', 'impatient', 'sideeye'],
    front: ['cool', 'happy', 'smoke'],
    behind: ['sideeye', 'impatient', 'wave'],
    // It is late: some of them are hardly awake.
    yields: ['wave', 'wave', 'sleepy', 'coffee'],
  },
} as const;

type Happened =
  | { what: 'out'; m: Mover; lane: boolean }
  | { what: 'past'; m: Mover; passed?: Mover }
  | { what: 'back'; m: Mover }
  | { what: 'front'; m: Mover; passed?: Mover | undefined }
  | { what: 'yields'; m: Mover }
  | { what: 'retreat'; m: Mover }
  | { what: 'turn'; m: Mover; waited: Mover };
export type Asked = { owner: Mover; mood: EmojiMood; after: number };

/**
 * How often each driver came into this, when it last sounded its horn or blinked, and when its lights
 * began to: also in the next tile.
 */
const drivers = new WeakMap<
  Mover,
  { times: number; horn: number; retreat?: number; flash?: number; stood?: number }
>();
/** Told again within so many s, somebody still stands where they did. */
const STILL = 3;

/** How long a driver's headlights have been blinking, s (`VisibleAgent.flash`). */
export const flashOf = (m: Mover, clock: number) => flashAt(drivers.get(m)?.flash, clock);
/** One that is held stops blinking, and doesn't go on once it is let go. */
export const endFlash = (m: object) => {
  const driver = drivers.get(m as Mover);
  if (driver) driver.flash = undefined;
};

export class OvertakingMoods {
  private happened: Happened[] = [];
  /** When the last one here began to blink. */
  private flashed = -Infinity;

  /** It pulls out: over the middle, or into the next `lane`. */
  out(m: Mover, lane = false): void {
    this.happened.push({ what: 'out', m, lane });
  }
  /** It is past them, the last of whom is `passed`, unless that one just stands there. */
  past(m: Mover, passed?: Mover): void {
    this.happened.push({ what: 'past', m, passed });
  }
  /** It falls back, as somebody comes. */
  back(m: Mover): void {
    this.happened.push({ what: 'back', m });
  }
  /** A rider stands before a queue at a red light, `passed` beside it: told for as long as it does. */
  front(m: Mover, passed?: Mover): void {
    this.happened.push({ what: 'front', m, passed });
  }
  /** It has stopped to let others go first where the lights only blink: told for as long, too. */
  yields(m: Mover): void {
    this.happened.push({ what: 'yields', m });
  }
  /** It is through a stretch where only one fits, while `waited` stood there for it. */
  turn(m: Mover, waited: Mover): void {
    this.happened.push({ what: 'turn', m, waited });
  }
  /** It backs up to let the others out. */
  retreat(m: Mover): void {
    this.happened.push({ what: 'retreat', m });
  }
  clear(): void {
    this.happened.length = 0;
  }

  /**
   * What to show of the last step, by the bubbles' `clock`. While the headlights are on, `night` is the
   * traffic's own clock, which is what they blink by.
   */
  drain(clock: number, night?: number): Asked[] {
    if (!this.happened.length) return [];
    const asked: Asked[] = [];
    for (const one of this.happened) {
      const { m } = one;
      const driver = drivers.get(m) ?? { times: 0, horn: -Infinity };
      drivers.set(m, driver);
      if (one.what === 'front' || one.what === 'yields') {
        const still = clock - (driver.stood ?? -Infinity) < STILL;
        driver.stood = clock;
        if (still) continue;
      }
      const at = driver.times++,
        chance = (tag: number) => sample(Math.floor(m.rank * 2 ** 32), at, tag),
        pick = (moods: readonly EmojiMood[]) => moods[Math.floor(chance(2) * moods.length)]!;
      const show = chance(1);
      if (one.what === 'retreat') {
        // It backs up bit by bit, which is one and the same.
        const again = clock - (driver.retreat ?? -Infinity) < OVERTAKING.every;
        driver.retreat = clock;
        if (again) continue;
      }
      if (one.what === 'out') {
        if (show >= OVERTAKING.horn[one.lane ? 'lane' : 'middle']) continue;
        if (clock - driver.horn < OVERTAKING.every) continue;
        // A bicycle has none to blink, and an ambulance has its beacon.
        const blinks = night !== undefined && hasTurnSignals(m.vehicle) && !m.emergency;
        if (blinks && chance(3) >= OVERTAKING.night.horn) {
          if (Math.abs(night - this.flashed) < OVERTAKING.night.apart) continue;
          driver.horn = clock;
          driver.flash = this.flashed = night;
          continue;
        }
        driver.horn = clock;
        asked.push({ owner: m, mood: 'honk', after: 0 });
      } else if (one.what === 'back' || one.what === 'retreat' || one.what === 'yields') {
        if (show < OVERTAKING[one.what])
          asked.push({ owner: m, mood: pick(OVERTAKING.moods[one.what]), after: 0 });
      } else if (one.what === 'turn' || one.what === 'front') {
        // The one who did it shows something, or else the one who had to stand there for it.
        const turn = one.what === 'turn';
        const other = turn ? one.waited : one.passed;
        const [own, theirs] = turn ? (['turn', 'waited'] as const) : (['front', 'behind'] as const);
        if (show < OVERTAKING[own])
          asked.push({ owner: m, mood: pick(OVERTAKING.moods[own]), after: 0 });
        else if (other && show < OVERTAKING[own] + OVERTAKING[theirs])
          asked.push({
            owner: other,
            mood: pick(OVERTAKING.moods[theirs]),
            after: OVERTAKING.after,
          });
      } else if (show < OVERTAKING.past)
        asked.push({ owner: m, mood: pick(OVERTAKING.moods.past), after: 0 });
      else if (one.passed && show < OVERTAKING.past + OVERTAKING.passed)
        asked.push({
          owner: one.passed,
          mood: pick(OVERTAKING.moods.passed),
          after: OVERTAKING.after,
        });
    }
    this.happened.length = 0;
    return asked;
  }
}
