/**
 * The lights that lie in the water by night (SPEC.md §4 "Water"): each lamp, signal and lantern of the
 * season near enough to a river's or a pond's bank, and where its reflection goes. Seen from straight
 * above, a light on the bank throws a path of glints from the bank out over the water, across it; one
 * that stands on a bridge throws them out on its own side of the bridge.
 *
 * A boat's lamp has none: it hangs over the water and goes with the boat, so there is no bank to
 * begin at, and a round of warm ripples lies below it already (wildlife/lamp-light.ts).
 */
import { METERS_PER_DEGREE, offsetUtility } from '@atlas/shared';
import { inRow, type StreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import { sample } from '../life/random';
import type { SignalOffsets } from '../life/signals';
import type { VisibleAgent } from '../life/simulate';
import type { LngLat } from '../wildlife/scene';
import type { Shore } from '../wildlife/shore';
import { outletBelow, outletFrom, type Outlet } from './glint-bank';
import {
  burning,
  colorOf,
  gently,
  isLight,
  nightfall,
  strengthOf,
  type LightFixture,
} from './glint-colors';

/** One light's path of glints over the water. */
export type Glint = {
  /** Where on the water it begins: at the bank, or below a light that hangs over the water. */
  lng: number;
  lat: number;
  /** The way it goes from there, one meter east and south. */
  east: number;
  south: number;
  /** How far it goes, m: no further than the water does. */
  long: number;
  /** Its light's own color, 0-1 each, and how strong it is by now, 0-1. */
  color: readonly [number, number, number];
  power: number;
  /** Always the same for a light, 0-1: no two shimmer alike. */
  seed: number;
};

/** What the lights go by in a frame. */
export type GlintScene = {
  /** What stands in the streets, as it is drawn: switched off, broken or without power (power.ts). */
  fixtures: readonly StreetFixture[];
  agents: readonly VisibleAgent[];
  /** 0 by night to 1 by day, as the lamps go by it (life/lamp-day.ts). */
  lampDay: number;
  bounds: LngLatBounds;
  /** Seconds, for signals that blink and lanterns that change color; 0 with reduced motion. */
  time: number;
  /** The signals' clock (drawings/frame.ts `DrawingFrame.clock`), and what visitors did to them. */
  clock: { at: number; runs?: boolean; offsets?: SignalOffsets | undefined };
};

export const GLINTS = {
  /** A light this near to the water has all of its strength in it, m, and one this far off none. */
  near: 3,
  far: 26,
  /** The lanterns of a promenade have nothing before them but the bank: so near, and so far, m. */
  row: [17, 42],
  /** How long the path of a weak light is, m, and of a strong one. */
  long: [14, 28],
  /** The furthest it goes over the water, 0-1 of the way: those of two banks never cross. */
  over: 0.5,
  /** On a ditch it would be no longer than this, m, and there it has none. */
  least: 2.5,
  /** What is weaker than this isn't seen, 0-1. */
  faint: 0.02,
  /** How far out of the view a light still matters, m, and the glints themselves. */
  beyond: 48,
  edge: 2,
  /** A star hangs from the lamp behind it: so far aside its own path lies, m. */
  aside: 1.7,
  /** For how many lights the banks are looked up in a frame; the others wait for the next ones. */
  searches: 6,
} as const;

/** What never changes about a light's reflection while the water does not. */
type Path = {
  glint: { -readonly [Of in keyof Glint]: Glint[Of] };
  /** Where it ends. */
  end: LngLat;
  /** How strong it is while its light burns by night, 0-1. */
  strength: number;
};
/** What came of looking for the water, if there is any, and for which `Glints.water`. */
type Found = { path: Path | undefined; water: number };

const middleOf = (a: LngLat, b: LngLat): LngLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Roughly where a light is. */
function near(light: LightFixture): LngLat {
  if (light.kind === 'season-lantern') return light.lamp.base;
  if (light.kind !== 'season-installation') return light.base;
  return 'at' in light.record ? light.record.at : light.record.from;
}
/** What stays the same object for a light, whether it is without power now or not (power.ts). */
const keyOf = (light: LightFixture): object =>
  light.kind === 'season-lantern'
    ? light.lamp.forward
    : light.kind === 'season-installation'
      ? light.record
      : light.base;

/** Where a light shines from, where it stands, and the middle of its road, if it is beside one. */
type Stand = { head: LngLat; foot: LngLat; middle?: LngLat };
function standOf(light: LightFixture): Stand {
  switch (light.kind) {
    case 'streetlight': {
      const { base, tip, roadCenter, style } = light;
      return { head: style === 'lantern' ? base : tip, foot: base, middle: roadCenter };
    }
    case 'signal':
    case 'pedestrian-signal':
      return { head: light.base, foot: light.base, middle: light.forward };
    case 'season-lantern': {
      const { base, forward, right, roadCenter, seed } = light.lamp;
      const aside = seed & 1 ? GLINTS.aside : -GLINTS.aside;
      const [east, north] = [(right[0] - base[0]) * aside, (right[1] - base[1]) * aside];
      return {
        head: [forward[0] + east, forward[1] + north],
        foot: [base[0] + east, base[1] + north],
        middle: [roadCenter[0] + east, roadCenter[1] + north],
      };
    }
    case 'season-installation': {
      const { record } = light;
      const at = 'at' in record ? record.at : middleOf(record.from, record.to);
      return { head: at, foot: at };
    }
  }
}

const strongest = (a: Glint, b: Glint) => b.power - a.power || a.seed - b.seed;

export class Glints {
  /** By `keyOf`, so what is gone from the map goes from here as well. */
  private readonly found = new WeakMap<object, Found>();
  /** Goes up whenever the water is another. */
  private water = 0;
  private searches = 0;
  private readonly seen: Glint[] = [];

  constructor(private readonly shore: Shore) {}

  /**
   * The shore has other tiles, or its rivers stand higher or lower (`Shore.update`). Each light keeps
   * what it had until its turn to be looked up again, so nothing goes dark while the map is dragged.
   */
  clear() {
    this.water++;
  }

  /** Those in this frame, strongest first, no more than `most`. The next call takes them back. */
  of(scene: GlintScene, most: number): readonly Glint[] {
    const { seen } = this;
    seen.length = 0;
    const night = nightfall(scene.lampDay);
    if (night <= 0 || most <= 0) return seen;
    this.searches = GLINTS.searches;
    const [west, south, east, north] = scene.bounds;
    const up = 1 / METERS_PER_DEGREE;
    const across = up / Math.cos((((south + north) / 2) * Math.PI) / 180);
    for (const fixture of scene.fixtures) {
      if (!isLight(fixture)) continue;
      const [lng, lat] = near(fixture);
      const { beyond, edge } = GLINTS;
      if (lng < west - beyond * across || lng > east + beyond * across) continue;
      if (lat < south - beyond * up || lat > north + beyond * up) continue;
      const path = this.pathOf(fixture);
      if (!path) continue;
      const { glint, end } = path;
      if (Math.max(glint.lng, end[0]) < west - edge * across) continue;
      if (Math.min(glint.lng, end[0]) > east + edge * across) continue;
      if (Math.max(glint.lat, end[1]) < south - edge * up) continue;
      if (Math.min(glint.lat, end[1]) > north + edge * up) continue;
      const color = colorOf(fixture, scene);
      if (!color) continue;
      glint.power = path.strength * night * burning(fixture, scene);
      if (glint.power < GLINTS.faint) continue;
      glint.color = color;
      seen.push(glint);
    }
    seen.sort(strongest);
    if (seen.length > most) seen.length = most;
    return seen;
  }

  private pathOf(light: LightFixture): Path | undefined {
    const key = keyOf(light);
    const known = this.found.get(key);
    if (known && (known.water === this.water || !this.searches)) return known.path;
    if (!this.searches) return undefined;
    const stand = standOf(light);
    // There may be water that nobody knows of: it is asked again.
    if (!this.shore.knows(stand.foot)) return undefined;
    this.searches--;
    const path = this.lay(light, stand);
    this.found.set(key, { path, water: this.water });
    return path;
  }

  private lay(light: LightFixture, { head, foot, middle }: Stand): Path | undefined {
    const { shore } = this;
    const [near, far] = inRow(light) ? GLINTS.row : [GLINTS.near, GLINTS.far];
    let outlet: Outlet | undefined;
    if (shore.wet(foot)) outlet = outletBelow(shore, foot, middle);
    // At the end of a bridge a lamp stands on the bank and leans out over the water.
    else outlet = outletFrom(shore, shore.wet(head) ? foot : head, far);
    if (!outlet) return undefined;
    const { at, way, away, room } = outlet;
    const strength = strengthOf(light) * (1 - gently(away, [near, far]));
    const [weak, strong] = GLINTS.long;
    const long = Math.min(weak + (strong - weak) * strength, GLINTS.over * room);
    if (strength < GLINTS.faint || long < GLINTS.least) return undefined;
    const [lng, lat] = at;
    // By where it is, to a meter or so: tiles of two zooms don't put it at quite the same place.
    const seed = sample(Math.round(head[0] * 1e5), Math.round(head[1] * 1e5), 811);
    return {
      glint: {
        ...{ lng, lat, east: way[0], south: -way[1], long, seed },
        ...{ color: [0, 0, 0], power: 0 },
      },
      end: offsetUtility([lng, lat], way[0] * long, way[1] * long),
      strength,
    };
  }
}
