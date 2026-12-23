/**
 * The wild animals that only the main thread knows (SPEC.md §4 "Wildlife"): egrets that go with a
 * carabao, frogs after rain, and bats at dusk. They are drawn with whoever the simulation shows, which
 * never hears of them: they come after everyone else in the list, and draw none of its random numbers.
 * Loaded by itself after the drawings.
 */
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import { Bats } from './bats';
import { Egrets } from './egrets';
import { Frogs } from './frogs';
import type { Chorus, LngLat, Troop, WildScene } from './scene';

export { MistTrail } from './mist-trail';

export class Wildlife {
  private frogs = new Frogs();
  private troops: readonly Troop[] = [new Egrets(), this.frogs, new Bats()];
  /** What the last `update` draws besides agents. */
  touches: readonly LiveTouch[] = [];

  /** The frame's agents, with the wild ones after them; the same list if there are none (`lifePass`). */
  update(scene: WildScene): VisibleAgent[] {
    let { agents } = scene;
    const touches: LiveTouch[] = [];
    for (const troop of this.troops) {
      const wild = troop.update(scene);
      const { changed, added } = wild;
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
  /** The visitor clicked there. */
  poke(at: LngLat) {
    for (const troop of this.troops) troop.poke?.(at);
  }
  clear() {
    this.touches = [];
    for (const troop of this.troops) troop.clear();
  }
}
