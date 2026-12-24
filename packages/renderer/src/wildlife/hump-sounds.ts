/**
 * What is heard of a speed hump (life/humps.ts): a soft thump as the front wheels come down from it,
 * and another for the rear ones. The simulation says how high they are; here each is heard once.
 */
import type { Troop, Wild, WildCue, WildScene } from './scene';

/** Wheels count as up from so high on, and as down again under the other, of its full height. */
const UP = 0.8,
  DOWN = 0.45;

export class HumpSounds implements Troop {
  readonly today = true;
  /** Which of their axles are up now, front and rear, by who they are. */
  private up = new Map<number, [boolean, boolean]>();

  update({ agents }: WildScene): Wild {
    const cues: WildCue[] = [],
      up: typeof this.up = new Map();
    for (const { bump, inspectionId: id, lng, lat } of agents) {
      if (id === undefined) continue;
      const before = this.up.get(id);
      if (!bump) {
        // Off it altogether since the last look: that is where the last wheels came down.
        if (before?.[1]) cues.push({ kind: 'hump', id, lng, lat });
        continue;
      }
      const now = bump.map((high, axle) => {
        const was = !!before?.[axle];
        if (was && high < DOWN) cues.push({ kind: 'hump', id, lng, lat });
        return was ? high >= DOWN : high >= UP;
      }) as [boolean, boolean];
      up.set(id, now);
    }
    this.up = up;
    return cues.length ? { cues } : {};
  }
  clear() {
    this.up.clear();
  }
}
