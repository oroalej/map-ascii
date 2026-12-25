/**
 * Who is home in the houses (SPEC.md §4 "Night glow"). Each keeps an evening of its own within the
 * pack's (`life.evening`): the lights come on when someone is home, more of them around dinner, the
 * television flickers, and one after another they go to bed. What each has on at the moment is a
 * texel, by its feature index, which the roofs' shader looks up (shaders/drawings/homes.ts).
 */
import { tileToLngLat, type CameraState, type RuntimeEvening } from '@atlas/shared';
import { createTexture, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { sample } from '../life/random';
import { between } from '../math';
import type { TileDraw } from '../passes';
import { HOME_STRIDE } from '../raster/homes';
import { EXTENT, lngLatToTile, metersPerUnit } from '../raster/tile-space';
import { EMPTY_HOME } from '../shaders/drawings/homes';
import { nightAt } from './night';

type LngLat = readonly [number, number];

const DAY = 1440;
const NOON = 720;
/** Texels across: an index's low byte. */
export const HOMES_WIDE = 256;

/** The clock of the houses, which runs ahead of the map's at times: minutes of it, and real s. */
export const CLOCK = {
  /** Whoever comes, or picks another hour, sees so much of the evening go by first, in so long. */
  behind: 50,
  seconds: 22,
  /** The map's own clock never jumps so far. */
  jump: 5,
  /** At an hour that stands still they go so far back and on from it, there and back in so long. */
  drift: [-5, 45],
  round: 600,
} as const;

/** How many of a home's rooms are lit besides the one it lives in. */
const ROOMS = { dinner: 0.62, evening: 0.42, late: 0.2 } as const;
/** From when it is dinner in a home, to when, and until when they are up and about, h from then. */
const MEAL = { from: -0.5, to: 0.6, about: 1.4 } as const;
/** For so long, h of the houses, whoever came home or goes to bed has only the one lamp on. */
const ONE_LAMP = 0.12;
/** What all is told in: seconds, and how much may change in them, of 255; and from which zoom. */
const STEP = { seconds: 0.25, rooms: 7, bright: 12, zoom: 15 } as const;
/** By when the last of those at home want a light: once it is so far night, one over this. */
const DUSK = 1.6;
/** How bright the roof of a dark house is, as a share of that of one with its lights on. */
const DARK = 0.42;
/** Homes this close, m, to insects at a lamp (wildlife/termites.ts) switch theirs off: */
const HUSH = {
  reach: 38,
  /** each so long after they came, s, */
  after: [3, 24],
  /** for a share of every so many s, and then they try again. */
  round: [90, 210],
  off: 0.74,
  /** Once the insects are gone, they are so long about it, s. */
  over: [2, 14],
} as const;
/** How many televisions the ear gets (surroundings.ts), and how far from the middle, m. */
const TELEVISIONS = { most: 6, reach: 60 } as const;

/** Whoever has just come home is up for so long, ms, if the hour doesn't have them there. */
const ARRIVED_MS = 12 * 60_000;
/** Nobody takes longer to the door, ms. */
const EXPECTED_MS = 40_000;

/** A lamp with insects at it. */
export type Swarm = { readonly at: LngLat };
const NONE: readonly Swarm[] = [];
/** A value on its way to another, so far at most. */
const towards = (from: number, to: number, step: number) =>
  from + Math.max(-step, Math.min(step, to - from));

export type HomesScene = {
  /** Real ms, and shared s (the same for every visitor). */
  now: number;
  shared: number;
  /** Minutes past the city's midnight, and its day. */
  minutes: number;
  day: number;
  /** The hour stands still. */
  fixed: boolean;
  still: boolean;
  daylight: number;
  camera: Pick<CameraState, 'lng' | 'lat' | 'zoom'>;
  tiles: readonly TileDraw[];
  swarms?: readonly Swarm[] | undefined;
};

/** The share that `curve` has reached by an hour from 12 to 36. */
export function reached(curve: RuntimeEvening['home'], hour: number): number {
  let last = curve[0]!;
  if (hour <= last[0]) return last[1];
  for (const point of curve) {
    if (hour < point[0])
      return last[1] + ((point[1] - last[1]) * (hour - last[0])) / (point[0] - last[0]);
    last = point;
  }
  return last[1];
}

/** The houses' clock: minutes past midnight, a little behind at first, and never quite still. */
export class HouseClock {
  private last: number | undefined;
  private since = -Infinity;

  at({
    minutes,
    fixed,
    still,
    now,
    shared,
  }: Pick<HomesScene, 'minutes' | 'fixed' | 'still' | 'now' | 'shared'>): number {
    const off = this.last === undefined ? DAY : Math.abs(minutes - this.last);
    if (Math.min(off, DAY - off) > CLOCK.jump || this.last === undefined) this.since = now;
    this.last = minutes;
    if (still) return minutes;
    const left = Math.max(0, 1 - (now - this.since) / 1000 / CLOCK.seconds);
    const [back, on] = CLOCK.drift;
    const turn = ((shared / CLOCK.round) % 1) * 2;
    const drift = fixed ? back + (on - back) * (turn < 1 ? turn : 2 - turn) : 0;
    return minutes + drift - CLOCK.behind * left ** 1.4;
  }
}

/** What a home has on: how many of its other rooms are lit (0-1), or nothing at all. */
export type Lights = { rooms: number; television: boolean };
/** Only the lamp of the room it lives in. */
const ONE_ON: Lights = { rooms: 0, television: false };
type Shares = Record<'home' | 'soon' | 'bed' | 'late' | 'rise' | 'tv', number>;

const sharesAt = ({ home, bed, rise, tv }: RuntimeEvening, hour: number): Shares => ({
  home: reached(home, hour),
  soon: reached(home, hour - ONE_LAMP),
  bed: reached(bed, hour),
  late: reached(bed, hour + ONE_LAMP),
  rise: reached(rise, hour),
  tv: reached(tv, hour),
});

/** What the home `seed` has on, on the night that began on `day`; undefined while it is dark. */
export function lightsOf(
  seed: number,
  day: number,
  hour: number,
  shares: Shares,
  dinner: RuntimeEvening['dinner'],
): Lights | undefined {
  const comes = sample(seed, day, 1);
  const goes = sample(seed, day, 2);
  const early = sample(seed, day, 3) < shares.rise;
  if ((comes >= shares.home || goes < shares.bed) && !early) return undefined;
  if (early || comes >= shares.soon || goes < shares.late) return ONE_ON;
  const meal = hour - (dinner[0] + (dinner[1] - dinner[0]) * sample(seed, day, 4));
  const television = sample(seed, day, 5) < shares.tv;
  if (meal >= MEAL.from && meal < MEAL.to) return { rooms: ROOMS.dinner, television };
  return { rooms: meal < MEAL.about ? ROOMS.evening : ROOMS.late, television };
}

/** A home with insects at a lamp close by: since when, real s, and when they were last there. */
type Hushed = { readonly seed: number; readonly since: number; seen: number; off?: boolean };

/** Whether it keeps its lights off because of them. */
export function hushed({ seed, since, seen }: Hushed, now: number): boolean {
  const after = now - since - between(HUSH.after, sample(seed, 0, 21));
  if (after < 0 || now - seen >= between(HUSH.over, sample(seed, 0, 22))) return false;
  return (after / between(HUSH.round, sample(seed, 0, 23))) % 1 < HUSH.off;
}

/** A home that switched its lights off for the insects, or back on, or off because they go to bed. */
export type Switched = { at: LngLat; off: boolean; seed: number; bed?: true };

export class Homes {
  private readonly clock = new HouseClock();
  /** Four bytes a feature: rooms, dice, television, and how bright its roof is; 0 for no home. */
  private texels = new Uint8Array(HOMES_WIDE * 4 * 16);
  private told = -Infinity;
  /** The rows that the texture doesn't have yet. */
  private dirty: [first: number, last: number] | undefined;
  private held: { programs: Programs; texture: WebGLTexture; rows: number } | undefined;
  /** Who has just come in by the door, by index, and until when (real ms) that is why it is lit. */
  private readonly came = new Map<number, number>();
  private readonly expected = new Map<number, number>();
  private readonly insects = new Map<number, Hushed>();
  /** The records of those near a swarm, a tile each, for as long as the swarms are the same. */
  private near = { swarms: NONE, of: new WeakMap<Float32Array, readonly number[]>() };
  /** The tiles, by their homes, where by day every lamp is out and every roof as it stays. */
  private resting = new WeakSet<Float32Array>();
  /** The nearest that have a television on. */
  televisions: readonly LngLat[] = [];
  /** Who switched theirs the last time all were told. */
  switched: readonly Switched[] = [];
  /** The houses' hour, 12 to 36, and the day it was at noon. */
  private hour = 12;
  private day = 0;

  constructor(private readonly evening: RuntimeEvening) {}

  /** Someone is on their way to this one: it stays dark until they `arrive`. */
  expect(index: number, now: number) {
    this.expected.set(index, now + EXPECTED_MS);
  }
  /** They are through the door: the light is on, until the hour has it that way. */
  arrive(index: number, now: number) {
    this.expected.delete(index);
    this.came.set(index, now + ARRIVED_MS);
  }
  lit(index: number): boolean {
    return (this.texels[index * 4] ?? 0) > 0;
  }
  /** Whether nobody lives there (raster/homes.ts `isEmpty`). */
  empty(index: number): boolean {
    return this.texels[index * 4 + 2] === EMPTY_HOME;
  }
  /** What share of all homes still comes home before this one does: less than 0 once it has. */
  turn(seed: number): number {
    return sample(seed, this.day, 1) - reached(this.evening.home, this.hour);
  }

  /** Tells every home in these tiles its lamps; whether that changed any. */
  update(scene: HomesScene): boolean {
    const { now, daylight, still, tiles, camera, swarms = NONE } = scene;
    if (now >= this.told && now - this.told < STEP.seconds * 1000) return false;
    if (camera.zoom < STEP.zoom) return false;
    this.told = now;
    // An evening is all of one night, that of the day it began on.
    const after = scene.minutes < NOON;
    this.day = scene.day - +after;
    this.hour = this.clock.at(scene) / 60 + (after ? 24 : 0);
    const { hour, day, evening } = this;
    const shares = sharesAt(evening, hour);
    this.trackInsects(tiles, swarms, now / 1000);

    const night = nightAt(daylight);
    const dark = Math.round(255 * (1 - (1 - DARK) * night));
    // By day nobody has a light on but who has just come home.
    const idle = night === 0 && !this.came.size;
    if (!idle) this.resting = new WeakSet();
    const sets: { tile: TileDraw['tile']; x: number; y: number; far: number }[] = [];
    const switched: Switched[] = [];
    let changed = false;
    for (const { tile, mesh } of tiles) {
      const { homes } = mesh;
      if (!homes || this.resting.has(homes)) continue;
      let settled = idle;
      const here = lngLatToTile(tile, camera.lng, camera.lat);
      const meters = metersPerUnit(tile);
      for (let i = 0; i < homes.length; i += HOME_STRIDE) {
        const [index, x, y, seed] = [homes[i]!, homes[i + 1]!, homes[i + 2]!, homes[i + 3]!];
        const at = index * 4;
        const empty = seed < 0;
        if (at >= this.texels.length) this.grow(at);
        const t = this.texels;
        const known = t[at + 3]! > 0;
        // Some want light at once as it gets dark, others late.
        const dusk = !empty && night * DUSK > sample(seed, day, 6);
        let lights = dusk ? lightsOf(seed, day, hour, shares, evening.dinner) : undefined;
        const asleep = dusk && !lights;
        const came = this.came.get(index);
        if (came !== undefined && !empty) {
          if (lights || now >= came) this.came.delete(index);
          else lights = ONE_ON;
        }
        if ((this.expected.get(index) ?? 0) > now) lights = undefined;
        const insects = this.insects.get(index);
        if (insects && lights) {
          const off = hushed(insects, now / 1000);
          if (known && off !== !!insects.off)
            switched.push({ at: tileToLngLat(tile, { x, y }), off, seed });
          insects.off = off;
          if (off) lights = undefined;
        }
        const rooms = lights ? Math.max(1, Math.round(255 * lights.rooms)) : 0;
        const bright = lights ? 255 : dark;
        const television = empty ? EMPTY_HOME : lights?.television ? 255 : 0;
        if (lights?.television) {
          const far = Math.hypot(x - here.x, y - here.y) * meters;
          if (far < TELEVISIONS.reach) sets.push({ tile, x, y, far });
        }
        // One room after another, but at once where nobody has seen it yet.
        const ease = !known || still ? Infinity : 1;
        const next = [
          towards(t[at]!, rooms, STEP.rooms * ease),
          seed & 255,
          television,
          towards(t[at + 3]!, bright, STEP.bright * ease),
        ];
        if (next.every((byte, k) => byte === t[at + k])) continue;
        // The last lamp of the day.
        if (asleep && known && !next[0] && t[at]! > 0)
          switched.push({ at: tileToLngLat(tile, { x, y }), off: true, seed, bed: true });
        t.set(next, at);
        const row = Math.floor(index / HOMES_WIDE);
        const [first, last] = this.dirty ?? [row, row];
        this.dirty = [Math.min(first, row), Math.max(last, row)];
        changed = true;
        settled = false;
      }
      if (settled) this.resting.add(homes);
    }
    this.switched = switched;
    this.televisions = sets
      .sort((a, b) => a.far - b.far)
      .slice(0, TELEVISIONS.most)
      .map(({ tile, x, y }) => tileToLngLat(tile, { x, y }));
    return changed;
  }

  /** The texture the shader looks them up in. */
  texture(gl: GL, programs: Programs): WebGLTexture {
    const { texels, held, dirty } = this;
    const rows = texels.length / 4 / HOMES_WIDE;
    this.dirty = undefined;
    if (held?.programs !== programs || held.rows !== rows) {
      if (held?.programs === programs) gl.deleteTexture(held.texture);
      const texture = createTexture(gl, gl.RGBA8, gl.RGBA, HOMES_WIDE, rows, texels);
      this.held = { programs, texture, rows };
      return texture;
    }
    if (dirty) {
      const [first, last] = dirty;
      const wide = HOMES_WIDE * 4;
      gl.bindTexture(gl.TEXTURE_2D, held.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, first, HOMES_WIDE, last - first + 1, gl.RGBA, gl.UNSIGNED_BYTE, texels.subarray(first * wide, (last + 1) * wide)); // prettier-ignore
    }
    return held.texture;
  }

  private grow(at: number) {
    let size = this.texels.length;
    while (size <= at) size *= 2;
    const more = new Uint8Array(size);
    more.set(this.texels);
    this.texels = more;
  }

  /** Finds the homes with insects near, and forgets those who have been rid of them for a while. */
  private trackInsects(tiles: readonly TileDraw[], swarms: readonly Swarm[], now: number) {
    if (!swarms.length && !this.insects.size) return;
    if (this.near.swarms !== swarms) this.near = { swarms, of: new WeakMap() };
    for (const { tile, mesh } of swarms.length ? tiles : []) {
      const { homes } = mesh;
      if (!homes) continue;
      let near = this.near.of.get(homes);
      if (!near) this.near.of.set(homes, (near = nearLamps(homes, tile, swarms)));
      for (const i of near) {
        const known = this.insects.get(homes[i]!);
        if (known) known.seen = now;
        else this.insects.set(homes[i]!, { seed: homes[i + 3]!, since: now, seen: now });
      }
    }
    for (const [index, { seen }] of this.insects)
      if (now - seen > HUSH.over[1]) this.insects.delete(index);
  }
}

/** The records of the homes that a lamp with insects is close to. */
function nearLamps(homes: Float32Array, tile: TileDraw['tile'], swarms: readonly Swarm[]) {
  const reach = HUSH.reach / metersPerUnit(tile);
  const lamps = swarms
    .map(({ at }) => lngLatToTile(tile, ...at))
    .filter(({ x, y }) => Math.min(x, y) > -reach && Math.max(x, y) < EXTENT + reach);
  const near: number[] = [];
  for (let i = 0; lamps.length && i < homes.length; i += HOME_STRIDE)
    if (lamps.some(({ x, y }) => Math.hypot(homes[i + 1]! - x, homes[i + 2]! - y) < reach))
      near.push(i);
  return near;
}
