/**
 * A branch that breaks off in a storm (life/branches.ts): its tree swings as if someone had clicked it
 * (touch/tree.ts), and loses some of its leaves on the side where the branch comes down; and more of
 * them fly up from the branch as it hits the street. Off one that a visitor has shaken loose the birds
 * fly too that sat on it.
 */
import { drawSeedOf, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import type { Touch, TouchScene } from './touches';
import { between, characterMeters } from './ink';
import { BIRDS, type Crown, flushed, leaf, type Part, SHAKE, swing } from './tree';

/** How many leaves come off with it, and how much of its crown they come from; and how many as it lands. */
const LEAVES = { count: 14, share: 0.55, lands: 9 } as const;
/** They are all green, whatever its flowers. */
const GREEN = { petals: 0, petal: 0, turned: 0, turning: 0, fresh: 0, young: 0 } as const;
const METERS_PER_DEGREE = 111_320;

export class Breaking {
  /** The trees that have had their turn with the branches that are falling now. */
  private done = new Set<number>();

  /** What there is to see of those that have just begun to break, or have just come down. */
  touches(agents: readonly VisibleAgent[], scene: Pick<TouchScene, 'zoom' | 'wind'>): Touch[] {
    const out: Touch[] = [],
      falling = new Set<number>();
    for (const { branch, lng, lat } of agents) {
      if (!branch) continue;
      const { seed, tree, crown, length, shaken } = branch;
      const id = drawSeedOf(seed, 0),
        was = this.done.has(id);
      const leaves = (at: Touch['at'], from: Crown, count: number, birds = 0): Touch => {
        const [wide] = characterMeters({ at }, scene);
        const parts: Part[] = Array.from({ length: count }, (_, i) =>
          leaf(from, scene, wide, (i + sample(seed, i, 151)) / count, GREEN, (k) =>
            sample(seed, 20 * i + k, 152),
          ),
        );
        for (let i = 0; i < birds; i++) {
          const turn = ((i + sample(seed, i, 157)) * 2 * Math.PI) / birds;
          parts.push(flushed(from, turn, (k) => sample(seed, 20 * i + k, 158)));
        }
        return {
          at,
          seconds: Math.max(...parts.map(({ until }) => until)),
          layer: 'over',
          glides: 'apart',
          draw(pen) {
            for (const part of parts) part.draw(pen);
          },
        };
      };
      if (branch.fallen >= 1) {
        // They fly off its rim, so that it stays plain to see.
        if (was)
          out.push(leaves([lng, lat], { east: 0, south: 0, radius: length / 2 }, LEAVES.lands));
        continue;
      }
      falling.add(id);
      if (was) continue;
      const east = (lng - tree[0]) * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180),
        south = (tree[1] - lat) * METERS_PER_DEGREE;
      const radius = crown * LEAVES.share,
        share = radius / (Math.hypot(east, south) || 1);
      const first = east < 0 ? -1 : 1;
      const birds = shaken ? Math.round(between(BIRDS.count, sample(seed, 0, 159))) : 0;
      out.push(
        { at: tree, seconds: SHAKE.seconds, layer: 'over', shake: (age) => first * swing(age) },
        leaves(tree, { east: east * share, south: south * share, radius }, LEAVES.count, birds),
      );
    }
    // The same tree may lose another one later.
    this.done = falling;
    return out;
  }
}
