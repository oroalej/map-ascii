/**
 * What happens on the bridges (raster/bridges.ts). As a vehicle comes onto one and leaves it, the joint
 * between the road and the deck slaps under its front wheels, and then under the rear ones. And now and
 * then somebody who walks there by day takes a picture of the river.
 */
import type { LifeGeometry } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { tileToLngLat } from '../raster/tile-space';
import { VEHICLES } from '../life/vehicles';
import { Onlookers } from './onlookers';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

/** Whoever is so much farther on than at the last look, m, has not driven there. */
const LEAP = 12;
/** And from so little of a move one cannot tell which way it goes, m. */
const LEAST = 0.02;
const NORTH = 110_574;
const NOTHING: Wild = {};

type Joint = readonly [LngLat, LngLat];
type Axles = { at: LngLat; front: LngLat; rear: LngLat };

/** How often somebody there is asked, s, how near an end of it, m, and how many do; not when it is dark. */
const VIEW = { every: 6, reach: 10, chance: 0.35, light: -3 } as const;

export class Bridges implements Troop {
  readonly today = true;
  /** Where each vehicle and its axles were, by who it is. */
  private was = new Map<number, Axles>();
  /** The tiles whose joints these are. */
  private tiles: readonly LifeTile[] = [];
  private joints: Joint[] = [];
  private readonly known = new WeakMap<LifeGeometry, Joint[]>();

  private readonly view = new Onlookers('photo');
  private asked = 0;
  private turn = 0;

  update(scene: WildScene): Wild {
    const { agents, tiles } = scene;
    if (tiles !== this.tiles) {
      this.tiles = tiles;
      this.joints = tiles.flatMap((tile) => this.jointsOf(tile));
    }
    if (!this.joints.length) {
      if (this.was.size) this.clear();
      return NOTHING;
    }
    const cues: WildCue[] = [],
      now: typeof this.was = new Map();
    for (const { kind, vehicle, inspectionId: id, lng, lat } of agents) {
      if (kind !== 'vehicle' || !vehicle || id === undefined) continue;
      const at: LngLat = [lng, lat],
        before = this.was.get(id);
      const east = NORTH * Math.cos((lat * Math.PI) / 180);
      const [x, y] = before ? [(lng - before.at[0]) * east, (lat - before.at[1]) * NORTH] : [0, 0];
      const far = Math.hypot(x, y);
      if (before && far < LEAST) {
        now.set(id, before);
        continue;
      }
      if (!before || far > LEAP) {
        now.set(id, { at, front: at, rear: at });
        continue;
      }
      const reach = 0.32 * VEHICLES[vehicle].length;
      const [dx, dy] = [((x / far) * reach) / east, ((y / far) * reach) / NORTH];
      const next = { at, front: [lng + dx, lat + dy], rear: [lng - dx, lat - dy] } as const;
      now.set(id, next);
      // Where its axles were is not known before its second step.
      if (before.front === before.at) continue;
      for (const [a, b] of this.joints)
        for (const axle of ['front', 'rear'] as const)
          if (cross(before[axle], next[axle], a, b))
            cues.push({ kind: 'joint', id, lng: next[axle][0], lat: next[axle][1] });
    }
    this.was = now;
    this.admire(scene);
    const changed = this.view.show(scene);
    if (!cues.length && !changed) return NOTHING;
    return { ...(cues.length && { cues }), ...(changed && { changed }) };
  }
  clear() {
    this.was.clear();
    this.view.clear();
  }

  private admire(scene: WildScene) {
    const { clock, rain, sunAltitude } = scene;
    const [west, south, east, north] = scene.bounds;
    if (rain > 0 || sunAltitude < VIEW.light || Math.abs(clock - this.asked) < VIEW.every) return;
    this.asked = clock;
    // One end of a bridge after the other, of those in the view.
    const here = this.joints
      .map(([a, b]): LngLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
      .filter(([lng, lat]) => lng >= west && lng <= east && lat >= south && lat <= north); // prettier-ignore
    const at = here[this.turn++ % (here.length || 1)];
    if (at) this.view.ask(scene, at, VIEW);
  }

  private jointsOf({ tile, life }: LifeTile): Joint[] {
    let own = this.known.get(life);
    if (!own) {
      own = [];
      const { joints = [] } = life;
      for (let i = 0; i < joints.length; i += 4)
        own.push([
          tileToLngLat(tile, { x: joints[i]!, y: joints[i + 1]! }),
          tileToLngLat(tile, { x: joints[i + 2]!, y: joints[i + 3]! }),
        ]);
      this.known.set(life, own);
    }
    return own;
  }
}

/** Which side of a–b a place is on. */
const side = (a: LngLat, b: LngLat, p: LngLat) =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
/** Whether the way from `p` to `q` goes over a–b; one that ends right on it is over it. */
const cross = (p: LngLat, q: LngLat, a: LngLat, b: LngLat) =>
  side(a, b, p) > 0 !== side(a, b, q) > 0 && side(p, q, a) > 0 !== side(p, q, b) > 0;
