/**
 * A rice farm that a visitor has go on to its next step with a click (SPEC.md §4 "Set off"): the ground
 * turns, and those for the new work walk in (fields/called.ts). At night the map goes to the morning
 * first, as nobody works in the dark.
 */
import type { FieldStep } from '../fields/farms';
import { jump, type Moment } from './jump';
import type { AtlasState } from './state';
import type { ToolSaid } from './types';

/** While there is light enough for whoever is outdoors, and the morning that it is else, minutes past midnight. */
export const DAYTIME = { from: 6.25 * 60, to: 17 * 60, at: 8 * 60 } as const;
/** No straw burns in more rain than this (fields/crews/fires.ts). */
const WET = 0.3;
/** The daytime to go to if it is night; or where the map is going already, for the last click. */
export const morningFor = (
  { day, jumps }: Pick<AtlasState, 'day' | 'jumps'>,
  from: number = DAYTIME.from,
): Moment | undefined =>
  day.cityMinutes >= from && day.cityMinutes < DAYTIME.to
    ? jumps.waits?.to
    : { minutes: DAYTIME.at };

export function callFarm(
  atlas: AtlasState,
  at: readonly [number, number],
  now: number,
  say: (said: ToolSaid, more?: { moment?: Moment; of?: FieldStep }) => void,
) {
  const works = () => {
    const step = atlas.wild.fields?.call(at);
    if (!step) return say('none');
    atlas.emit('interact', { kind: 'farm', step, lng: at[0], lat: at[1] });
    atlas.drawDirty = true;
    const { stormy, wetness } = atlas.weather,
      wet = step === 'burn' && (wetness?.rain ?? 0) > WET;
    say(stormy ? 'storm' : wet ? 'wet' : 'comes', { of: step });
  };
  const moment = morningFor(atlas);
  if (!moment || !atlas.wild.fields?.grown(at)) return works();
  jump(atlas, moment, now, works);
  say('jump', { moment });
}
