import type { DialogueAct, DialogueChoice, DialogueProfile } from '@atlas/shared';
import type { VisibleAgent } from '../simulate';

/** The lines of a storm's scenes, as a city's catalog may have them. */
export const STORM_LINES: readonly DialogueChoice[] = (
  [
    ['heave', 'push'],
    ['heave', 'pull'],
    ['rescue', 'call'],
    ['rescue', 'thanks'],
    ['power'],
  ] as const satisfies readonly (readonly [DialogueProfile, DialogueAct?])[]
).map(([profile, act]) => ({
  ...{ id: act ?? profile, kind: 'talk', profile, delivery: 'utterance', speakers: [0], turns: 1 },
  ...(act && { conditions: { act } }),
}));

/** The lines at a house fire: `fire-` and what whoever says it is at. */
export const FIRE_LINES: readonly DialogueChoice[] = (
  ['call', 'water', 'hose', 'thanks'] as const satisfies readonly DialogueAct[]
).map((act) => ({
  ...{ id: `fire-${act}`, kind: 'talk', profile: 'fire', delivery: 'utterance' },
  ...{ speakers: [0], turns: 1, conditions: { act } },
}));

/** One that has come up over somebody: when, s, who that is, and the line or the mood it shows. */
export type Bubble = { at: number; who: string; shows: string };

/** Writes down every bubble as it comes up, frame by frame. */
export class Bubbles {
  readonly all: Bubble[] = [];
  private readonly known = new Set<string>();

  look(agents: readonly VisibleAgent[], at: number) {
    for (const { speech, emoji, fieldLabel, vehicle, kind } of agents) {
      // Whoever says something shows nothing else.
      if (speech && emoji) throw new Error(`${speech.exchangeId} and ${emoji.mood} at once`);
      const id = speech?.id ?? emoji?.id;
      if (!id || this.known.has(id)) continue;
      this.known.add(id);
      this.all.push({
        at,
        who: fieldLabel ?? vehicle ?? kind,
        shows: speech?.exchangeId ?? emoji!.mood,
      });
    }
  }
  /** Those that show one of these. */
  of(...shows: string[]) {
    return this.all.filter((one) => shows.includes(one.shows));
  }
}
