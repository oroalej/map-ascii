/** What the traffic lights show at a moment, for whatever draws them: marks (streets.ts) or on posts (poles.ts). */
import type { StreetFixture } from '../life/fixtures';
import { pedestrianState, signalLeft, signalLight, signalState } from '../life/signals';
import type { DrawingFrame } from './frame';
import type { StampKind } from './furniture';

type Signal = Extract<StreetFixture, { kind: 'signal' | 'pedestrian-signal' }>;
export type Shown = {
  fixture: Signal;
  /** Its picture; none while it is out. */
  shows?: StampKind;
  /** What counts down with it, and the seconds left. */
  counts?: StampKind;
  left?: number;
};
/** What counts down beside each color. */
const COUNTS = { red: 'stops', amber: 'slows', green: 'goes' } as const;

/** The signals as they are at `at` on their clock; `counting`, with the seconds until each changes. */
export function signalsAt(
  fixtures: readonly StreetFixture[],
  { at, offsets }: DrawingFrame['clock'],
  counting = false,
): Shown[] {
  const shown: Shown[] = [];
  for (const fixture of fixtures)
    if (fixture.kind === 'signal') {
      const { seed, group, midBlock } = fixture;
      const phase = signalState(seed, at, midBlock, offsets);
      const light = signalLight(phase, group);
      // One that only blinks, for a fault or for the night, has nothing to count.
      const counts = counting && light !== 'dark' && phase[group] !== 'blink';
      const left = counts ? signalLeft(seed, at, midBlock, group, offsets) : Infinity;
      shown.push({
        fixture,
        shows: light,
        ...(light !== 'dark' &&
          left !== Infinity && { counts: COUNTS[light], left: Math.min(99, Math.ceil(left)) }),
      });
    } else if (fixture.kind === 'pedestrian-signal') {
      const { seed, group, midBlock } = fixture;
      const state = pedestrianState(seed, at, midBlock, group, offsets);
      // The walking figure blinks once a second while the crossing clears, and a broken one is out.
      const out = state === 'dark' || (state === 'flash' && Math.floor(at * 2) % 2 === 1);
      shown.push({ fixture, ...(!out && { shows: state === 'dont' ? 'wait' : 'walk' }) });
    }
  return shown;
}
