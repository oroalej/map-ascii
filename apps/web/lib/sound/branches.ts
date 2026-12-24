import type { Surroundings } from '@atlas/renderer';
import { type Cry, heardAt, within } from './wild';

/** From one pull at a branch that is dragged to the next, s: each is over a second long. */
const PULLS = [1.2, 1.8] as const;
/** Those who drag it heave together at the first of them, and then at every so many. */
const HEAVES = 5;

/** The branches a storm breaks off: each cracks and comes down once, and rustles while it is dragged. */
export class Branches {
  /**
   * Those there were at the last look, by their seed: how many pulls at each were heard, and when the
   * next one is, s.
   */
  private known = new Map<number, { pulls: number; next: number }>();

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    const out: Cry[] = [];
    const known: typeof this.known = new Map();
    for (const agent of s.agents) {
      const { branch } = agent;
      // It is heard as it breaks, not as it shakes.
      if (!branch?.fallen) continue;
      let one = this.known.get(branch.seed);
      // One that lies there already has come down unheard.
      if (!one && branch.fallen < 1) out.push(...heardAt(s, agent, 'limbFall'));
      one ??= { pulls: 0, next: now };
      if (branch.hauled && now >= one.next) {
        out.push(...heardAt(s, agent, 'limbDrag'));
        if (one.pulls % HEAVES === 0) out.push(...heardAt(s, agent, 'hup'));
        one = { pulls: one.pulls + 1, next: now + within(PULLS) };
      }
      known.set(branch.seed, one);
    }
    this.known = known;
    return out;
  }
}
