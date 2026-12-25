/**
 * The wild animals that only the main thread knows (SPEC.md §4 "Wildlife"): egrets that go with a
 * carabao, frogs after rain, a flock of swallows at sunset, bats at dusk and winged termites round the
 * streetlights; and the small scenes around them: carabaos that bathe, fishers in their boats, boats
 * that are tied by the banks, carabaos and ducks that swim there, water hyacinths on the river and who
 * clears them away, petals, leaves and branches in the water, the leaves that bamboo drops there, pigeons
 * that are fed at a plaza, and what the trees do through the year: showers of leaves, the fluff of
 * kapoks, birds that come home. They are drawn with whoever the simulation shows, which never hears of
 * them: they come after everyone else in the list, and draw none of its random numbers. Loaded by itself after the drawings.
 */
import type { ClassRead, Seen } from '../in-view';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import { Bamboo } from './bamboo';
import { Bats } from './bats';
import { Clearers } from './clearers';
import { DustTrails } from './dust-trails';
import { Egrets } from './egrets';
import { Fishers } from './fishers';
import { KapokFluff } from './fluff';
import { TreeTalk } from './tree-talk';
import { Frogs } from './frogs';
import { HerdCrossing } from './herd-crossing';
import { HoleSounds } from './hole-sounds';
import { Bridges } from './bridges';
import { HumpSounds } from './hump-sounds';
import { Hyacinths } from './hyacinths';
import { LeafShowers } from './leaf-showers';
import { LeafWakes } from './leaf-wakes';
import { LeafWhirls } from './leaf-whirls';
import { MudTracks } from './mud-tracks';
import { Listening } from './listening';
import { Moorings } from './moorings';
import { Pigeons } from './pigeons';
import { Rafts } from './rafts';
import { RiverDucks } from './river-ducks';
import { LotCutters } from './lot-cutters';
import { RoofSweeps } from './roof-sweeps';
import { Roosting } from './roosting';
import type { Chorus, LngLat, Swarm, Troop, WildCue, WildScene } from './scene';
import { Startled } from './startled';
import { Swallows } from './swallows';
import { TownSwallows } from './town-swallows';
import { Termites, type LampSwarm } from './termites';
import { Tips } from './tips';
import { Wallow } from './wallow';

export { MistTrail } from './mist-trail';

/** How long those on the river wait at most for the screen to be read with its new banks, s. */
const TURNS = 1;

export class Wildlife {
  private frogs = new Frogs();
  private swallows = new Swallows();
  private townSwallows = new TownSwallows();
  private roosting = new Roosting();
  /** Where vehicles have been through the leaves along the curbs. */
  readonly leaves = new LeafWakes();
  /** Who cuts the empty lots, and which are cut. */
  readonly lots = new LotCutters();
  /** What tires have brought from the dirt roads. */
  readonly mud = new MudTracks();
  /** What bangs, for whoever is startled by it. */
  readonly listening = new Listening();
  private termites = new Termites();
  /** What the last `update` draws besides agents. */
  touches: readonly LiveTouch[] = [];
  /** And how fast those of its agents may go that fly or run, m/s (pacing.ts `outpacesIdle`). */
  fastest = 0;
  /** What was heard in it, and what the legend lists of its touches. */
  cues: readonly WildCue[] = [];
  seen: readonly Seen[] = [];
  private readonly troops: readonly Troop[];
  /** How high the rivers stood in the last frame; and what had been read of the screen by then. */
  private river: number | undefined;
  private before: { read: ClassRead | undefined; since: number } | undefined;
  constructor(troops?: readonly Troop[]) {
    this.troops = troops ?? [
      new Egrets(),
      this.frogs,
      this.swallows,
      this.townSwallows,
      new Bats(),
      this.termites,
      // After the egrets, which keep to carabaos that walk.
      new Wallow(),
      // Before the fishers, who keep off boats that lie there already.
      new Moorings(),
      new Fishers(),
      new Clearers(),
      // After all the boats that lie there, and before what they push aside.
      new HerdCrossing(),
      new RiverDucks(),
      // After those, whose boats push them aside like any other.
      new Hyacinths(),
      new Rafts(),
      new Tips(),
      new Bamboo(),
      new Pigeons(),
      new HoleSounds(),
      new HumpSounds(),
      new Bridges(),
      this.leaves,
      // After the wakes, which know where fewer leaves lie for a while.
      new LeafWhirls((at, reach) => this.leaves.lift(at, reach)),
      new RoofSweeps((at, reach) => this.leaves.lift(at, reach)),
      this.lots,
      this.mud,
      new DustTrails(),
      new LeafShowers(),
      new KapokFluff(),
      new TreeTalk(),
      this.roosting,
      new Startled(),
    ];
  }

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
  get chorus(): Chorus {
    return this.frogs.chorus;
  }
  get swarms(): readonly Swarm[] {
    const { swallows, townSwallows, roosting } = this;
    const all = [swallows.swarms, townSwallows.swarms, roosting.swarms].filter((one) => one.length);
    return all.length > 1 ? all.flat() : (all[0] ?? []);
  }
  /** The streetlights with winged termites round them; the same list while nothing about them has changed. */
  get lampSwarms(): readonly LampSwarm[] {
    return this.termites.swarms;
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
