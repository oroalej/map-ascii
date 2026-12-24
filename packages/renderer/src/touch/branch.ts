/**
 * A branch that breaks off in a storm (life/branches.ts): its tree swings as if someone had clicked it
 * (touch/tree.ts), and loses some of its leaves on the side where the branch comes down.
 */
import { drawSeedOf, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { characterMeters } from './ink';
import type { Touch, TouchScene } from './touches';
import { leaf, SHAKE, swing } from './tree';

/** How many leaves come off with it, and how much of its crown they come from. */
const LEAVES = { count: 14, share: 0.55 } as const;
/** They are all green, whatever its flowers. */
const GREEN = { petals: 0, petal: 0, turned: 0, turning: 0 } as const;
const METERS_PER_DEGREE = 111_320;

export class Breaking {
  /** The trees that have had their turn with the branches that are falling now. */
  private done = new Set<number>();

  /** What there is to see of those that have just begun to fall. */
  touches(agents: readonly VisibleAgent[], scene: Pick<TouchScene, 'zoom' | 'wind'>): Touch[] {
    const out: Touch[] = [],
      falling = new Set<number>();
    for (const { branch, lng, lat } of agents) {
      if (!branch || branch.fallen >= 1) continue;
      const { seed, tree, crown } = branch;
      const id = drawSeedOf(seed, 0);
      falling.add(id);
      if (this.done.has(id)) continue;
      const east = (lng - tree[0]) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
        south = (tree[1] - lat) * METERS_PER_DEGREE;
      const far = Math.hypot(east, south) || 1;
      const middle = {
        east: (east / far) * crown * LEAVES.share,
        south: (south / far) * crown * LEAVES.share,
        radius: crown * LEAVES.share,
      };
      const [wide] = characterMeters({ at: tree }, scene);
      const parts = Array.from({ length: LEAVES.count }, (_, i) =>
        leaf(middle, scene, wide, (i + sample(seed, i, 151)) / LEAVES.count, GREEN, (k) =>
          sample(seed, 20 * i + k, 152),
        ),
      );
      const first = east < 0 ? -1 : 1;
      out.push(
        { at: tree, seconds: SHAKE.seconds, layer: 'over', shake: (age) => first * swing(age) },
        {
          at: tree,
          seconds: Math.max(...parts.map(({ until }) => until)),
          layer: 'over',
          draw(pen) {
            for (const part of parts) part.draw(pen);
          },
        },
      );
    }
    // The same tree may lose another one later.
    this.done = falling;
    return out;
  }
}
