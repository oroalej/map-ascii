/**
 * The dust a vehicle raises on a dirt road in the dry months (SPEC.md §4 "Dusty trees"), which is where
 * that on the trees comes from: a few grains at a time come up behind its wheels, are drawn along after
 * it, spread to both sides, drift off with the wind and thin out. The heavier and the faster it is, the
 * more; none where the ground is wet. Where a grain is follows from how long ago it came up. The
 * simulation knows nothing of it: how fast a vehicle goes is told by where it was before. On a map that
 * leans a cloud of it hangs over the road besides (dust-clouds.ts).
 */
import {
  DEFAULT_ROAD_WIDTH_M,
  isPedalled,
  localMetricProjection,
  METERS_PER_DEGREE,
} from '@atlas/shared';
import { ramp } from '../characters';
import { DUST_INKS, dustSeason } from '../life/dust';
import type { LifeGeometry } from '../life/geometry';
import { sample } from '../life/random';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { CLOUDS, DustClouds } from './dust-clouds';
import { Onlookers, idOf, inTheOpen } from './onlookers';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

type Meters = readonly [east: number, south: number];

export const TRAILS = {
  /** How far a vehicle goes from one place it raises some at to the next, m. */
  step: 1.4,
  /** From how fast it raises any, and from how fast on as much as it can, m/s. */
  pace: [1.5, 8],
  /** Faster than this it was only put somewhere else, m/s. */
  leaps: 40,
  /** How many grains hang behind a car that raises as much as it can. */
  grains: 32,
  /** How much more or less others raise, by their length, width and height beside a car's. */
  size: [0.55, 1.8],
  car: 10.5,
  /** How many are in the air at a time in a view. */
  aloft: 40,
  /** How wide a character may be for them, m. */
  wide: 1.6,
  /** From how wet the ground is on nothing comes up, 0-1. */
  wet: 0.12,
  /** How far beyond the view vehicles are still followed, m, and after how long without a frame anew, s. */
  beyond: 12,
  gap: 1,
  /**
   * From how fast on it is heard on the loose stones, m/s, and after how long again, s; and how near
   * somebody in the open gets some of it in the face, m, and how many of them show it, 0-1.
   */
  crunch: 3,
  again: 4,
  coughs: { reach: 8, chance: 0.6 },
  /** How dry ground that somebody works on is at least while it does not rain, 0-1. */
  worked: 0.55,
  /** How fast the fastest grains go, m/s. */
  fastest: 2,
} as const;

export const GRAIN = {
  /** How long it hangs in the air, s, and how many more are soon gone than are not: most is right behind. */
  seconds: [1.4, 4],
  few: 1.5,
  /** How far it is drawn after the vehicle, m, and how soon most of that way is behind it, s. */
  along: [0.3, 1.7],
  slows: 0.45,
  /** How far it spreads to a side, m, and how soon. */
  aside: [0.15, 1.35],
  spreads: 1.2,
  /** How fast the wind carries it, m/s, once it has it, s. */
  wind: [0.45, 0.95],
  taken: 0.8,
  /** How far round it goes meanwhile, m, and how often a second. */
  eddy: [0.08, 0.28],
  round: [0.25, 0.5],
  /** How soon it is up in the light, s, and how bright it is then and at the end: no darker than the road. */
  rises: 0.18,
  light: [1, 0.36],
} as const;
/** What it looks like as it thins out, from a thick one on: as other clouds of dust (scenes/clouds.ts). */
const FACES = ["%&*:'.", '&oo*:.', "o%*+:'", "&*o+'.", "%o*::'"] as const;
const TAGS = { count: 441, back: 442, across: 443, long: 444, along: 445, aside: 446, wind: 447, eddy: 448, round: 449, from: 450, face: 451, ink: 452 } as const; // prettier-ignore

/** The straight pieces of a tile's dirt roads, from x, y to x, y and half their width, m. */
const PIECE = 5;
const dirt = new WeakMap<LifeGeometry, Float32Array>();
function dirtOf({ tile, life }: LifeTile): Float32Array {
  let known = dirt.get(life);
  if (known) return known;
  const pieces: number[] = [];
  const ids = new Set(life.dirtLineIds);
  const scale = metersPerUnit(tile);
  for (let line = 0; ids.size && line < life.starts.length - 1; line++) {
    if (!ids.has(life.lineIds?.[line] ?? -1)) continue;
    const half = (life.widths[line] || DEFAULT_ROAD_WIDTH_M) / 2;
    for (let v = life.starts[line]! + 1; v < life.starts[line + 1]!; v++) {
      for (let i = v * 2 - 2; i < v * 2 + 2; i++) pieces.push(life.coords[i]! * scale);
      pieces.push(half);
    }
  }
  dirt.set(life, (known = Float32Array.from(pieces)));
  return known;
}
/** Whether a place is on a dirt road that runs more or less the way someone goes there. */
export function onDirt(tiles: readonly LifeTile[], place: LngLat, way: Meters): boolean {
  for (const one of tiles) {
    if (!one.life.dirtLineIds?.length) continue;
    const { x: ux, y: uy } = lngLatToTile(one.tile, ...place);
    if (ux < 0 || uy < 0 || ux >= EXTENT || uy >= EXTENT) continue;
    const scale = metersPerUnit(one.tile),
      [x, y] = [ux * scale, uy * scale];
    const pieces = dirtOf(one);
    for (let i = 0; i < pieces.length; i += PIECE) {
      const [ax, ay, half] = [pieces[i]!, pieces[i + 1]!, pieces[i + 4]!];
      const [dx, dy] = [pieces[i + 2]! - ax, pieces[i + 3]! - ay];
      const long = dx * dx + dy * dy;
      if (!long || Math.abs(dx * way[0] + dy * way[1]) < 0.7 * Math.sqrt(long)) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long));
      if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= half * half) return true;
    }
  }
  return false;
}

/** The way of a grain: `way` is the vehicle's, `out` to one side of it. */
export type Way = {
  seconds: number;
  along: Meters;
  aside: Meters;
  wind: Meters;
  eddy: number;
  round: number;
  from: number;
};
/** How far it is from where it came up, m east and south, `t` s later: it never stops or turns at once. */
export function driftedTo({ along, aside, wind, eddy, round, from }: Way, t: number): Meters {
  const drawn = 1 - Math.exp(-t / GRAIN.slows),
    spread = 1 - Math.exp(-t / GRAIN.spreads),
    blown = t - GRAIN.taken * (1 - Math.exp(-t / GRAIN.taken)),
    swings = eddy * (1 - Math.exp(-t)),
    turn = 2 * Math.PI * (from + round * t);
  return [
    along[0] * drawn + aside[0] * spread + wind[0] * blown + swings * Math.cos(turn),
    along[1] * drawn + aside[1] * spread + wind[1] * blown + swings * Math.sin(turn),
  ];
}
/** How bright it is by then, 0-1: soon up in the light, then ever thinner. */
export function thinned(seconds: number, t: number): number {
  const [full, last] = GRAIN.light;
  const u = Math.max(0, Math.min(1, t / seconds));
  return ramp(t, [-0.05, GRAIN.rises]) * (last + (full - last) * (1 - u) ** 1.4);
}

const lit = (color: number, share: number) =>
  [16, 8, 0].reduce((out, shift) => out * 256 + Math.round(((color >> shift) & 255) * share), 0);

type Grain = LiveTouch & { born: number; way: Way };
function grain(id: number, at: LngLat, born: number, way: Way, face: string, ink: number): Grain {
  return {
    ...{ id, at, born, way, age: 0, seconds: Infinity },
    ...{ layer: 'ground', under: true, glides: true, mingles: true },
    draw({ age, wide, tall, mark }: Pen) {
      const light = thinned(way.seconds, age);
      const [east, south] = driftedTo(way, age);
      const look = face[Math.min(face.length - 1, Math.floor((age / way.seconds) * face.length))]!;
      mark(look, east / wide, south / tall, lit(ink, light));
    },
  };
}

/** Where a vehicle last raised some, how many it wants to hang behind it, and when it was last heard. */
type Track = {
  lng: number;
  lat: number;
  since: number;
  seen: number;
  wants: number;
  heard: number;
};
const NOTHING: Wild = {};
/** How long a grain hangs in the air, taken all together, s. */
const MEAN = GRAIN.seconds[0] + (GRAIN.seconds[1] - GRAIN.seconds[0]) / (1 + GRAIN.few);

export class DustTrails implements Troop {
  readonly today = true;
  private readonly tracks = new Map<number, Track>();
  private grains: Grain[] = [];
  private clock = -Infinity;
  private serial = 0;
  private cues: WildCue[] = [];
  private readonly others = new Onlookers('dusty');
  private readonly clouds = new DustClouds();

  /** Somebody the cloud drifts over may say so. */
  private readonly reaches = (at: LngLat, scene: WildScene) => {
    const { reach, chance } = CLOUDS.coughs;
    this.others.ask(scene, at, { reach, chance, who: inTheOpen });
  };

  update(scene: WildScene): Wild {
    const { clock, year, wet, rain, wide, tiles } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > TRAILS.gap) this.clear();
    this.cues = [];
    const season = year ? dustSeason(year) : 0;
    const parched = 1 - ramp(Math.max(wet, rain), [0, TRAILS.wet]);
    const dry = season * parched;
    const roads = dry > 0 && tiles.some(({ life }) => life.dirtLineIds?.length);
    // Ground that is worked all day is dry on top in other months, too.
    const worked = Math.max(season, TRAILS.worked) * parched;
    if (wide <= TRAILS.wide && (roads || (worked > 0 && scene.agents.some(({ dusty }) => dusty)))) {
      for (const agent of scene.agents)
        if (roads || agent.dusty)
          this.follow(agent, agent.dusty ? worked * agent.dusty : dry, scene);
      for (const [id, { seen }] of this.tracks) if (seen !== clock) this.tracks.delete(id);
    } else this.tracks.clear();
    this.grains = this.grains.filter(({ born, way }) => clock - born < way.seconds);
    const grains = this.grains.filter(({ born }) => born <= clock);
    for (const one of grains) one.age = clock - one.born;
    const cloud = this.clouds.update(scene, this.reaches);
    const { cues } = this,
      changed = this.others.show(scene);
    if (!grains.length && !cloud && !cues.length && !changed) return NOTHING;
    return {
      touches: cloud ? [...grains, cloud] : grains,
      ...(grains.some(({ age }) => age < 1) && { fastest: TRAILS.fastest }),
      ...(cues.length && { cues }),
      ...(changed && { changed }),
    };
  }
  clear() {
    this.tracks.clear();
    this.grains = [];
    this.clouds.clear();
    this.others.clear();
  }

  private follow(agent: VisibleAgent, dry: number, scene: WildScene) {
    const { kind, parked, vehicle, lng, lat, ahead } = agent;
    if (kind !== 'vehicle' || parked || !vehicle || !ahead || isPedalled(vehicle)) return;
    const id = idOf(agent);
    if (id === undefined || !inside(scene.bounds, [lng, lat], TRAILS.beyond)) return;
    const { clock } = scene;
    const track = this.tracks.get(id);
    if (!track) {
      this.tracks.set(id, { lng, lat, since: clock, seen: clock, wants: 0, heard: -Infinity });
      return;
    }
    track.seen = clock;
    const [across, up] = [METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180), METERS_PER_DEGREE];
    const [east, north] = [(lng - track.lng) * across, (lat - track.lat) * up];
    const far = Math.sqrt(east * east + north * north);
    if (far < TRAILS.step) return;
    const pace = far / Math.max(clock - track.since, 1e-3);
    Object.assign(track, { lng, lat, since: clock, wants: 0 });
    if (pace < TRAILS.pace[0] || pace > TRAILS.leaps) return;
    const way: Meters = [east / far, -north / far];
    const { length, width, height } = VEHICLES[vehicle];
    const half = length / 2;
    const at: LngLat = [lng - (way[0] * half) / across, lat + (way[1] * half) / up];
    if (!agent.dusty && !onDirt(scene.tiles, at, way)) return;
    // Under a little cloud the ground is wet, too.
    for (const { at: rains, radiusM, wet } of scene.showers ?? [])
      if (wet > TRAILS.wet && apart(rains, at) < radiusM) return;
    const [least, most] = TRAILS.size;
    const size = Math.min(most, Math.max(least, Math.cbrt((length * width * height) / TRAILS.car)));
    if (pace >= TRAILS.crunch && clock - track.heard >= TRAILS.again) {
      track.heard = clock;
      this.cues.push({ kind: 'gravel', id, lng, lat });
    }
    const who = (other: VisibleAgent) => idOf(other) !== id && inTheOpen(other);
    if (pace >= TRAILS.crunch) this.others.ask(scene, at, { ...TRAILS.coughs, who });
    if (scene.tilt) this.clouds.raise({ id, at, way, far, pace, size, width, dry }, scene);
    track.wants = TRAILS.grains * size * (0.65 + 0.35 * ramp(pace, TRAILS.pace)) * dry;
    // They share what may be in the air, so that a trail is as even with many as with one.
    let all = 0;
    for (const { wants, since } of this.tracks.values()) if (clock - since < 1) all += wants;
    const raised = (track.wants * Math.min(1, TRAILS.aloft / all) * far) / pace / MEAN;
    this.raise(at, way, { raised, size, width, far, pace }, scene);
  }

  /** Some come up along the step it has just gone. */
  private raise(
    tail: LngLat,
    way: Meters,
    { raised, size, width, far, pace }: { raised: number; size: number; width: number; far: number; pace: number }, // prettier-ignore
    { clock, lay = [0, 0] }: WildScene,
  ) {
    const seed = Math.imul(++this.serial, 0x9e3779b1) >>> 0;
    const free = Math.max(0, TRAILS.aloft - this.grains.length);
    const count = Math.min(8, free, Math.floor(raised + sample(seed, 0, TAGS.count)));
    const { from } = localMetricProjection([...tail]);
    for (let i = 0; i < count; i++) {
      const dice = (tag: number) => sample(seed, i, tag);
      // Off either wheel, and to that side.
      const side = i % 2 === this.serial % 2 ? 1 : -1;
      const back = ((i + dice(TAGS.back)) / count) * far,
        off = side * width * (0.12 + 0.36 * dice(TAGS.across));
      const right: Meters = [-way[1], way[0]];
      const at = from([-way[0] * back + right[0] * off, way[1] * back - right[1] * off]);
      const hard = 0.6 + 0.4 * Math.min(1.5, size);
      const along = between(GRAIN.along, dice(TAGS.along)) * hard * ramp(pace, [0, TRAILS.pace[1]]),
        aside = side * between(GRAIN.aside, dice(TAGS.aside)) * hard,
        wind = between(GRAIN.wind, dice(TAGS.wind));
      const faces = FACES[Math.floor(dice(TAGS.face) * FACES.length)]!;
      this.grains.push(
        grain(
          4096 + 8 * this.serial + i,
          at,
          // One after the other, a step behind the wheels, so that none is there at once.
          clock + (far - back) / pace,
          {
            seconds: between(GRAIN.seconds, dice(TAGS.long) ** GRAIN.few),
            along: [way[0] * along, way[1] * along],
            aside: [right[0] * aside, right[1] * aside],
            wind: [lay[0] * wind, lay[1] * wind],
            eddy: between(GRAIN.eddy, dice(TAGS.eddy)),
            round: between(GRAIN.round, dice(TAGS.round)) * side,
            from: dice(TAGS.from),
          },
          faces,
          DUST_INKS[Math.floor(dice(TAGS.ink) * DUST_INKS.length)]!,
        ),
      );
    }
  }
}

const apart = (a: LngLat, b: LngLat) => Math.hypot(...localMetricProjection([...a]).to(b));
