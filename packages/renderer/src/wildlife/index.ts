/**
 * The wild animals that only the main thread knows (SPEC.md §4 "Wildlife"): egrets that go with a
 * carabao, frogs after rain, a flock of swallows at sunset, and bats at dusk. They are drawn with
 * whoever the simulation shows, which never hears of them: they come after everyone else in the list,
 * and draw none of its random numbers. Loaded by itself after the drawings.
 */
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import { Bats } from './bats';
import { Egrets } from './egrets';
import { Flocks } from './flock';
import { Frogs } from './frogs';
import type { Chorus, LngLat, Swarm, Troop, WildScene } from './scene';

export { MistTrail } from './mist-trail';

export class Wildlife {
  private frogs = new Frogs();
  private flocks = new Flocks();
  private troops: readonly Troop[] = [new Egrets(), this.frogs, this.flocks, new Bats()];
  /** What the last `update` draws besides agents. */
  touches: readonly LiveTouch[] = [];
  /** And how fast those of its agents may go that are in the air, m/s (pacing.ts `outpacesIdle`). */
  fastest = 0;

  /** The frame's agents, with the wild ones after them; the same list if there are none (`lifePass`). */
  update(scene: WildScene): VisibleAgent[] {
    let { agents } = scene;
    const touches: LiveTouch[] = [];
    this.fastest = 0;
    for (const troop of this.troops) {
      const wild = troop.update(scene);
      const { changed, added, fastest = 0 } = wild;
      this.fastest = Math.max(this.fastest, fastest);
      if (agents === scene.agents && (changed?.size || added?.length)) agents = [...agents];
      changed?.forEach((agent, i) => (agents[i] = agent));
      if (added?.length) agents.push(...added);
      if (wild.touches) touches.push(...wild.touches);
    }
    this.touches = touches;
    return agents;
  }
  get chorus(): Chorus {
    return this.frogs.chorus;
  }
  get swarms(): readonly Swarm[] {
    return this.flocks.swarms;
  }
  /** The visitor clicked there. */
  poke(at: LngLat) {
    for (const troop of this.troops) troop.poke?.(at);
  }
  clear() {
    this.touches = [];
    this.fastest = 0;
    for (const troop of this.troops) troop.clear();
  }
}
