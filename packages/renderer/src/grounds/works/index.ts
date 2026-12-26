/**
 * What stands at a factory, along the barns of a farm and the like (`Grounds.works`, SPEC.md §4 "Fans,
 * silos and steam"): fans that turn on the roofs, vents that steam, silos, crates and heaps of gravel
 * with the belts that feed them (raise.ts), a truck that is loaded and tips (haul.ts), somebody who
 * goes round it by day, and what is parked there. Its lamps are streetlights of the tiles (raster/grounds.ts).
 */
import type { Works } from '@atlas/shared';
import type { Drawing } from '../../drawings/frame';
import { drawUprights, tileAround, Uprights } from '../../drawings/upright';
import { meet, type Box, type Ground, type Spot } from '../../fields/land';
import { Way } from '../../fields/way';
import { drawSeedOf } from '../../life/exhaust';
import { hashString } from '../../life/random';
import type { VisibleAgent } from '../../life/simulate';
import { Paint, VEHICLES } from '../../life/vehicles';
import { leanAt, type Lean } from '../../rise/lean';
import { Plume, viewFrom } from '../../rise/plume';
import type { SoundingPlace } from '../../surroundings';
import { raisedOf } from '../../tilt';
import type { LiveTouch } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { viewOf } from '../drawing';
import { KEEPER, Keepers } from '../keepers';
import { around } from '../sheet';
import { Hauler } from './haul';
import { WORKS_PICTURES, type WorksPicture } from './pictures';
import { placesOf, raiseWorks } from './raise';
import { Steam } from './steam';

/** Up to how much ground a character covers, m, a fan is there; a silo; and steam. */
export const WORKS = { near: 2.6, far: 4, steam: 3.2 } as const;
/** How far out of its place what stands there may be seen where the map leans, m, and how far its steam reaches. */
const LEANS = 15;
const DRIFTS = 40;
/** So long out of sight and its steam starts anew, s. */
const LOST = 2;
/** Nobody drives for longer than so at once, s. */
const STRIDE = 0.25;
/** So many fans in a row are as loud as it gets. */
const LOUD = 12;
const FLAT: Lean = { from: [0, 0], larger: () => 1, out: 1 };
const TAG = 0x4a11;

type Site = {
  works: Works;
  seed: number;
  box: Box;
  round?: Way;
  /** Where its vents are, in the middle of them, and how high, m. */
  steam?: { all: Steam; plume: Plume; middle: Spot; high: number };
  haul?: Hauler;
  parked: readonly VisibleAgent[];
  /** What is heard of it; all but the fans only while somebody works. */
  hums: readonly { of: 'fan' | 'vent' | 'belt'; place: SoundingPlace }[];
  belts: boolean;
};

export class AtWorks implements Troop {
  places: readonly SoundingPlace[] = [];
  private readonly sites: readonly Site[];
  /** By how close the map is, and at which sites somebody works. */
  private readonly lists = new Map<string, Uprights<WorksPicture>>();
  /** One digit for each site that has belts: whether they run. */
  private running = '';
  private readonly rounds: Keepers;
  private poked: LngLat | undefined;
  private last: number | undefined;

  constructor(
    works: readonly Works[],
    private readonly ground: Ground,
  ) {
    this.rounds = new Keepers(ground);
    this.sites = works.map((one) => this.siteOf(one));
  }

  private siteOf(works: Works): Site {
    const { ground } = this,
      { id, things, round, parked, haul } = works,
      seed = hashString(id) >>> 0;
    const all = things.map((thing) => ({ thing, at: placesOf(thing, ground) }));
    const vents = all.filter(({ thing }) => thing.kind === 'vent'),
      mouths = vents.flatMap(({ at }) => at);
    const box = around([...all.flatMap(({ at }) => at), ...[...parked.map(({ at }) => at), ...(haul?.there ?? []), ...(haul?.home ?? [])].map(([lng, lat]) => ground.meters([lng, lat]))], LEANS); // prettier-ignore
    const mean = (spots: readonly Spot[]): Spot => {
      const [x, y] = spots.reduce(([a, b], [x, y]) => [a + x, b + y], [0, 0]);
      return [x / spots.length, y / spots.length];
    };
    return {
      ...{ works, seed, box, belts: things.some(({ kind }) => kind === 'belt') },
      ...(round && { round: new Way([...round, round[0]!].map((at) => ground.meters(at))) }),
      ...(mouths.length && {
        steam: {
          ...{ all: new Steam(mouths, seed), plume: new Plume(), middle: mean(mouths) },
          high: Math.max(...vents.map(({ thing }) => thing.on + thing.high)),
        },
      }),
      ...(haul && { haul: new Hauler(haul, ground, seed) }),
      parked: parked.map(({ craft, at: [lng, lat, way], paint }, i): VisibleAgent => {
        const at = ground.meters([lng, lat]), [x, y] = [Math.cos(way), Math.sin(way)]; // prettier-ignore
        return {
          ...{ kind: 'vehicle', vehicle: craft, lng, lat, flap: 0, parked: true, stays: true },
          ...{ ahead: ground.lngLat([at[0] + x, at[1] + y]), side: ground.lngLat([at[0] - y, at[1] + x]) }, // prettier-ignore
          paint: paint
            ? Paint[paint]
            : VEHICLES[craft].paints[(seed + i) % VEHICLES[craft].paints.length]!,
          drawSeed: drawSeedOf(TAG + 1, seed + i),
          fieldLabel: `${craft === 'dumptruck' ? 'Dump truck' : 'Truck'}, parked (simulated)`,
        };
      }),
      hums: all.flatMap(({ thing: { kind, many = 1 }, at }) => {
        if (kind !== 'fan' && kind !== 'vent' && kind !== 'belt') return [];
        const [lng, lat] = ground.lngLat(mean(at));
        return [{ of: kind, place: { kind: 'fans' as const, lng, lat, force: Math.min(1, 0.4 + many / LOUD) } }]; // prettier-ignore
      }),
    };
  }

  draw: Drawing = (gl, programs, targets, frame) => {
    const wide = frame.metersPerPx * frame.box[0];
    if (wide > WORKS.far || !this.sites.length) return;
    const there = viewOf(this.ground, frame);
    if (!this.sites.some(({ box }) => meet(box, there))) return;
    const afar = wide > WORKS.near,
      key = `${afar}/${this.running}`;
    let list = this.lists.get(key);
    if (!list) this.lists.set(key, (list = this.raise(afar)));
    drawUprights(list, !!frame.shown, gl, programs, targets, frame);
  };
  private raise(afar: boolean) {
    const list = new Uprights<WorksPicture>(WORKS_PICTURES),
      [lng, lat] = this.sites[0]!.works.things[0]!.at;
    list.begin(tileAround({ lng, lat }));
    for (const [i, { works }] of this.sites.entries())
      raiseWorks(list, works, this.ground, { afar, runs: this.running[i] === '1' });
    list.sort();
    return list;
  }

  update(scene: WildScene): Wild {
    const { wide, bounds, clock, time, minutes, storm } = scene,
      { ground, poked, last } = this;
    this.poked = undefined;
    this.last = clock;
    const since = last === undefined || clock < last || clock - last > LOST ? undefined : clock - last; // prettier-ignore
    const works = ({ works: { hours: [from, to] } }: Site) => !storm && minutes >= from * 60 && minutes < to * 60; // prettier-ignore
    this.running = this.sites.map((site) => Number(site.belts && works(site))).join('');
    this.places = this.sites.flatMap((site) => {
      const busy = works(site);
      return site.hums.flatMap(({ of, place }) => (busy || of === 'fan' ? [place] : []));
    });
    if (wide > WORKS.steam) {
      for (const { steam } of this.sites) steam?.all.clear();
      this.last = undefined;
      return {};
    }
    const [west, north] = ground.meters([bounds[0], bounds[3]]), [east, south] = ground.meters([bounds[2], bounds[1]]); // prettier-ignore
    const view: Box = [west - DRIFTS, north - DRIFTS, east + DRIFTS, south + DRIFTS];
    const added: VisibleAgent[] = [],
      touches: LiveTouch[] = [];
    const noon = minutes > 10 * 60 && minutes < 15 * 60;
    for (const [i, site] of this.sites.entries()) {
      const { box, steam, round, parked, seed, haul } = site;
      if (!meet(box, view)) {
        steam?.all.clear();
        continue;
      }
      const busy = works(site);
      if (steam) {
        steam.all.goes(steam.all.any ? since : undefined, busy, scene, ground.lngLat(steam.middle));
        const touch = this.steams(steam, seed, scene, [west, north, east, south]);
        if (touch) touches.push(touch);
      }
      if (haul && since) for (let left = since; left > 1e-6; left -= STRIDE) haul.step(Math.min(left, STRIDE), busy); // prettier-ignore
      if (wide > KEEPER.far) continue;
      if (haul) {
        if (poked) haul.wave(ground.meters(poked), clock);
        added.push(...haul.agents(clock).filter(({ lng, lat }) => inside(bounds, [lng, lat], 12)));
      }
      added.push(...parked.filter(({ lng, lat }) => inside(bounds, [lng, lat], 12)));
      const one = busy && round && this.rounds.at({ ...{ id: drawSeedOf(TAG, i), round, paint: Paint.orange }, label: 'Worker', moods: ['working', 'thumbs', noon ? 'hot' : 'relaxed'] }, time, time); // prettier-ignore
      if (!one || !inside(bounds, [one.lng, one.lat], 8)) continue;
      added.push(one);
      if (poked) this.rounds.wave(one, ground.meters(poked), scene);
    }
    return { added, ...(touches.length && { touches }) };
  }
  private steams(
    { all, plume, middle, high }: NonNullable<Site['steam']>,
    seed: number,
    { tilt, clock, sunAltitude: sun, minutes }: WildScene,
    [west, north, east, south]: Box,
  ): LiveTouch | undefined {
    if (!all.any) return undefined;
    const [x, y] = middle,
      center = [(west + east) / 2, (north + south) / 2] as const;
    const lean = tilt ? leanAt(tilt, [x - center[0], y - center[1]], high) : FLAT;
    const seen: Spot = [
      center[0] + (x - center[0]) * lean.out,
      center[1] + (y - center[1]) * lean.out,
    ];
    const air = { clock, sun, minutes, lean, view: viewFrom([west, north], [east, south], seen) };
    return {
      ...{ id: seed, at: this.ground.lngLat(middle), age: 0, seconds: Infinity },
      ...{ layer: 'over', calm: true, high: raisedOf(high) },
      draw: (pen) => plume.draw(pen, () => all.heads(middle), air),
    };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    for (const { steam } of this.sites) steam?.all.clear();
    this.rounds.clear();
    this.poked = this.last = undefined;
    this.places = [];
  }
}
