/** Whoever the visitor holds, pets or carries, as the main thread and the simulation tell each other. */
import type { VisibleAgent } from './simulate';

export type HoldAct = 'pet' | 'lift';

/** Sent with every step from the moment something is held until the simulation says it is over. */
export type LifeHold = {
  /** New for every hold. */
  id: number;
  act: HoldAct;
  /** Their `inspectionId`. */
  who: number;
  /** The ground under them now, [lng, lat]. */
  at: readonly [number, number];
  pointer: string;
  /** Let go here, or put back where they came from. */
  done?: 'down' | 'back';
};

/** What the visitor does to the simulated city just now, besides clicking (`LifeWorld.step`). */
export type VisitorActs = { hold?: LifeHold };

const LIGHT = new Set<VisibleAgent['vehicle']>(['tricycle', 'motorcycle', 'bicycle']);

/** What holding on to them does: animals are petted, and whoever is light enough is picked up. */
export function holdOf(agent: VisibleAgent): HoldAct | undefined {
  if (agent.inspectionId === undefined) return;
  if (agent.kind === 'cat' || agent.kind === 'dog') return 'pet';
  if (agent.parked || agent.event || agent.eventScenery || agent.aboard) return;
  if (agent.prop || agent.line || agent.consist !== undefined) return;
  if (agent.kind === 'vehicle' ? LIGHT.has(agent.vehicle) : agent.kind === 'person') return 'lift';
}
