/**
 * Several kinds of animals or people that the simulation never hears of, one after the other: whoever
 * they add comes after everyone else in the frame's list (wildlife/index.ts, grounds/index.ts).
 */
import type { ClassRead, Seen } from '../in-view';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import type { LngLat, Troop, WildCue, WildScene } from './scene';

/** How long those on the river wait at most for the screen to be read with its new banks, s. */
const TURNS = 1;

export abstract class Troops {
  /** What the last `update` draws besides agents. */
  touches: readonly LiveTouch[] = [];
  /** And how fast those of its agents may go that fly or run, m/s (pacing.ts `outpacesIdle`). */
  fastest = 0;
  /** What was heard in it, and what the legend lists of its touches. */
  cues: readonly WildCue[] = [];
  seen: readonly Seen[] = [];
  protected abstract readonly troops: readonly Troop[];
  /** How high the rivers stood in the last frame; and what had been read of the screen by then. */
  private river: number | undefined;
  private before: { read: ClassRead | undefined; since: number } | undefined;

  /** The frame's agents, with the wild ones after them; the same list if there are none (`lifePass`). */
  update(scene: WildScene): VisibleAgent[] {
    let { agents } = scene;
    if (scene.quiet) {
      this.clear();
      return agents;
    }
    // Each has those before it among everyone else: a boat of theirs is in the way like any other.
    let now = scene;
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const seen: Seen[] = [];
    this.fastest = 0;
    const turns = this.turns(scene);
    for (const troop of this.troops) {
      if (turns && troop.afloat) continue;
      if (scene.past && troop.today) {
        troop.clear();
        continue;
      }
      const wild = troop.update(now);
      const { changed, added, fastest = 0 } = wild;
      this.fastest = Math.max(this.fastest, fastest);
      if (wild.cues) cues.push(...wild.cues);
      if (wild.seen) seen.push(...wild.seen);
      if (agents === scene.agents && (changed?.size || added?.length)) agents = [...agents];
      changed?.forEach((agent, i) => (agents[i] = agent));
      if (added?.length) agents.push(...added);
      if (wild.touches) touches.push(...wild.touches);
      if (agents !== now.agents) now = { ...scene, agents };
    }
    this.touches = touches;
    this.cues = cues;
    this.seen = seen;
    return agents;
  }
  /**
   * Whether the rivers have risen or fallen and are not yet known as they are on screen now. Whoever is
   * on them goes with the water they were on, and is found anew where it ends now.
   */
  private turns({ river = 0, read, time }: WildScene): boolean {
    if (river !== this.river) {
      if (this.river !== undefined) {
        for (const troop of this.troops) if (troop.afloat) troop.clear();
        this.before = { read, since: time };
      }
      this.river = river;
    }
    const { before } = this;
    if (before && (read !== before.read || Math.abs(time - before.since) > TURNS))
      this.before = undefined;
    return !!this.before;
  }
  /** The visitor clicked there. */
  poke(at: LngLat) {
    for (const troop of this.troops) troop.poke?.(at);
  }
  clear() {
    this.touches = this.cues = this.seen = [];
    this.fastest = 0;
    for (const troop of this.troops) troop.clear();
  }
}
