/**
 * What is heard and said of the homes in the evening. At insects at a streetlight
 * (wildlife/termites.ts) those close by put their lights out one after another (drawings/homes.ts),
 * which can be heard, and now and then somebody calls out why; and those who walk by there wave them
 * off. Whoever goes to bed says so at times, and in front of a television somebody laughs. Loaded with
 * the touches (touch.ts).
 */
import type { EmojiMood } from '@atlas/shared';
import type { Switched } from '../drawings/homes';
import type { LngLatBounds } from '../life/procession';
import { sample } from '../life/random';
import type { Touch } from './touches';

type LngLat = readonly [number, number];

export const LIGHTS_OUT = {
  /** No two switches are heard closer together than this, s. */
  heard: 0.3,
  /** Somebody calls out so long after the last who did, s, and for so long. */
  said: [4, 8],
  bubble: 2.8,
  /** In a home with a television on somebody laughs so often, s. */
  laughs: [9, 18],
  /** Those in the street: so often, s, one of them at a lamp with at least so many insects, so near to it, m. */
  street: { every: [6, 11], strength: 0.3, reach: 9 },
} as const;

const between = ([from, to]: readonly [number, number], t: number) => from + (to - from) * t;

export type LightsOutScene = {
  /** Real s. */
  now: number;
  /** The view: nobody calls out where it can't be read. */
  bounds: LngLatBounds;
  switched: readonly Switched[];
  swarms: readonly { readonly at: LngLat; readonly strength: number }[];
  televisions?: readonly LngLat[] | undefined;
  /** Whether there is no power at a place, and so nothing to switch off or to watch. */
  dark?: (at: LngLat) => boolean;
};

export class LightsOut {
  private known: readonly Switched[] = [];
  private heard = -Infinity;
  private says = -Infinity;
  private feels = -Infinity;
  private laughs = -Infinity;
  private serial = 0;

  /** `show` puts a bubble over a home, `click` lets a switch be heard, and `feel` has those near a place show a mood. */
  constructor(
    private readonly show: (bubble: Touch) => void,
    private readonly click: (at: LngLat, id: number) => void,
    private readonly feel: (
      at: LngLat,
      moods: readonly EmojiMood[],
      reach: number,
      cap: number,
    ) => void,
  ) {}

  update({ now, bounds, switched, swarms, televisions = [], dark }: LightsOutScene) {
    const { heard, said, laughs, street } = LIGHTS_OUT;
    const [west, south, east, north] = bounds;
    const seen = ([lng, lat]: LngLat) => lng > west && lng < east && lat > south && lat < north;
    // Each list is told once, for as many frames as it takes until the next.
    if (switched !== this.known) {
      this.known = switched;
      for (const { at, off, seed, bed } of switched) {
        if (dark?.(at)) continue;
        if (now - this.heard >= heard) {
          this.heard = now;
          this.click(at, seed);
        }
        if (!off || !seen(at) || now < this.says) continue;
        this.says = now + between(said, sample(++this.serial, 0, 41));
        this.say(at, bed ? 'bedtime' : 'lightsout', `home/${seed}`);
      }
    }
    const watched = now < this.laughs ? [] : televisions.filter((at) => seen(at) && !dark?.(at));
    if (watched.length) {
      this.laughs = now + between(laughs, sample(++this.serial, 0, 44));
      const at = watched[Math.floor(sample(this.serial, 0, 45) * watched.length)]!;
      this.say(at, 'laugh', 'home/television');
    }
    if (now < this.feels) return;
    const lamps = swarms.filter(({ strength }) => strength >= street.strength);
    if (!lamps.length) return;
    this.feels = now + between(street.every, sample(++this.serial, 0, 42));
    const { at } = lamps[Math.floor(sample(this.serial, 0, 43) * lamps.length)]!;
    this.feel(at, ['swarmed'], street.reach, 1);
  }

  private say(at: LngLat, mood: EmojiMood, key: string) {
    const seconds = LIGHTS_OUT.bubble;
    this.show({ at, seconds, layer: 'over', key, bubble: { mood, from: 0, to: seconds } });
  }
}
