import type { Surroundings } from '@atlas/renderer';
import type { MountainRain } from '@atlas/shared';
import { houses, SHOT_GAIN, type Level } from './mix';
import type { ShotName } from './synth';
import { ramp } from './view';

/** The thunder of a strike, or one of the dogs it sets off, `delay` seconds from now. */
export type Peal = { name: ShotName; delay: number; rate: number; level: Level; take?: number };

/**
 * Whoever sees a strike hears its thunder. Not one that was this long ago, s, when it is noticed:
 * the visitor has just turned Sound on, chosen a storm or come back to the map.
 */
const SEEN = 1;
/**
 * The takes of `thunder` (shots.ts), and how far away it cracks at most, or only mutters, 0-1. They go
 * round in this order, so there may be any number of each.
 */
const TAKES = { crack: 1, roll: 0, mutter: 2 } as const;
const KINDS = Object.keys(TAKES).length;
/** Of each kind there is another to each of so many strikes in a row. */
const EACH = 3;
const CRACKS = 0.25;
const MUTTERS = 0.7;
/**
 * As rain begins on a mountain its clouds roll once, softly and from far off, if they lie over this
 * much of the view. In a wind past this one it storms, which has thunder of its own.
 */
const CLOUDS = { inView: 0.1, gain: 0.45, near: 0.4, stormy: 1.2 } as const;
/** Dogs answer it: so many, and so long after it, s. */
const DOGS = [2, 4] as const;
const ANSWER = [0.5, 3.5] as const;

const between = ([from, to]: readonly [number, number]) => from + (to - from) * Math.random();

/** The thunder that follows the lightning on the map, as late as it is far, and who barks at it. */
export class Thunder {
  /** The last strike whose thunder was heard, and whether the dogs have yet to answer it. */
  private heard: number | undefined;
  private rolling = false;
  /** Rain has begun on the mountain, whose clouds have yet to be heard. */
  private brewing = false;

  /** What rain on the mountain has come to (`mountainrainchange`). */
  rainOnMountain(now: MountainRain | null) {
    this.brewing = now === 'raining';
  }

  /** What follows from the look at the map just now. */
  step(s: Surroundings): Peal[] {
    const { strike } = s;
    if (strike || s.wind > CLOUDS.stormy) this.brewing = false;
    if (this.brewing && s.mountainRain.dark > CLOUDS.inView) {
      this.brewing = false;
      return [
        {
          name: 'thunder',
          delay: 0,
          rate: between([0.93, 1.07]),
          level: {
            gain: CLOUDS.gain * SHOT_GAIN.thunder,
            pan: between([-0.4, 0.4]),
            near: CLOUDS.near,
          },
          take: TAKES.roll + KINDS * Math.floor(EACH * Math.random()),
        },
      ];
    }
    if (!strike) return [];
    const { id, since, far, side, thunder } = strike;
    if (id !== this.heard) {
      this.rolling = since < SEEN;
      this.heard = id;
      if (!this.rolling) return [];
      return [
        {
          name: 'thunder',
          delay: thunder - since,
          rate: 0.93 + 0.14 * ((id * 0.618) % 1),
          level: {
            gain: SHOT_GAIN.thunder * (1 - 0.45 * far),
            pan: 0.7 * side,
            near: 1 - 0.6 * far,
          },
          take:
            (far < CRACKS ? TAKES.crack : far > MUTTERS ? TAKES.mutter : TAKES.roll) +
            KINDS * (id % EACH),
        },
      ];
    }
    if (!this.rolling || since < thunder) return [];
    this.rolling = false;
    // It came long ago if the storm was off or the map away since the strike.
    return since < thunder + SEEN ? this.dogs(s, 1 - 0.5 * far) : [];
  }

  /** The dogs in the yards around, whether or not one is drawn, as with the roosters (mix.ts). */
  private dogs(s: Surroundings, scared: number): Peal[] {
    const close = ramp(15, 18, s.zoom);
    const homes = houses(s);
    if (s.past || close <= 0 || homes <= 0.1) return [];
    return Array.from({ length: Math.round(between(DOGS)) }, () => ({
      name: 'bark',
      delay: between(ANSWER),
      rate: 0.93 + 0.14 * Math.random(),
      level: {
        gain: SHOT_GAIN.bark * homes * (0.3 + 0.7 * close) * scared,
        pan: 1.4 * Math.random() - 0.7,
        near: between([0.25, 0.5]),
      },
    }));
  }
}
