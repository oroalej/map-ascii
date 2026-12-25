/**
 * What goes on at a construction site and where a street gets new concrete (SPEC.md §4 "Street works"),
 * told from who and what is there.
 */
import type { SoundingAgent } from '@atlas/renderer';
import { around, metersBetween } from './view';

type Stage = NonNullable<SoundingAgent['works']>['stage'];

/** Whatever belongs to a building stands or works no farther than this from its middle, m. */
const SITE_M = 20;
/** What concrete is mixed for: the columns, and the floor that is cast on them. */
const POURS: ReadonlySet<Stage> = new Set<Stage>(['columns', 'slab']);
/** What those who pour a lane do, and how far off the mixer the farthest of them is, m. */
const TOOLS: ReadonlySet<SoundingAgent['work']> = new Set(['dig', 'rake', 'lean']);
const POUR_M = 25;
/** So long, s, the mixer turns with a batch, and then stands while it is emptied and filled. */
const BATCH = { turns: 45, stands: 25, eases: 2 } as const;

const buildingBy = (who: SoundingAgent, agents: readonly SoundingAgent[]) =>
  agents.find((at) => at.works?.kind === 'building' && metersBetween(at, who) < SITE_M);

/** What is being done on the building that someone works on, if it is one. */
const stageBy = (who: SoundingAgent, agents: readonly SoundingAgent[]): Stage =>
  buildingBy(who, agents)?.works?.stage;

/** What lies in a lane that gets new concrete while somebody has a hammer there. */
const HARD: ReadonlySet<string | undefined> = new Set(['mesh', 'slab']);
/** Whether a hammer lands on steel: on the bars of a building or of a lane, or on a chisel in its joints. */
export const onSteel = (who: SoundingAgent, agents: readonly SoundingAgent[]): boolean =>
  stageBy(who, agents) === 'steel' ||
  agents.some((at) => HARD.has(at.works?.kind) && metersBetween(at, who) < SITE_M);

/**
 * Whether a mixer has work: while they pour, and with somebody there, so not at night or in rain. At
 * times all of them walk to another place at once, with nobody at work for a moment.
 */
export function mixes(mixer: SoundingAgent, agents: readonly SoundingAgent[]): boolean {
  const building = buildingBy(mixer, agents);
  // Without one it is a lane they pour, where the mixer stands only on that day.
  if (!building)
    return agents.some(
      (who) => !who.builds && who.work && TOOLS.has(who.work) && metersBetween(who, mixer) < POUR_M,
    );
  return (
    POURS.has(building?.works?.stage) &&
    agents.some((who) => who.builds && who.people && metersBetween(who, building!) < SITE_M)
  );
}

/** How much it turns, 0-1, `seconds` into the sound: nothing that never stops is good to listen to. */
export const batch = (seconds: number) =>
  around(seconds % (BATCH.turns + BATCH.stands), 0, BATCH.turns, BATCH.eases);
