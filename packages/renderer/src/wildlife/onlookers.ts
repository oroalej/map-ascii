/**
 * Whoever sees or gets what the wind and the wheels stir up in the street and shows what they think of
 * it, in a bubble: the leaves that spin (leaf-whirls.ts), the dust (dust-trails.ts), the mud
 * (mud-tracks.ts). It is one at a time, now and then, and nobody who has something else on their mind.
 */
import { localMetricProjection, METERS_PER_DEGREE, type EmojiMood } from '@atlas/shared';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import type { LngLat, WildScene } from './scene';

export const ONLOOKERS = {
  /** They take so long to notice, and show it for so long, s. */
  after: 0.4,
  shows: 2.6,
  /** Until somebody else in the view does, and until the same one may again, s. */
  rests: 8,
  own: 50,
} as const;
const TAG = 611;

/** How far from where it happened they may be, m, how many of them show it, 0-1, and who can at all. */
type Ask = { reach: number; chance: number; who?: (agent: VisibleAgent) => boolean };
type Shown = {
  id: number;
  subject: 'person' | 'driver';
  name: string;
  from: number;
  until: number;
};

export const idOf = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;
/** Whether they have nothing else to show or say. */
export const free = (agent: VisibleAgent) =>
  !agent.aboard && !agent.emoji && !agent.speech && !agent.prop && !agent.event && idOf(agent) !== undefined; // prettier-ignore
/** Somebody on foot who may show that they have seen something: an animal on the ground is none. */
export const onFoot = (agent: VisibleAgent) =>
  agent.kind === 'person' && agent.vehicle !== 'carabao' && free(agent);
/** The same for whoever rides in the open, with nothing between them and the street. */
export const inTheOpen = (agent: VisibleAgent) =>
  onFoot(agent) || (OPEN.has(agent.vehicle) && !agent.parked && free(agent));
const OPEN = new Set<VisibleAgent['vehicle']>(['motorcycle', 'tricycle', 'bicycle', 'pedicab']);

export class Onlookers {
  private shown: Shown[] = [];
  /** Until when who has been asked is left alone, and until when everybody is, s. */
  private readonly rests = new Map<number, number>();
  private rested = -Infinity;
  private serial = 0;

  constructor(private readonly mood: EmojiMood) {}

  /** Something happened at a place: the nearest one there may show it. Whether there is anybody. */
  ask({ agents, clock }: WildScene, at: LngLat, { reach, chance, who = onFoot }: Ask): boolean {
    if (clock < this.rested) return false;
    let nearest = reach,
      found: VisibleAgent | undefined;
    const { to } = localMetricProjection([...at]);
    for (const agent of agents) {
      if (Math.abs(agent.lat - at[1]) * METERS_PER_DEGREE > reach || !who(agent)) continue;
      const far = Math.hypot(...to([agent.lng, agent.lat]));
      if (far >= nearest || clock < (this.rests.get(idOf(agent)!) ?? -Infinity)) continue;
      [nearest, found] = [far, agent];
    }
    if (!found) return false;
    const id = idOf(found)!;
    for (const [one, until] of this.rests) if (until <= clock) this.rests.delete(one);
    this.rests.set(id, clock + ONLOOKERS.own);
    if (sample(id, ++this.serial, TAG) >= chance) return true;
    this.rested = clock + ONLOOKERS.rests;
    const from = clock + ONLOOKERS.after;
    this.shown.push({
      ...{ id, subject: found.kind === 'person' ? 'person' : 'driver' },
      ...{ name: `${this.mood}/${this.serial}`, from, until: from + ONLOOKERS.shows },
    });
    return true;
  }

  /** The agents who show it now, by where they are in the scene's list, if any do. */
  show({ agents, clock }: WildScene): Map<number, VisibleAgent> | undefined {
    if (!this.shown.length) return;
    this.shown = this.shown.filter(({ until }) => clock < until);
    let changed: Map<number, VisibleAgent> | undefined;
    for (const { id, subject, name, from } of this.shown) {
      if (clock < from) continue;
      const i = agents.findIndex((agent) => idOf(agent) === id && free(agent));
      if (i < 0) continue;
      const emoji = { id: name, subject, mood: this.mood } as const;
      (changed ??= new Map()).set(i, { ...agents[i]!, emoji });
    }
    return changed;
  }

  clear(): void {
    this.shown = [];
    this.rests.clear();
    this.rested = -Infinity;
  }
}
