/**
 * Vehicles that go through the leaves along a curb (SPEC.md §4 "Leaf drifts"): some fly up behind
 * them (leaf-flight.ts), and for a while fewer lie there, which the drifts' shader is told
 * (shaders/drawings/drifts.ts). The simulation knows nothing of it: how fast a vehicle goes is told by
 * where it was before.
 */
import { isPedalled, localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { FITS } from '../characters';
import type { GridPlacement } from '../grid';
import { DRIFTS, driftSeason, type WakePoint } from '../life/drifts';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { SPRAY } from '../life/vehicle-effects';
import { VEHICLES } from '../life/vehicles';
import { curbsBy, litterAt, type Curb, type Litter, type Meters } from './drift-curbs';
import { FLIGHT, flightOf, leafOff, type Leaf } from './leaf-flight';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

export const LEAF_WAKES = {
  /** How far a vehicle goes from one place it stirs them up at to the next, m. */
  step: 2.5,
  /** From how fast it stirs them up at all, and from how fast on as hard as it can, m/s. */
  pace: [3, 7.5],
  /** Faster than this it was only put somewhere else, m/s. */
  leaps: 40,
  /**
   * How far to its side it stirs the air, m, and how much further for each m² of its front: a
   * motorcycle hardly, a bus a lane's width.
   */
  air: 0.4,
  front: 0.17,
  /** That of a car, which the numbers of leaves below are for. */
  car: 0.86,
  /** How far to either side fewer lie after it, m: at least, and what the hardest adds. */
  reach: [1.35, 1.1],
  /**
   * How many leaves a car takes off a curb full of them at each place, and how many of those for each
   * character along that; and the most of any.
   */
  leaves: 4,
  dense: 1.4,
  most: 9,
  /** How many fewer they are right after another vehicle, 0-1: some have come down again there. */
  fewer: 0.55,
  /** How many are in the air at a time in a view, and how many of those one vehicle has at most. */
  aloft: 40,
  own: 28,
  /** Fewer than this of what can lie there, 0-1, are none to speak of. */
  few: 0.12,
  /** With more places than this the oldest are over sooner, so many times as fast for each. */
  easy: 20,
  rush: 0.8,
  /** Two places so near to each other are one, m, once the shader has opened the new one, s. */
  same: 1.2,
  opens: 0.4,
  /** How far beyond the view they are still followed, m. */
  beyond: 12,
  /** After so long without a frame all of them start anew, s. */
  gap: 1,
  /** How seldom it is heard, s, and from how many leaves on. */
  heard: 5,
  loud: 2,
  /** How fast the fastest leaves go, m/s. */
  fastest: 2.5,
} as const;
const TAGS = { count: 421, along: 422, off: 423 } as const;

type Track = { lng: number; lat: number; since: number; seen: number };
/** Where a vehicle has been through: how long ago, s, below 0 as long as it is still to come there. */
type Place = { at: LngLat; age: number; reach: number };

const NOTHING: Wild = {};

export class LeafWakes implements Troop {
  readonly today = true;
  private readonly tracks = new Map<number, Track>();
  private places: Place[] = [];
  private leaves: Leaf[] = [];
  private clock = -Infinity;
  private serial = 0;
  private heard = -Infinity;

  update(scene: WildScene): Wild {
    const { clock, year, lay, trees, species, wide, wet, showers = [] } = scene;
    if (!lay || !trees?.length || !species) {
      this.clear();
      return NOTHING;
    }
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > LEAF_WAKES.gap) this.clear();
    else this.pass(gone);
    const cues: WildCue[] = [];
    // Wet leaves stick to the street.
    if (year && driftSeason(year) > 0 && wet <= SPRAY.wet && wide <= FITS.standing) {
      let nearest = Infinity;
      for (const agent of scene.agents) {
        const by = this.follow(agent, scene);
        if (!by || showers.some((one) => apart(one.at, by.at) < one.radiusM)) continue;
        const flown = this.stir(agent, by, scene);
        if (flown < LEAF_WAKES.loud || clock - this.heard < LEAF_WAKES.heard) continue;
        // One of them is heard: the nearest to the middle of the view.
        const [west, south, east, north] = scene.bounds;
        const far = apart([(west + east) / 2, (south + north) / 2], by.at);
        if (far >= nearest || !inside(scene.bounds, by.at)) continue;
        nearest = far;
        cues[0] = { kind: 'scatter', id: idOf(agent)!, lng: by.at[0], lat: by.at[1] };
      }
      if (cues.length) this.heard = clock;
      for (const [id, { seen }] of this.tracks) if (seen !== clock) this.tracks.delete(id);
    } else this.tracks.clear();
    const touches = this.leaves.filter(({ born }) => born <= clock);
    if (!touches.length && !cues.length) return NOTHING;
    for (const leaf of touches) leaf.age = clock - leaf.born;
    return {
      ...(touches.length && { touches }),
      ...(touches.some(flying) && { fastest: LEAF_WAKES.fastest }),
      ...(cues.length && { cues }),
    };
  }
  /** What the drifts' shader is given. */
  project(grid: GridPlacement): readonly WakePoint[] {
    const points: WakePoint[] = [];
    for (const { at, age, reach } of this.places)
      if (age >= 0) points.push([...grid.toCell(...at), age, reach]);
    return points;
  }
  /** Fewer leaves lie there from now on, so far round it, m: a whirl has taken them (leaf-whirls.ts). */
  lift(at: LngLat, reach: number) {
    this.places.push({ at, age: 0, reach });
    if (this.places.length > DRIFTS.wakes) this.places.shift();
  }
  clear() {
    this.tracks.clear();
    this.places = [];
    this.leaves = [];
    this.heard = -Infinity;
  }

  /** Time goes by, s: what has settled is forgotten. */
  private pass(gone: number) {
    const { easy, rush, opens, same } = LEAF_WAKES;
    const { places, clock } = this;
    this.leaves = this.leaves.filter(
      (leaf) => clock - leaf.born < leaf.flight.seconds + FLIGHT.lies,
    );
    if (!places.length || !gone) return;
    const over = Math.max(0, places.length - easy);
    const old = new Set<Place>();
    for (const [i, place] of places.entries()) {
      const was = place.age;
      place.age += gone * (1 + rush * Math.max(0, over - i));
      if (place.age >= DRIFTS.settles) old.add(place);
      // Fewer lie there by now than there did after the one before it, which has nothing to add.
      if (was < opens && place.age >= opens)
        for (const other of places.slice(0, i))
          if (apart(other.at, place.at) < same) old.add(other);
    }
    if (old.size) this.places = places.filter((place) => !old.has(place));
  }

  /** A vehicle that has gone on by a step, if it did so fast enough: how fast, and where its tail is. */
  private follow(agent: VisibleAgent, { clock, bounds }: WildScene) {
    const { kind, parked, vehicle, lng, lat, ahead } = agent;
    if (kind !== 'vehicle' || parked || !vehicle || !ahead || isPedalled(vehicle)) return;
    if (!inside(bounds, [lng, lat], LEAF_WAKES.beyond)) return;
    const id = idOf(agent);
    if (id === undefined) return;
    const track = this.tracks.get(id);
    if (!track) {
      this.tracks.set(id, { lng, lat, since: clock, seen: clock });
      return;
    }
    track.seen = clock;
    const [across, up] = [METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180), METERS_PER_DEGREE];
    const [east, north] = [(lng - track.lng) * across, (lat - track.lat) * up];
    const far = Math.sqrt(east * east + north * north);
    if (far < LEAF_WAKES.step) return;
    const pace = far / Math.max(clock - track.since, 1e-3);
    Object.assign(track, { lng, lat, since: clock });
    if (pace < LEAF_WAKES.pace[0] || pace > LEAF_WAKES.leaps) return;
    const [ax, ay] = [(ahead[0] - lng) * across, (lat - ahead[1]) * up];
    const long = Math.sqrt(ax * ax + ay * ay);
    if (!long) return;
    const way: Meters = [ax / long, ay / long];
    // The air closes up behind it, over the next step it takes.
    const back = LEAF_WAKES.step / 2 - VEHICLES[vehicle].length / 2;
    const at: LngLat = [lng + (way[0] * back) / across, lat - (way[1] * back) / up];
    return { at, way, pace };
  }

  /** It goes by the curbs on either side of it: how many leaves fly up there. */
  private stir(
    agent: VisibleAgent,
    { at: tail, way, pace }: { at: LngLat; way: Meters; pace: number },
    scene: WildScene,
  ): number {
    const { width, height } = VEHICLES[agent.vehicle!];
    const { air, front, car, few, reach, pace: paces, step } = LEAF_WAKES;
    const stirs = air + front * width * height;
    const fast = Math.min(1, (pace - paces[0]) / (paces[1] - paces[0]));
    let flown = 0;
    for (const curb of curbsBy(scene.tiles, tail, way, width / 2 + DRIFTS.band + stirs)) {
      const litter = litterAt(scene, curb.at, curb.out);
      if (litter.lies < few) continue;
      // All of it once its wheels are in them.
      const free = curb.off - width / 2;
      const near = Math.min(1, (DRIFTS.band + stirs - free) / (stirs + 0.5));
      const stirred = near * (0.4 + 0.6 * fast);
      const at = onStreet(curb, 0.4 * DRIFTS.band);
      litter.lies *= 1 - LEAF_WAKES.fewer * this.sweptAt(at);
      this.places.push({
        at,
        age: -step / 2 / pace,
        reach: reach[0] + reach[1] * stirred * Math.min(1.5, stirs / car) * 0.67,
      });
      if (!litter.hidden)
        flown += this.fling(curb, litter, { way, pace, stirred, size: stirs / car }, scene);
    }
    while (this.places.length > DRIFTS.wakes) this.places.shift();
    return flown;
  }

  /** How far a place is from having its leaves back, 0-1. */
  private sweptAt(at: LngLat): number {
    let swept = 0;
    for (const place of this.places)
      if (apart(place.at, at) < LEAF_WAKES.step / 2)
        swept = Math.max(swept, 1 - Math.max(0, place.age) / DRIFTS.settles);
    return swept;
  }

  /** Leaves fly up along the next step of the way by a curb, one after the other as its tail comes by. */
  private fling(
    curb: Curb,
    litter: Litter,
    { way, pace, stirred, size }: { way: Meters; pace: number; stirred: number; size: number },
    { clock, lay, wide }: WildScene,
  ): number {
    const { leaves, dense, most, aloft, own, step } = LEAF_WAKES;
    const { from } = localMetricProjection([...curb.at]);
    const seed = Math.imul(++this.serial, 0x85ebca6b) >>> 0;
    const wants =
      (leaves + (dense * step) / wide) *
      Math.min(1, 1.6 * litter.lies) *
      (0.35 + 0.65 * stirred) *
      Math.min(1.7, Math.max(0.7, size));
    // The more are in the air already, the fewer come after them.
    const free = Math.max(0, aloft - this.leaves.filter((leaf) => !lain(leaf, clock)).length);
    // No more than it can go on with: else it would run out, and leave a gap in its trail.
    const steady = (own * step) / pace / ((FLIGHT.seconds[0] + FLIGHT.seconds[1]) / 2);
    const count = Math.min(
      most,
      Math.floor(
        Math.min(1, (3.5 * free) / aloft) * Math.min(wants, steady) + sample(seed, 0, TAGS.count),
      ),
      free,
    );
    for (let i = 0; i < count; i++) {
      const along = (i + sample(seed, i, TAGS.along)) / count - 0.5,
        off = DRIFTS.band * (0.1 + 0.75 * sample(seed, i, TAGS.off));
      const at = from([
        way[0] * along * step - curb.out[0] * off,
        -(way[1] * along * step - curb.out[1] * off),
      ]);
      const dice = (tag: number) => sample(seed, i, tag);
      const flight = flightOf(dice, { way, out: curb.out, lay: lay!, stirred });
      const born = clock + ((along + 0.5) * step) / pace;
      this.leaves.push(leafOff(16 * this.serial + i, dice, { at, born, flight }, litter));
    }
    return count;
  }
}

const idOf = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;
const lain = ({ born, flight }: Leaf, clock: number) => clock - born >= flight.seconds;
const flying = ({ age, flight }: Leaf) => age < flight.seconds;
const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection([...a]).to(b));
/** So many m from a curb into the street. */
const onStreet = ({ at, out }: Curb, by: number): LngLat =>
  localMetricProjection([...at]).from([-out[0] * by, out[1] * by]);
