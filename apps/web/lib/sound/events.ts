/** What the city's events sound like (SPEC.md §4 "Sound"): an impression, not a recording. */
import type { Surroundings } from '@atlas/renderer';
import type { LoopName, ShotName } from './synth';

type EventKind = NonNullable<Surroundings['event']>;

/**
 * What is heard in turns through an event, each for so many seconds, and what is called out now
 * and then, times a minute in the thick of it.
 */
export const EVENTS: Record<
  EventKind,
  { turns: readonly (readonly [LoopName, number])[]; calls: Partial<Record<ShotName, number>> }
> = {
  procession: {
    turns: [
      ['devotees', 48],
      ['rosary', 45],
    ],
    calls: { viva: 4 },
  },
  fluvial: {
    turns: [
      ['rosary', 45],
      ['devotees', 48],
    ],
    calls: { viva: 5 },
  },
  parade: {
    turns: [
      ['march', 40],
      ['drums', 16],
    ],
    calls: { cheer: 4, applause: 2 },
  },
  mass: {
    turns: [
      ['openMass', 56],
      ['devotees', 38],
    ],
    calls: { amen: 1.4, handbells: 0.5 },
  },
};
/** What takes turns at any event. */
export const TURNS: ReadonlySet<string> = new Set(
  Object.values(EVENTS).flatMap(({ turns }) => turns.map(([name]) => name)),
);

/** Whose turn it is `seconds` into the sound. What is far fainter than the others waits. */
export function turnAt(
  event: EventKind,
  seconds: number,
  heard: ReadonlyMap<string, { power: number }>,
): LoopName | undefined {
  const power = (name: string) => heard.get(name)?.power ?? 0;
  const loudest = Math.max(...EVENTS[event].turns.map(([name]) => power(name)));
  const turns = EVENTS[event].turns.filter(([name]) => power(name) > 0.2 * loudest);
  let left = seconds % turns.reduce((sum, [, length]) => sum + length, 0);
  for (const [name, length] of turns) if ((left -= length) < 0) return name;
}

/** What a crowd at this event answers a click with. */
export const cheerOf = (event: EventKind | undefined): ShotName =>
  event === 'mass' ? 'amen' : event === 'procession' || event === 'fluvial' ? 'viva' : 'cheer';
