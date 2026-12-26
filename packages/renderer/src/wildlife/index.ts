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
import type { Chorus, Swarm, Troop } from './scene';
import { Startled } from './startled';
import { Swallows } from './swallows';
import { TownSwallows } from './town-swallows';
import { Termites, type LampSwarm } from './termites';
import { Tips } from './tips';
import { Troops } from './troops';
import { Wallow } from './wallow';

export { MistTrail } from './mist-trail';

export class Wildlife extends Troops {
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
  protected readonly troops: readonly Troop[];
  constructor(troops?: readonly Troop[]) {
    super();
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
}
