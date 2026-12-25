/**
 * Streets under water after hard rain (SPEC.md §4 "Storms"). The rain that has come down adds up
 * (`stepSoak`), and from some of it on the water stands in the low places, higher and wider the more
 * there is; afterwards it drains away. Where the ground is low is always the same: hollows of a
 * hundred meters or so, laid out in meters like the puddles', and lower still in the lowlands that
 * the city's pack knows of. Nothing here is drawn at random, so the shaders, the simulation and the
 * legend, which all read `floodAt`, agree on every place. Over a storm drain that is clogged the water
 * stands in much less rain (`Pond`, storm/drains.ts), and all of them read `pondAt` for that.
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
  /** From how much of that rain on the creeks and the river swell with what runs into them, up to all of it. */
  swells: [45, 260],
  low: utilitySeed('flood:low'),
  inlet: utilitySeed('flood:bay'),
} as const;

/**
 * The water over a clogged drain: how much narrower it is than long, and how uneven its edge, as
 * shares of that; and how many of them are told of at most.
 */
export const PONDS = { slim: 0.56, ragged: 0.75, most: 12 } as const;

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
/** How far the creeks and the rivers have swollen with it, 0-1: they run off sooner than the streets fill. */
export const swellOf = (soak: number): number => ramp(soak, ...FLOOD.swells);
/** Low ground that the pack knows of: its middle, m east and south of the sky's anchor, and how far it reaches. */
export type Lowland = { at: Meters; radius: number };
/**
 * The water that stands over a clogged drain: its middle, which way the street runs there, how far it
 * reaches along that, m, and how deep it is in the middle, m.
 */
export type Pond = { at: Meters; way: Meters; long: number; deep: number };
type Anchor = ReturnType<typeof skyAnchor>;
/** The water over the city just now, for whoever has only a place's coordinates. */
export type Flood = {
  level: number;
  /** What the ground is measured from: the sky's anchor, as for the gusts. */
  anchor: Anchor;
  lowlands: readonly Lowland[];
  ponds?: readonly Pond[];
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
/** How deep the water over the clogged drains is on the street at a place, m; dry from 0 down. */
export function pondAt(at: Meters, ponds: readonly Pond[] = []): number {
  let deep = -1;
  for (const pond of ponds) {
    const [x, y] = [at[0] - pond.at[0], at[1] - pond.at[1]];
    if (Math.abs(x) > 2 * pond.long || Math.abs(y) > 2 * pond.long) continue;
    const along = (x * pond.way[0] + y * pond.way[1]) / pond.long;
    const across = (y * pond.way[0] - x * pond.way[1]) / (pond.long * PONDS.slim);
    const uneven = PONDS.ragged * (skyNoise(at, PUDDLES.hollows, PUDDLES.hollow) - 0.5);
    deep = Math.max(deep, pond.deep * (1 - (along * along + across * across) * (1 + uneven)));
  }
  return deep;
}
/** How deep the water stands on the street at a place on the map, m; dry from 0 down. */
export function floodOverMap(flood: Flood | undefined): (lng: number, lat: number) => number {
  if (!flood) return () => -1;
  const { level, anchor, lowlands, ponds } = flood;
  return (lng, lat) => {
    const at = metersFrom(anchor, lng, lat);
    return Math.max(floodAt(at, level, lowlands), pondAt(at, ponds));
  };
}

/**
 * The water as the shaders are told of it, in the wrapped meters that `skyGrid` counts the view's
 * cells in; and the mud it left, if it stood higher lately (life/mire.ts).
 */
export type FloodView = {
  level: number;
  lowlands: readonly Lowland[];
  ponds?: readonly Pond[];
  mire?: Mire | undefined;
};
/** `world` is the grid's (`GridPlacement`), and `cells` how many columns and rows of it are drawn. */
export function floodInView(
  { level, anchor, lowlands, ponds = [] }: Flood,
  world: readonly [number, number, number, number],
  cells: readonly [number, number],
): FloodView {
  const { meterOrigin, meterStep } = skyGrid(anchor, world);
  // Where the first cell really is; the wrap brings places 8 km apart together.
  const from = [0, 1].map(
    (i) => (world[i + 2]! / world[i]! - anchor.point[i]!) * anchor.meters,
  ) as [number, number];
  const near = (at: Meters, radius: number) =>
    ([0, 1] as const).every(
      (i) => at[i] + radius > from[i] && at[i] - radius < from[i] + cells[i] * meterStep[i],
    );
  const wrapped = (at: Meters): Meters => [
    at[0] - from[0] + meterOrigin[0],
    at[1] - from[1] + meterOrigin[1],
  ];
  return {
    level,
    lowlands: lowlands
      .filter(({ at, radius }) => near(at, radius))
      .map(({ at, radius }) => ({ at: wrapped(at), radius })),
    ponds: ponds
      .filter(({ at, long }) => near(at, 1.5 * long))
      .slice(0, PONDS.most)
      .map((pond) => ({ ...pond, at: wrapped(pond.at) })),
  };
}

const NO_LOWLANDS = Array<number>(3 * MAX_LOWLANDS).fill(0);
const NO_MIRE = [0, 0];
const NO_PONDS = Array<number>(4 * PONDS.most).fill(0);
const NO_DEPTHS = Array<number>(PONDS.most).fill(0);
const DRY = {
  u_flood: 0,
  u_mire: NO_MIRE,
  u_lowlandCount: 0,
  u_lowlands: NO_LOWLANDS,
  u_pondCount: 0,
  u_ponds: NO_PONDS,
  u_pondDepths: NO_DEPTHS,
};
/** What `floodGlsl` asks for. */
export function floodUniforms(flood: FloodView | undefined) {
  // As long as the water stands at its highest there is no mud to be seen.
  const mire = flood?.mire && flood.mire.peak > flood.level ? flood.mire : undefined;
  const ponds = flood?.ponds ?? [];
  if (!flood || (flood.level <= 0 && !mire && !ponds.length)) return DRY;
  const u_lowlands = [...NO_LOWLANDS];
  flood.lowlands.forEach(({ at, radius }, i) => u_lowlands.splice(i * 3, 3, ...at, radius));
  return {
    u_flood: flood.level,
    u_mire: mire ? [mire.peak, mire.age] : NO_MIRE,
    u_lowlandCount: flood.lowlands.length,
    u_lowlands,
    u_pondCount: ponds.length,
    // Its middle, and the way it lies: as long as one over how far it reaches.
    u_ponds: NO_PONDS.map((none, i) => {
      const pond = ponds[i >> 2];
      return pond ? (i & 2 ? pond.way[i & 1]! / pond.long : pond.at[i & 1]!) : none;
    }),
    u_pondDepths: NO_DEPTHS.map((none, i) => ponds[i]?.deep ?? none),
  };
}

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
/** Needs `skyNoiseGlsl` before it. */
export const floodGlsl = /* glsl */ `
uniform float u_flood;         // 0-1: how high the water stands in the low places
uniform vec2 u_mire;           // 0-1: how high it stood lately, if that was higher, and for how long it has been falling, s
uniform int u_lowlandCount;
uniform vec3 u_lowlands[${MAX_LOWLANDS}];  // the low ground in view: its middle and how far it reaches, m
uniform int u_pondCount;
uniform vec4 u_ponds[${PONDS.most}];       // the water over clogged drains: its middle, and which way it lies, 1/m
uniform float u_pondDepths[${PONDS.most}]; // and how deep that is in the middle, m
// How low a place is that is just at the edge of the water at this level.
float shoreAt(float level) { return max(${float(FLOOD.first)} - ${float(RISES)} * level, ${float(FLOOD.bottom)} - ${float(WELLS)} * level); }
// How high the water still stands as it leaves a place that was so deep under it at its peak, m.
float leaves(float stood, float peak) {
  float low = stood / ${float(FLOOD.depth)} + shoreAt(peak);
  return clamp(max((${float(FLOOD.first)} - low) / ${float(RISES)}, (${float(FLOOD.bottom)} - low) / ${float(WELLS)}), 0.0, peak);
}
// How deep the water over a clogged drain is on the street here, m, dry from 0 down.
float pondAt(vec2 meters) {
  float deep = -1.0;
  for (int i = 0; i < u_pondCount; i++) {
    vec2 off = meters - u_ponds[i].xy, way = u_ponds[i].zw;
    vec2 at = vec2(dot(off, way), (off.y * way.x - off.x * way.y) / ${float(PONDS.slim)});
    float far = dot(at, at);
    if (far > 4.0) continue;
    far *= 1.0 + ${float(PONDS.ragged)} * (skyNoise(meters, ${PUDDLES.hollows}, ${PUDDLES.hollow}u) - 0.5);
    deep = max(deep, u_pondDepths[i] * (1.0 - far));
  }
  return deep;
}
// How low the ground lies here but for its bays and little hollows.
float lowestAt(vec2 meters) {
  float low = 0.0;
  for (int i = 0; i < u_lowlandCount; i++)
    low = max(low, clamp(2.0 - 2.0 * distance(meters, u_lowlands[i].xy) / u_lowlands[i].z, 0.0, 1.0));
  return ${float(FLOOD.lowland)} * low + ${float(FLOOD.share)} * skyNoise(meters, ${FLOOD.lows}, ${FLOOD.low}u);
}
// How deep the water stands on a street here, m, dry from 0 down; and in y how deep it did at its
// highest, however deep that was. Beside the streets the ground is ${float(FLOOD.kerb)} m higher.
vec2 floodAt(vec2 meters) {
  float most = max(u_flood, u_mire.x), pond = pondAt(meters);
  if (most <= 0.0) return vec2(pond, -1.0);
  float low = lowestAt(meters);
  // Where even the lowest hollow would be dry, that is enough to know.
  if (low - shoreAt(most) <= ${float(FLOOD.share - 1)}) return vec2(pond, -1.0);
  low += ${float(FLOOD.bay)} * skyNoise(meters, ${FLOOD.bays}, ${FLOOD.inlet}u) + ${float(+(1 - FLOOD.share - FLOOD.bay).toFixed(4))} * skyNoise(meters, ${PUDDLES.hollows}, ${PUDDLES.hollow}u);
  return vec2(max(pond, u_flood <= 0.0 ? -1.0 : min(${float(FLOOD.deepest)}, (low - shoreAt(u_flood)) * ${float(FLOOD.depth)})), (low - shoreAt(most)) * ${float(FLOOD.depth)});
}
`;
