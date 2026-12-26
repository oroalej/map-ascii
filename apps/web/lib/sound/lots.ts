/** What is heard at a parking lot (SPEC.md §4 "Parking lots"): one car of all that come and go. */
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN } from './mix';
import type { ShotName } from './synth';
import { closeness, fade, hearFrom, nearness } from './view';
import { trait, type Cry } from './wild';

type Deed = NonNullable<SoundingAgent['parking']>;
type Sound = {
  name: ShotName;
  /** Another is heard only this long after the last one, s, whoever makes it. */
  gap: number;
  /** How loud and how fast, beside the usual 1. */
  gain?: number;
  rate?: number;
  /** The take, where it isn't one of the car's own. */
  who?: number;
};

/** What each thing that begins at a lot sounds like. Whoever turns in or goes round only hums (mix.ts). */
const SOUNDS: Partial<Record<Deed, Sound>> = {
  backs: { name: 'backBeep', gap: 6 },
  doors: { name: 'carDoor', gap: 2 },
  // Someone who waves a car in: the take of two short pips, lower and half as loud. The longer ones
  // are a referee's, or sound like a bird this slow.
  guides: { name: 'whistle', gap: 15, gain: 0.45, rate: 0.85, who: 1 },
};
/** This share of the cars has something that beeps as they back up. */
const BEEPERS = 1 / 3;
/** What has no doors to shut, nor a beeper. */
const OPEN: ReadonlySet<SoundingAgent['vehicle']> = new Set([
  'bicycle',
  'pedicab',
  'motorcycle',
  'tricycle',
]);

/**
 * The relay of a waiting car's hazard lights, smaller than that of a traffic light, for whoever is
 * as close as that: a few blinks, and then the car just waits.
 */
const HAZARD = { name: 'flasher', zoom: 20, blinks: 3, gap: 30, gain: 0.4, rate: 1.2 } as const;
/** Half a blink of the lamps, s (`TURN_SIGNAL` in the renderer's life/turn-signals.ts). */
export const HALF_BLINK = 0.35;

/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** Whoever wasn't looked at for this long, s, may have done anything since. */
const STALE = 1;
const NOBODY: ReadonlyMap<number, Deed | undefined> = new Map();

type Near = { id: number; near: number; pan: number };

/** Tells what has begun at the lots by what everyone was up to at the last look. */
export class Lots {
  private known = NOBODY;
  private looked = -Infinity;
  /** When each was last heard, s. */
  private last = new Map<ShotName, number>();
  /** The lights of the nearest car that waits, as they were at the last look. */
  private blinker: { id: number; on: boolean } | undefined;
  /** Whose lights were last heard: not again, however long they wait. */
  private ticked: number | undefined;

  /** What has begun since the last look, at `now` (s): of each kind the nearest, if it is time. */
  step(s: Surroundings, now: number): Cry[] {
    const seconds = now - this.looked;
    // Whoever has only come into view was at it before.
    const before = seconds > STALE ? NOBODY : this.known;
    this.looked = now;
    const known = new Map<number, Deed | undefined>();
    const begun = new Map<Sound, Near>();
    let waiting: (Near & { on: boolean }) | undefined;
    for (const agent of s.agents) {
      const { inspectionId: id, parking: deed, lamps } = agent;
      if (id === undefined) continue;
      known.set(id, deed);
      if (!deed) continue;
      if (deed === 'waits' && lamps?.kind === 'hazard' && s.zoom >= HAZARD.zoom) {
        const at = placed(s, agent, id, HAZARD.name);
        if (at.near > (waiting?.near ?? 0)) waiting = { ...at, on: lamps.on };
      }
      const sound = SOUNDS[deed];
      if (!sound || !before.has(id) || before.get(id) === deed || !makes(agent, id, sound.name))
        continue;
      const at = placed(s, agent, id, sound.name);
      if (at.near > (begun.get(sound)?.near ?? 0)) begun.set(sound, at);
    }
    this.known = known;
    const out: Cry[] = [];
    for (const [{ name, gap, gain = 1, rate = 1, who }, at] of begun) {
      const loud = this.loudness(s, now, name, gap, gain, at.near);
      if (!loud) continue;
      out.push({
        name,
        // Every car has its own, and the attendant one whistle.
        rate: rate * (0.95 + 0.1 * trait(at.id, 6)),
        who: who ?? at.id,
        level: { gain: loud, pan: at.pan, near: at.near },
      });
    }
    return out.concat(this.ticks(s, now, seconds, waiting));
  }

  /** How loud it is, if it can be heard and the last one is long enough ago; then it counts. */
  private loudness(
    s: Surroundings,
    now: number,
    name: ShotName,
    gap: number,
    gain: number,
    near: number,
  ) {
    const loud = SHOT_GAIN[name] * gain * nearness(s.zoom) * fade(near);
    if (loud < FAINT || now - (this.last.get(name) ?? -Infinity) < gap) return 0;
    this.last.set(name, now);
    return loud;
  }

  /** The first few ticks and tocks of the hazard lights, from where they are first seen to change. */
  private ticks(
    s: Surroundings,
    now: number,
    seconds: number,
    waiting: (Near & { on: boolean }) | undefined,
  ): Cry[] {
    const last = this.blinker;
    this.blinker = waiting && { id: waiting.id, on: waiting.on };
    // After a look that came late they may have changed more than once.
    if (!waiting || waiting.id === this.ticked || seconds > HALF_BLINK) return [];
    if (last?.id !== waiting.id || last.on === waiting.on) return [];
    const { name, blinks, gap, gain, rate } = HAZARD;
    const { near, pan, on } = waiting;
    const loud = this.loudness(s, now, name, gap, gain, near);
    if (!loud) return [];
    this.ticked = waiting.id;
    // They changed at some time since the last look: half of it is the best guess.
    const since = seconds / 2;
    return Array.from({ length: 2 * blinks }, (_, k) => ({
      ...{ name, rate },
      delay: (k + 1) * HALF_BLINK - since,
      // A tick as they come on, and a tock as they go out (flasher.ts).
      who: (k + (on ? 1 : 0)) % 2,
      level: { gain: loud * (1 - k / (2 * blinks + 1)), pan, near },
    }));
  }
}

const placed = (s: Surroundings, agent: SoundingAgent, id: number, name: ShotName): Near => {
  const from = hearFrom(s, agent);
  return { id, near: closeness(from, carryOf(name)), pan: 0.7 * from.pan };
};

/** Whether this one has what makes the sound. */
function makes({ vehicle }: SoundingAgent, id: number, name: ShotName) {
  if (name === 'whistle') return true;
  return !OPEN.has(vehicle) && (name !== 'backBeep' || trait(id, 5) < BEEPERS);
}
