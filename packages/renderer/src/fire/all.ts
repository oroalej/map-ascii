/**
 * All the fires on the map: the one that begins by itself now and then (fires.ts), and those a visitor
 * sets with a click (atlas/tools.ts). Each has its own fire trucks, light, smoke and sounds.
 */
import type { FireCall, FireReceipt } from '../life/fire-call';
import { localMetricProjection } from '@atlas/shared';
import type { SightScene } from '../storm/sights';
import type { SoundingPlace } from '../surroundings';
import type { LiveTouch } from '../touch/touches';
import type { FireLight, House, LngLat } from './blaze';
import { type clickedHouse, onHouse } from './clicked';
import { Fires, type FireGrid, type FireScene } from './fires';
import { FireSight } from './sight';

/** So many places burn at a time: each of them sends for two trucks, and has smoke and light of its own. */
export const FIRE_PLACES = 4;
/** A house so near to one that burns, m from middle to middle, is for the crew that is there already. */
const BESIDE = 26;

type Place = { fires: Fires; sight: FireSight };
/** What a click did: a house `caught` fire, it `burns` already, there are as many as can be, or there is `none` to burn there. */
export type Lit = 'caught' | 'burns' | 'full' | 'none';

export class AllFires {
  /** The first is where one begins by itself. */
  private readonly places: Place[] = [];

  constructor(
    private readonly grid: FireGrid & {
      /** What is there to burn at a place, or so many m from it. */
      under: (at: LngLat, reach: number) => ReturnType<typeof clickedHouse>;
    },
  ) {
    this.add();
  }
  private add(): Place {
    const { places, grid } = this;
    const fires: Fires = new Fires(grid, places.length, (id) =>
      places.some((other) => other.fires !== fires && other.fires.has(id)),
    );
    // Water is for whatever burns nearest to where it comes down.
    const far = (place: Place, at: LngLat) =>
      Math.min(...place.fires.blazes.map(({ house }) => Math.hypot(...localMetricProjection(house.at).to(at)))); // prettier-ignore
    const sight = new FireSight(
      fires,
      places.length,
      (at) => places.every((other) => other === place || far(other, at) >= far(place, at)),
      () => places.filter((other) => other.fires.blaze).length > 1,
    );
    const place: Place = { fires, sight };
    places.push(place);
    return place;
  }

  get burning() {
    return this.places.some(({ fires }) => fires.burning);
  }
  /** Whether there is anything of one left to see. */
  get any() {
    return this.places.some(({ fires }) => fires.blaze);
  }
  /** What the simulation is told of them. */
  get calls(): readonly FireCall[] {
    return this.places.flatMap(({ fires: { call } }) => (call ? [call] : []));
  }
  /** What each of them shines on. */
  get lights(): readonly FireLight[] {
    return this.places.flatMap(({ fires: { light } }) => (light ? [light] : []));
  }
  get sounding(): readonly SoundingPlace[] {
    return this.places.flatMap(({ sight }) => sight.places);
  }

  step(scene: Omit<FireScene, 'receipt'> & { receipts?: readonly FireReceipt[] | undefined }) {
    const { receipts, ...rest } = scene;
    this.places.forEach(({ fires }, i) => {
      if (i && !fires.blaze) return;
      // None begins by itself while another burns.
      const quiet = rest.quiet && !this.places.some((place, k) => k !== i && place.fires.burning);
      fires.step({ ...rest, quiet, receipt: receipts?.find(({ id }) => fires.hears(id)) });
    });
  }

  /** Someone clicked a place to set it alight. */
  light(at: LngLat, reach: number, scene: Pick<FireScene, 'time' | 'wind'>): Lit {
    const found = this.grid.under(at, reach);
    if (!found) return 'none';
    const { house, seat } = found;
    const { places } = this;
    const its = places.find(({ fires }) => fires.has(house.id));
    if (its) {
      // Burnt down already: only once nothing else burns there its crew can come for it again.
      if (its.fires.burning) return 'burns';
      its.fires.ignite(house, seat, scene);
      return 'caught';
    }
    if (places.some(({ fires }) => fires.blazes.some((one) => one.out === undefined && onHouse(one.house, at, 0.5)))) return 'burns'; // prettier-ignore
    const far = ({ at }: House) => Math.hypot(...localMetricProjection(house.at).to(at));
    const beside = places.find(({ fires }) => fires.room && far(fires.blaze!.house) <= BESIDE);
    if (beside) return beside.fires.join(house, seat, scene.wind) ? 'caught' : 'burns';
    const idle = places
      .filter(({ fires }) => !fires.burning)
      .sort((a, b) => (b.fires.rested > a.fires.rested ? 1 : -1))[0];
    if (idle && (!idle.fires.blaze || places.length === FIRE_PLACES)) {
      idle.fires.ignite(house, seat, scene);
      return 'caught';
    }
    if (places.length === FIRE_PLACES) return 'full';
    this.add().fires.ignite(house, seat, scene);
    return 'caught';
  }

  /** What shows of all of them in this frame. */
  see(scene: SightScene): readonly LiveTouch[] {
    return this.any ? this.places.flatMap(({ sight }) => sight.step(scene)) : (this.forget(), []);
  }
  labelAt(at: LngLat, wide: number) {
    for (const { sight } of this.places) {
      const label = sight.labelAt(at, wide);
      if (label) return label;
    }
  }
  /** Nothing of them shows. */
  forget() {
    for (const { sight } of this.places) sight.clear();
  }
  clear() {
    for (const { fires } of this.places) fires.clear();
    this.forget();
  }
}
