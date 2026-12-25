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
/** Nobody farther from a joint than this either way, degrees, comes to it by the next look: some 25 m. */
const NEAR = 2.3e-4;
const NOTHING: Wild = {};

/** Its two ends, and its middle. */
type Joint = { a: LngLat; b: LngLat; at: LngLat };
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
    const [west, south, east, north] = scene.bounds;
    const here = this.joints.filter(
      ({ at: [lng, lat] }) =>
        lng >= west - NEAR && lng <= east + NEAR && lat >= south - NEAR && lat <= north + NEAR,
    );
    if (!here.length) {
      if (this.was.size) this.clear();
      return NOTHING;
    }
    const cues: WildCue[] = [],
      now: typeof this.was = new Map();
    for (const { kind, vehicle, inspectionId: id, lng, lat } of agents) {
      if (kind !== 'vehicle' || !vehicle || id === undefined) continue;
      const joint = here.find(
        ({ at }) => Math.abs(at[0] - lng) < NEAR && Math.abs(at[1] - lat) < NEAR,
      );
      if (!joint) continue;
      const at: LngLat = [lng, lat],
        before = this.was.get(id);
      const wide = NORTH * Math.cos((lat * Math.PI) / 180);
      const [x, y] = before ? [(lng - before.at[0]) * wide, (lat - before.at[1]) * NORTH] : [0, 0];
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
      const [dx, dy] = [((x / far) * reach) / wide, ((y / far) * reach) / NORTH];
      const next = { at, front: [lng + dx, lat + dy], rear: [lng - dx, lat - dy] } as const;
      now.set(id, next);
      // Where its axles were is not known before its second step.
      if (before.front === before.at) continue;
      for (const axle of ['front', 'rear'] as const)
        if (cross(before[axle], next[axle], joint.a, joint.b))
          cues.push({ kind: 'joint', id, lng: next[axle][0], lat: next[axle][1] });
    }
    this.was = now;
    this.admire(scene, here);
    const changed = this.view.show(scene);
    if (!cues.length && !changed) return NOTHING;
    return { ...(cues.length && { cues }), ...(changed && { changed }) };
  }
  clear() {
    this.was.clear();
    this.view.clear();
  }

  private admire(scene: WildScene, here: readonly Joint[]) {
    const { clock, rain, sunAltitude } = scene;
    if (rain > 0 || sunAltitude < VIEW.light || Math.abs(clock - this.asked) < VIEW.every) return;
    this.asked = clock;
    // One end of a bridge after the other.
    const { at } = here[this.turn++ % here.length]!;
    this.view.ask(scene, at, VIEW);
  }

  private jointsOf({ tile, life }: LifeTile): Joint[] {
    let own = this.known.get(life);
    if (!own) {
      own = [];
      const { joints = [] } = life;
      for (let i = 0; i < joints.length; i += 4) {
        const a = tileToLngLat(tile, { x: joints[i]!, y: joints[i + 1]! }),
          b = tileToLngLat(tile, { x: joints[i + 2]!, y: joints[i + 3]! });
        own.push({ a, b, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
      }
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
