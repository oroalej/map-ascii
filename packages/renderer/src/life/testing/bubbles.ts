import type { DialogueAct, DialogueChoice, DialogueProfile } from '@atlas/shared';
import type { VisibleAgent } from '../simulate';

/** The lines that only a scene asks for, as a city's catalog may have them; the id is the act. */
const linesOf = (scenes: readonly (readonly [DialogueProfile, DialogueAct?])[]) =>
  scenes.map(([profile, act]): DialogueChoice => ({
    ...{ id: act ?? profile, kind: 'talk', profile, delivery: 'utterance' },
    ...{ speakers: [0], turns: 1 },
    ...(act && { conditions: { act } }),
  }));
/** Those of a storm. */
export const STORM_LINES = linesOf([
  ['heave', 'push'],
  ['heave', 'pull'],
  ['rescue', 'call'],
  ['rescue', 'thanks'],
  ['power'],
  ['flood'],
  ['drain'],
  ['waves'],
]);
/** Those of whoever directs traffic where the lights are out. */
export const JUNCTION_LINES = linesOf([['junction', 'stop'], ['junction', 'go'], ['power']]);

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
