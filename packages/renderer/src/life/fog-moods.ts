/**
 * What it makes people do that they can't see far (SPEC.md §4 "Fog in low places"): in thick fog now
 * and then a driver who comes to a crossing without lights sounds the horn before going into it, and
 * somebody shows that they can't see a thing; in a downpour a driver does. Who has lights in the road to
 * follow after dark is glad of them instead. Never more than one of each at a time: a foggy morning is
 * a quiet one.
 */
import { tileToLngLat } from '@atlas/shared';
import { LANE } from './config';
import { between, hashString, sample } from './random';
import type { SignalStreets } from './signal-taps';
import type { Mover, TileLife } from './simulate';
import { blindIn, type FogLies } from './street-fog';
import { hasTurnSignals } from './turn-signals';

export const FOG_MOODS = {
  /** From how blind on (sight.ts), 0-1, in fog and in a downpour, which never blinds as much. */
  thick: 0.6,
  pouring: 0.35,
  /** How long until the next horn, and until somebody shows what they make of it, s. */
  horns: [15, 30],
  feels: [20, 45],
  /** Who sounds it is so near the crossing, m, or s at its speed. */
  near: { metres: 8, seconds: 2.5 },
  /** How many of those who show it are on foot. */
  afoot: 0.25,
  /** While nobody would, it is looked at again after so long, s. */
  look: 0.5,
} as const;
const SEED = hashString('fog');
/** From a crossing's middle, m: far enough for the fastest. */
const REACH = 60;

type Streets = Pick<SignalStreets, 'emojiClock' | 'tiles' | 'shown'>;
type Found = { life: TileLife; m: Mover };
const foggyAt = (lies: FogLies | undefined, { life, m }: Found) =>
  blindIn(lies, tileToLngLat(life.tile, m)) >= FOG_MOODS.thick;

export class FogMoods {
  private horn?: number;
  private feel?: number;
  /** Counts them, for the hash that says who and when: no random stream of the simulation's. */
  private count = 0;

  /** Once per step while there is fog or a downpour. `lit`: who drives along lights that shine in the road by now. */
  step(lies: FogLies | undefined, streets: Streets, lit?: (life: TileLife, m: Mover) => boolean) {
    const { emojiClock: clock } = streets;
    this.horn ??= clock + this.within(FOG_MOODS.horns);
    this.feel ??= clock + this.within(FOG_MOODS.feels);
    if (lies && clock >= this.horn) {
      const one = this.pick(this.crossing(lies, streets));
      one?.life.requestEmoji(one.m, 'driver', 'honk', clock);
      this.horn = clock + (one ? this.within(FOG_MOODS.horns) : FOG_MOODS.look);
    }
    if (clock >= this.feel) {
      const afoot = lies && this.draw() < FOG_MOODS.afoot;
      const one = this.pick(afoot ? this.walking(lies, streets) : this.driving(lies, streets));
      const guided = one && !afoot && lit?.(one.life, one.m);
      const mood = guided ? 'guided' : one && foggyAt(lies, one) ? 'foggy' : 'rained';
      one?.life.requestEmoji(one.m, afoot ? 'person' : 'driver', mood, clock);
      this.feel = clock + (one ? this.within(FOG_MOODS.feels) : FOG_MOODS.look);
    }
  }

  private draw = () => sample(SEED, this.count++, 1);
  private within = (seconds: readonly [number, number]) => between(this.draw, seconds);
  private pick = (found: readonly Found[]) => found[Math.floor(this.draw() * found.length)];

  /** Drivers in thick fog or a downpour who can be seen from above. */
  private driving(
    lies: FogLies | undefined,
    { tiles, shown }: Streets,
    also?: (life: TileLife, m: Mover) => boolean,
  ) {
    const found: Found[] = [];
    const blind = lies ? FOG_MOODS.thick : FOG_MOODS.pouring;
    for (const life of tiles())
      for (const m of life.movers)
        if (
          life.sight.of(m) >= blind &&
          hasTurnSignals(m.vehicle) &&
          !m.emergency &&
          !m.offRoad &&
          (!also || also(life, m)) &&
          shown(life, m)
        )
          found.push({ life, m });
    return found;
  }
  /** Those of them about to go into a crossing where no light tells anyone to wait. */
  private crossing = (lies: FogLies, streets: Streets) =>
    this.driving(lies, streets, (life, m) => {
      const { perMeter: pm } = life,
        v = m.v ?? 0,
        next = v > LANE.rolling * pm && life.junctionIndex.movement(m, REACH * pm);
      const { metres, seconds } = FOG_MOODS.near;
      return (
        !!next &&
        !next.junction.controlled &&
        next.ahead > 0 &&
        next.ahead < Math.max(metres * pm, seconds * v)
      );
    });
  private walking(lies: FogLies, { tiles, shown }: Streets) {
    const found: Found[] = [];
    for (const life of tiles())
      for (const m of life.movers)
        if (m.group && shown(life, m) && foggyAt(lies, { life, m })) found.push({ life, m });
    return found;
  }
}
