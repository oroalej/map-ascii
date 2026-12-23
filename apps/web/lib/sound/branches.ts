import type { Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN } from './mix';
import type { ShotName } from './synth';
import { closeness, fade, hearFrom, nearness } from './view';
import { type Cry, within } from './wild';

/** From one pull at a branch that is dragged to the next, s: each is over a second long. */
const PULLS = [1.2, 1.8] as const;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;

/** The branches a storm breaks off: each cracks and comes down once, and rustles while it is dragged. */
export class Branches {
  /** Those there were at the last look, by their seed, and when the next pull at each is heard, s. */
  private known = new Map<number, number>();

  /** What is heard of them at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    const out: Cry[] = [];
    const known: typeof this.known = new Map();
    for (const agent of s.agents) {
      const { branch } = agent;
      if (!branch) continue;
      const hear = (name: ShotName) => {
        const from = hearFrom(s, agent);
        const near = closeness(from, carryOf(name));
        const gain = SHOT_GAIN[name] * nearness(s.zoom) * fade(near);
        const rate = 0.93 + 0.14 * Math.random();
        if (gain > FAINT) out.push({ name, rate, level: { gain, pan: 0.7 * from.pan, near } });
      };
      let pulls = this.known.get(branch.seed);
      // One that lies there already has come down unheard.
      if (pulls === undefined && branch.fallen < 1) hear('limbFall');
      pulls ??= now;
      if (branch.hauled && now >= pulls) {
        hear('limbDrag');
        pulls = now + within(PULLS);
      }
      known.set(branch.seed, pulls);
    }
    this.known = known;
    return out;
  }
}
