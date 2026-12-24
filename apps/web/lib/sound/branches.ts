import type { Surroundings } from '@atlas/renderer';
import { type Cry, heardAt } from './wild';

/** Those who drag a branch heave together at the first pull, and then at every so many. */
const HEAVES = 5;

/** The branches a storm breaks off: each cracks and comes down once, and rustles while it is dragged. */
export class Branches {
  /** Those there were at the last look, by their seed, and how many pulls at each were heard. */
  private known = new Map<number, number>();

  /** What is heard of them now. */
  step(s: Surroundings): Cry[] {
    const out: Cry[] = [];
    const known: typeof this.known = new Map();
    for (const agent of s.agents) {
      const { branch } = agent;
      // It is heard as it breaks, not as it shakes.
      if (!branch?.fallen) continue;
      const heard = this.known.get(branch.seed),
        { hauled = 0 } = branch;
      // One that lies there already has come down unheard.
      if (heard === undefined && branch.fallen < 1) out.push(...heardAt(s, agent, 'limbFall'));
      // With each pull as it is seen.
      if (hauled > (heard ?? 0)) {
        out.push(...heardAt(s, agent, 'limbDrag'));
        if (hauled % HEAVES === 1) out.push(...heardAt(s, agent, 'hup'));
      }
      known.set(branch.seed, hauled || (heard ?? 0));
    }
    this.known = known;
    return out;
  }
}
