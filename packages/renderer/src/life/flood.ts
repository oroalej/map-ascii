/**
 * Streets under water after hard rain (SPEC.md §4 "Storms"). The rain that has come down adds up
 * (`stepSoak`), and from some of it on the water stands in the low places, higher and wider the more
 * there is; afterwards it drains away. Where the ground is low is always the same: hollows of a
 * hundred meters or so, laid out in meters like the puddles', and lower still in the lowlands that
 * the city's pack knows of. Nothing here is drawn at random, so the shaders, the simulation and the
 * legend, which all read `floodAt`, agree on every place.
 */
import { MAX_LOWLANDS, utilitySeed, type FloodsConfig } from '@atlas/shared';
import { project } from '../camera';
import type { Mire } from './mire';
import { PUDDLES } from './puddles';
import { ramp, SKY, skyGrid, skyNoise, type Meters, type skyAnchor } from './sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
export const FLOOD = {
  /**
   * What the ground and the drains take, and what fills every low place, s of a shower's hardest rain.
   * No shower fills them: however long a downpour lasts, it is taken for `shower` s at most, which
   * bring the water about a third of the way.
   */
  from: 150,
  full: 540,
  shower: 285,
  /** A storm pours so much harder than a shower at its hardest. */
  storm: 3.75,
  /** Rain up to this hard, 0-1, runs off as it falls: only a downpour's water rises, or a storm's. */
  runsOff: 0.55,
  /** How long the water takes to go from its highest until the last of it, s. */
  drain: 260,
  /** Lattice cells in the sky's wrap: the low ground, and what makes its shores uneven. */
  lows: cells(150),
  bays: cells(40),
  /** How much of the lie of the land is the low ground's and the bays'; the puddles' hollows have the rest. */
  share: 0.66,
  bay: 0.26,
  /**
   * How low a place is that has water on it early on, and at last. Before that, until it stands
   * `fills` high, it wells up from the very `bottom`, or every hollow would be full all at once.
   */
  first: 0.86,
  last: 0.63,
  bottom: 1.02,
  fills: 0.3,
  /** How much lower the ground of a lowland lies, from half its radius in. */
  lowland: 0.15,
  /** Water where it is as low as can be, m for each 1 of the land's 0-1, and the most of it. */
  depth: 1.9,
  deepest: 0.5,
  /** How much higher everything beside the streets lies, m. */
  kerb: 0.12,
  low: utilitySeed('flood:low'),
  inlet: utilitySeed('flood:bay'),
} as const;

/** How deep water changes who gets through, m (the MMDA's flood gauge, "Storms" in the city's brief). */
export const WADE = {
  /** Shallower than this, it is only a wet street. */
  wet: 0.04,
  /** From here on light vehicles stay out: half a tire. */
  light: 0.33,
} as const;
/** What the flood looks like by day, 0xRRGGBB: murky, and nearly white where something stirs it up. */
export const FOAM = { water: 0x8c856b, crest: 0xf2efe6 } as const;

/** `dt` seconds later, where it pours as hard as `pour`: how much rain the ground still holds, `most` at most. */
export function stepSoak(was: number, pour: number, dt: number, most: number = FLOOD.full): number {
  const { full, from, drain, runsOff } = FLOOD;
  return pour > runsOff
    ? Math.max(was, Math.min(most, was + pour * dt))
    : // The drains are the slower the more they have to take meanwhile.
      Math.max(0, was - ((full - from) / drain) * (1 - (0.6 * pour) / runsOff) * dt);
}
/** How high the water stands with so much rain in the ground, 0 (nowhere) to 1. */
export const floodLevel = (soak: number): number => ramp(soak, FLOOD.from, FLOOD.full);
/** Low ground that the pack knows of: its middle, m east and south of the sky's anchor, and how far it reaches. */
export type Lowland = { at: Meters; radius: number };
type Anchor = ReturnType<typeof skyAnchor>;
/** The water over the city just now, for whoever has only a place's coordinates. */
export type Flood = {
  level: number;
  /** What the ground is measured from: the sky's anchor, as for the gusts. */
  anchor: Anchor;
  lowlands: readonly Lowland[];
};

/** Meters east and south of the anchor. */
export const metersFrom = ({ point, meters }: Anchor, lng: number, lat: number): Meters => {
  const [x, y] = project(lng, lat, 0);
  return [(x - point[0]) * meters, (y - point[1]) * meters];
};
export const lowlandsOf = (floods: FloodsConfig | undefined, anchor: Anchor): Lowland[] =>
  (floods?.lowlands ?? []).map(({ at, radius }) => ({ at: metersFrom(anchor, ...at), radius }));

/**
 * How low the ground lies at a place, m from the anchor: 0 on a rise, about 1 in the lowest hollows.
 * Where it is dry anyway with the water at a `level`, it needn't be told exactly.
 */
export function lowAt(at: Meters, lowlands: readonly Lowland[], level?: number): number {
  let own = 0;
  for (const { at: middle, radius } of lowlands) {
    const away = Math.hypot(at[0] - middle[0], at[1] - middle[1]) / radius;
    if (away < 1) own = Math.max(own, Math.min(1, 2 * (1 - away)));
  }
  const { lows, bays, share, bay } = FLOOD;
  const low = FLOOD.lowland * own + skyNoise(at, lows, FLOOD.low) * share;
  if (level !== undefined && low + 1 - share <= shoreAt(level)) return low;
  return (
    low +
    skyNoise(at, bays, FLOOD.inlet) * bay +
    skyNoise(at, PUDDLES.hollows, PUDDLES.hollow) * (1 - share - bay)
  );
}
/** How far its edge climbs over all of its rise, were it as fast as while the hollows fill, and as after. */
const WELLS = +((FLOOD.bottom - FLOOD.first) / FLOOD.fills + FLOOD.first - FLOOD.last).toFixed(4),
  RISES = +(FLOOD.first - FLOOD.last).toFixed(4);
/** How low a place is that is just at the water's edge. */
const shoreAt = (level: number) =>
  Math.max(FLOOD.first - RISES * level, FLOOD.bottom - WELLS * level);
/** How high it still stands as it leaves a place that was so deep under it at its `peak`, m. */
export function leaves(stood: number, peak: number): number {
  const low = stood / FLOOD.depth + shoreAt(peak);
  const level = Math.max((FLOOD.first - low) / RISES, (FLOOD.bottom - low) / WELLS);
  return Math.max(0, Math.min(peak, level));
}
/** How deep the water stands on a street that lies so low, m; dry from 0 down. */
export const depthAt = (low: number, level: number): number =>
  level <= 0 ? -1 : Math.min(FLOOD.deepest, (low - shoreAt(level)) * FLOOD.depth);
/** How deep it did where the water once stood at a level above none, m, however deep that was. */
export const stoodAt = (at: Meters, peak: number, lowlands: readonly Lowland[]): number =>
  (lowAt(at, lowlands, peak) - shoreAt(peak)) * FLOOD.depth;
export const floodAt = (at: Meters, level: number, lowlands: readonly Lowland[]): number =>
  level <= 0 ? -1 : depthAt(lowAt(at, lowlands, level), level);
/** How deep the water stands on the street at a place on the map, m; dry from 0 down. */
export function floodOverMap(flood: Flood | undefined): (lng: number, lat: number) => number {
  if (!flood || flood.level <= 0) return () => -1;
  const { level, anchor, lowlands } = flood;
  return (lng, lat) => floodAt(metersFrom(anchor, lng, lat), level, lowlands);
}

/**
 * The water as the shaders are told of it, in the wrapped meters that `skyGrid` counts the view's
 * cells in; and the mud it left, if it stood higher lately (life/mire.ts).
 */
export type FloodView = { level: number; lowlands: readonly Lowland[]; mire?: Mire | undefined };
/** `world` is the grid's (`GridPlacement`), and `cells` how many columns and rows of it are drawn. */
export function floodInView(
  { level, anchor, lowlands }: Flood,
  world: readonly [number, number, number, number],
  cells: readonly [number, number],
): FloodView {
  const { meterOrigin, meterStep } = skyGrid(anchor, world);
  // Where the first cell really is; the wrap brings places 8 km apart together.
  const from = [0, 1].map(
    (i) => (world[i + 2]! / world[i]! - anchor.point[i]!) * anchor.meters,
  ) as [number, number];
  const near = ({ at, radius }: Lowland, i: 0 | 1) =>
    at[i] + radius > from[i] && at[i] - radius < from[i] + cells[i] * meterStep[i];
  return {
    level,
    lowlands: lowlands
      .filter((land) => near(land, 0) && near(land, 1))
      .map(({ at, radius }) => ({
        at: [at[0] - from[0] + meterOrigin[0], at[1] - from[1] + meterOrigin[1]],
        radius,
      })),
  };
}

const NO_LOWLANDS = Array<number>(3 * MAX_LOWLANDS).fill(0);
const NO_MIRE = [0, 0];
const DRY = { u_flood: 0, u_mire: NO_MIRE, u_lowlandCount: 0, u_lowlands: NO_LOWLANDS };
/** What `floodGlsl` asks for. */
export function floodUniforms(flood: FloodView | undefined) {
  // As long as the water stands at its highest there is no mud to be seen.
  const mire = flood?.mire && flood.mire.peak > flood.level ? flood.mire : undefined;
  if (!flood || (flood.level <= 0 && !mire)) return DRY;
  const u_lowlands = [...NO_LOWLANDS];
  flood.lowlands.forEach(({ at, radius }, i) => u_lowlands.splice(i * 3, 3, ...at, radius));
  return {
    u_flood: flood.level,
    u_mire: mire ? [mire.peak, mire.age] : NO_MIRE,
    u_lowlandCount: flood.lowlands.length,
    u_lowlands,
  };
}

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
/** Needs `skyNoiseGlsl` before it. */
export const floodGlsl = /* glsl */ `
uniform float u_flood;         // 0-1: how high the water stands in the low places
uniform vec2 u_mire;           // 0-1: how high it stood lately, if that was higher, and for how long it has been falling, s
uniform int u_lowlandCount;
uniform vec3 u_lowlands[${MAX_LOWLANDS}];  // the low ground in view: its middle and how far it reaches, m
// How low a place is that is just at the edge of the water at this level.
float shoreAt(float level) { return max(${float(FLOOD.first)} - ${float(RISES)} * level, ${float(FLOOD.bottom)} - ${float(WELLS)} * level); }
// How high the water still stands as it leaves a place that was so deep under it at its peak, m.
float leaves(float stood, float peak) {
  float low = stood / ${float(FLOOD.depth)} + shoreAt(peak);
  return clamp(max((${float(FLOOD.first)} - low) / ${float(RISES)}, (${float(FLOOD.bottom)} - low) / ${float(WELLS)}), 0.0, peak);
}
// How deep the water stands on a street here, m, dry from 0 down; and in y how deep it did at its
// highest, however deep that was. Beside the streets the ground is ${float(FLOOD.kerb)} m higher.
vec2 floodAt(vec2 meters) {
  float most = max(u_flood, u_mire.x);
  if (most <= 0.0) return vec2(-1.0);
  float low = 0.0;
  for (int i = 0; i < u_lowlandCount; i++)
    low = max(low, clamp(2.0 - 2.0 * distance(meters, u_lowlands[i].xy) / u_lowlands[i].z, 0.0, 1.0));
  low = ${float(FLOOD.lowland)} * low + ${float(FLOOD.share)} * skyNoise(meters, ${FLOOD.lows}, ${FLOOD.low}u);
  // Where even the lowest hollow would be dry, that is enough to know.
  if (low - shoreAt(most) <= ${float(FLOOD.share - 1)}) return vec2(-1.0);
  low += ${float(FLOOD.bay)} * skyNoise(meters, ${FLOOD.bays}, ${FLOOD.inlet}u) + ${float(+(1 - FLOOD.share - FLOOD.bay).toFixed(4))} * skyNoise(meters, ${PUDDLES.hollows}, ${PUDDLES.hollow}u);
  return vec2(u_flood <= 0.0 ? -1.0 : min(${float(FLOOD.deepest)}, (low - shoreAt(u_flood)) * ${float(FLOOD.depth)}), (low - shoreAt(most)) * ${float(FLOOD.depth)});
}
`;
