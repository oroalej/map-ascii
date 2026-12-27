import { mod } from '../math';
import { utilitySeed, type BBox } from '@atlas/shared';
import { project, TILE_SIZE } from '../camera';
import { cellHash } from '../glyphs/select';
import { MERCATOR_METERS } from '../raster/tile-space';
import { once } from '../shaders/once';
import type { WindNow } from './wind';

/** Shared CPU/shader constants. The octave lattices tile the fixed meter wrap. */
export const SKY = {
  wrap: 8192,
  /** The clouds' shapes: patches some 340 m and 130 m across, */
  coarseCells: 24,
  fineCells: 61,
  coarseWeight: 0.55,
  fineWeight: 0.3,
  /** and the bulges of 40 m and 16 m along their rims. */
  rims: [
    { cells: 197, weight: 0.1 },
    { cells: 512, weight: 0.05 },
  ],
  spellSeconds: 3 * 3600,
  wobbleSeconds: 40 * 60,
  wobbleWeight: 0.1,
  clearEdge: 0.32,
  cloudyEdge: 0.85,
  maxCover: 0.75,
  /** By day there are always so many: fair weather has its clouds too. */
  fair: 0.3,
  /**
   * How wide a shadow's rim is, in the noise that makes the clouds: a few meters on the ground.
   * Any softer, and nobody would see it between one character and the next.
   */
  rim: 0.008,
  shadow: 0.22,
  moonLoss: 0.8,
  speed: 10 / 0.7,
  maxDt: 0.25,
  dirtyCover: 0.01,
  detailMin: 0.05,
  detailPixels: 4,
  coarsePurpose: utilitySeed('sky:coarse'),
  finePurpose: utilitySeed('sky:fine'),
  rimPurpose: utilitySeed('sky:rim'),
} as const;

/** The noises a cloud is made of: its shape's two, then its rim's. */
export const OCTAVES = [
  { cells: SKY.coarseCells, weight: SKY.coarseWeight, purpose: SKY.coarsePurpose },
  { cells: SKY.fineCells, weight: SKY.fineWeight, purpose: SKY.finePurpose },
  ...SKY.rims.map((rim) => ({ ...rim, purpose: SKY.rimPurpose })),
];

/** Dawn mist over water (`mistAmount`, shaders/glyph.ts `mistOver`). */
export const MIST = {
  /** Sun altitudes, degrees: it thickens to `full` and thins from `hold` until `gone`. */
  start: -8,
  full: 0,
  hold: 3,
  gone: 14,
  /** How much a day can fall short of its month: `0.6 + 0.4 × hash`. */
  dayBase: 0.6,
  dayRange: 0.4,
  /** The most of the ground's color it can hide. */
  alpha: 0.35,
  /** Of the clouds' drift speed. */
  speed: 0.15,
  /** Lattice cells per wrap: patches of about 160 m and 60 m. */
  coarseCells: 51,
  fineCells: 137,
  coarseWeight: 0.6,
  fineWeight: 0.4,
  /** How strongly it reaches ground beside the water. */
  edgeWeight: 0.45,
  /** How far away that can be, cells. */
  edgeCells: 3,
  coarsePurpose: utilitySeed('mist:coarse'),
  finePurpose: utilitySeed('mist:fine'),
} as const;

/** The same morning's fog over the fields (life/mist.ts `FOG_BANKS`), which burns off later. */
export const FOG = {
  start: MIST.start,
  full: MIST.full,
  hold: MIST.hold,
  gone: 34,
  /** How fast it creeps along with the season's wind, m/s. */
  creep: 0.2,
} as const;
/**
 * When both lift by the clock, minutes: a winter sun far from the equator never climbs to `gone`.
 * Nearer to it they are gone before that.
 */
const LIFTS = [9 * 60, 12 * 60] as const;
/** The sun altitudes between which one of the two comes and goes. */
type Morning = Readonly<Record<'start' | 'full' | 'hold' | 'gone', number>>;

export type Meters = readonly [number, number];

/** How the clouds' shape lies on the ground (cloud-looks.ts). */
export type CloudField = {
  /** The way it is turned, east and south, in whole numbers: anything else would not tile. */
  way: Meters;
  /** Lattice cells of `SKY.wrap` along that way and across it, of the large patches and the small. */
  cells: readonly [number, number, number, number];
  /** Of the clouds' drift speed. */
  speed: number;
};
/** The clouds of a city that has the same ones all year. */
export const SAME_CLOUDS: CloudField = {
  way: [1, 0],
  cells: [SKY.coarseCells, SKY.coarseCells, SKY.fineCells, SKY.fineCells],
  speed: 1,
};
const wrap = (v: number, period: number = SKY.wrap): number => mod(v, period);
const ease = (v: number): number => v * v * (3 - 2 * v);
/** How far `v` is from `a` to `b`, 0–1. */
export const ramp = (v: number, a: number, b: number): number =>
  Math.max(0, Math.min(1, (v - a) / (b - a)));
export const smoothstep = (a: number, b: number, v: number): number => ease(ramp(v, a, b));
/** A fixed random number for a whole `x` and a seed, 0–1. */
export const hashed = (x: number, y: number): number => (cellHash(x, y) >>> 8) / 16777216;
const timeNoise = (seconds: number, period: number, seed: number): number => {
  const t = seconds / period,
    k = Math.floor(t);
  return hashed(k, seed) + (hashed(k + 1, seed) - hashed(k, seed)) * ease(t - k);
};

/**
 * One replacement point for future climate cover; depends only on the shown city moment, on how far
 * a passing shower's clouds have closed the sky (`gathered`, showers.ts), up to overcast, and on the
 * `daylight`, under which a few clouds always come up.
 */
export function cloudCover(moment: Date, seed: number, gathered = 0, daylight = 0): number {
  const seconds = moment.getTime() / 1000;
  const spell = timeNoise(seconds, SKY.spellSeconds, utilitySeed('cover:spell', seed));
  const wobble = timeNoise(seconds, SKY.wobbleSeconds, utilitySeed('cover:wobble', seed));
  const cover = Math.max(
    SKY.fair * daylight,
    SKY.maxCover *
      smoothstep(
        SKY.clearEdge,
        SKY.cloudyEdge,
        spell * (1 - SKY.wobbleWeight) + wobble * SKY.wobbleWeight,
      ),
  );
  return gathered < 1 ? cover + (1 - cover) * gathered : 1;
}

/** How far broken clouds have closed to one gray sky, 0–1: under that one nothing has a shadow. */
export const closedSky = (cover: number): number => ramp(cover, SKY.maxCover, 1);

/**
 * How much of the moonlight comes through: most of it between broken clouds, so that the night goes by
 * the moon's phase, and a fifth once the sky has closed.
 */
export const moonThrough = (cover: number): number => 1 - SKY.moonLoss * cover * cover;

/** Bounds midpoint, independent of camera, density, DPR and the city's display name. */
export function skyAnchor(bounds: BBox) {
  const lng = (bounds[0] + bounds[2]) / 2,
    lat = (bounds[1] + bounds[3]) / 2;
  return {
    point: project(lng, lat, 0),
    meters: (MERCATOR_METERS * Math.cos((lat * Math.PI) / 180)) / TILE_SIZE,
    seed: utilitySeed(`sky:${Math.round(lng * 1e4)},${Math.round(lat * 1e4)}`),
  };
}

/** Float64 subtraction happens here before upload, preserving precision at street zoom. */
export function skyGrid(
  anchor: ReturnType<typeof skyAnchor>,
  world: readonly [number, number, number, number],
) {
  const [sx, sy, col, row] = world,
    [x, y] = anchor.point,
    k = anchor.meters;
  return {
    meterOrigin: [wrap((col / sx - x) * k), wrap((row / sy - y) * k)] as Meters,
    meterStep: [k / sx, k / sy] as Meters,
  };
}

/** Where a place is on the ground its patches are anchored to, m (`skyGrid`). */
export function skyMeters(
  { point: [x, y], meters }: Pick<ReturnType<typeof skyAnchor>, 'point' | 'meters'>,
  [lng, lat]: readonly [number, number],
): Meters {
  const at = project(lng, lat, 0);
  return [wrap((at[0] - x) * meters), wrap((at[1] - y) * meters)];
}

/** Periodic float-coordinate value noise; scale is the number of lattice cells per wrap, down it `rows`. */
export function skyNoise(meters: Meters, scale: number, seed: number, rows = scale): number {
  const x = (wrap(meters[0]) / SKY.wrap) * scale,
    y = (wrap(meters[1]) / SKY.wrap) * rows;
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = ease(x - ix),
    fy = ease(y - iy);
  const at = (dx: number, dy: number) => hashed(wrap(ix + dx, scale), wrap(iy + dy, rows) ^ seed);
  const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
  const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
  return top + (bottom - top) * fy;
}

/**
 * How high the noise has to be for a cloud, so that `cover` is the share of the ground they shade:
 * it is seldom far from its middle, so this bends at both ends.
 */
export function cloudLine(cover: number): number {
  const bend = (share: number) => 0.17 * Math.max(0, 1 - share / 0.2) ** 3;
  return 0.7 - 0.405 * cover + bend(cover) - bend(1 - cover);
}

/** How far a place is in a cloud's shadow, 0–1: all or nothing but for a narrow rim. */
export function shadowAt(
  meters: Meters,
  cover: number,
  offset: Meters,
  seed: number,
  { way: [a, b], cells: patches }: CloudField = SAME_CLOUDS,
): number {
  if (cover <= 0) return 0;
  if (cover >= 1) return 1;
  const at: Meters = [meters[0] - offset[0], meters[1] - offset[1]];
  const turned: Meters = [a * at[0] + b * at[1], a * at[1] - b * at[0]];
  const noise = OCTAVES.reduce(
    (sum, { cells, weight, purpose }, i) =>
      sum +
      weight *
        (i < 2
          ? skyNoise(turned, patches[2 * i]!, seed ^ purpose, patches[2 * i + 1])
          : skyNoise(at, cells, seed ^ purpose)),
    0,
  );
  const line = cloudLine(cover);
  return smoothstep(line - SKY.rim, line + SKY.rim, noise);
}

/**
 * How much dawn mist lies out at this sun altitude, on a morning of `monthDensity` (the pack's
 * `climate.mist`, 0–1) and a `dayHash` that makes each day its own (0–1). None in a storm. `band` is
 * the water's or the fields'.
 */
export function mistAmount(
  altitude: number,
  monthDensity: number,
  dayHash: number,
  storm: boolean,
  band: Morning = MIST,
): number {
  if (storm || monthDensity <= 0) return 0;
  const envelope =
    altitude < band.hold
      ? smoothstep(band.start, band.full, altitude)
      : 1 - smoothstep(band.hold, band.gone, altitude);
  return envelope * monthDensity * (MIST.dayBase + MIST.dayRange * dayHash);
}

/** The morning's mist from the pack, or none: `altitude` falls through the same band at dusk. */
export function morningMist(
  months: readonly number[] | undefined,
  moment: { month: number; day: number; minutes: number },
  altitude: number,
  seed: number,
  storm: boolean,
  band?: Morning,
): number {
  const [from, noon] = LIFTS;
  if (!months || moment.minutes >= noon) return 0;
  const dayHash = utilitySeed(`mist:${moment.day}`, seed) / 0x100000000;
  const amount = mistAmount(altitude, months[moment.month - 1] ?? 0, dayHash, storm, band);
  return amount * (1 - smoothstep(from, noon, moment.minutes));
}

/**
 * How foggy a night is, 0–1: as much as the fields' fog comes to in the morning that it ends in, for
 * what comes down from the mountain before (mountain/valley-fog.ts).
 */
export const nightFog = (
  months: readonly number[] | undefined,
  { month, day, minutes }: { month: number; day: number; minutes: number },
  seed: number,
  storm: boolean,
): number => {
  const monthOf = (days: number) => new Date(days * 86_400_000).getUTCMonth() + 1;
  const next = minutes < 720 ? day : day + 1;
  // The last night of a month ends in the next one, but not where the visitor chose the month.
  const ends = month === monthOf(day) ? monthOf(next) : month;
  return morningMist(months, { month: ends, day: next, minutes: 0 }, FOG.full, seed, storm, FOG);
};

/**
 * How far the fog has crept by a time, in seconds since 1970: worked out rather than added up, so
 * every visitor sees the same banks at the same moment.
 */
export const creptFog = (seconds: number, dir: Meters): Meters => [
  wrap(dir[0] * FOG.creep * seconds),
  wrap(dir[1] * FOG.creep * seconds),
];

/** Positive downwind displacement. Inactive intervals are rebased by the atlas. */
export function driftClouds(
  offset: Meters,
  wind: WindNow,
  dt: number,
  reducedMotion: boolean,
  speed = 1,
): Meters {
  if (reducedMotion) return offset;
  const distance = Math.max(0, Math.min(SKY.maxDt, dt)) * wind.strength * SKY.speed * speed;
  return [wrap(offset[0] + wind.dir[0] * distance), wrap(offset[1] + wind.dir[1] * distance)];
}

export const skyNoiseGlsl = once(
  'SKY_NOISE',
  /* glsl */ `
float skyNoise(vec2 meters, ivec2 size, uint seed) {
  vec2 p = fract(meters / ${SKY.wrap}.0) * vec2(size);
  ivec2 c = ivec2(floor(p)), e = c + 1;
  vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  // Round again at the end. A division would do, but takes the shader compiler twice as long.
  c -= size * ivec2(greaterThanEqual(c, size));
  e -= size * ivec2(greaterThanEqual(e, size));
  vec4 corner = cornerHash(ivec4(c.x, e.x, c.x, e.x), ivec4(uvec4(c.yy, e.yy) ^ seed));
  vec2 row = mix(corner.xz, corner.yw, f.x);
  return mix(row.x, row.y, f.y);
}
float skyNoise(vec2 meters, int size, uint seed) { return skyNoise(meters, ivec2(size), seed); }
`,
);

/** What `cloudShadowGlsl` asks for besides, of the clouds there are now. */
export const fieldUniforms = ({ way, cells }: CloudField = SAME_CLOUDS) => ({
  u_cloudWay: way,
  u_cloudCells: cells,
});

/** The same as `shadowAt`. Needs `skyNoiseGlsl` before it. */
export const cloudShadowGlsl = /* glsl */ `
uniform ivec2 u_cloudWay;      // the way their shape is turned, and the lattice cells of its two patches
uniform ivec4 u_cloudCells;
const int CLOUD_CELLS[${OCTAVES.length}] = int[](${OCTAVES.map(({ cells }) => cells).join(', ')});
const float CLOUD_WEIGHTS[${OCTAVES.length}] = float[](${OCTAVES.map(({ weight }) => weight).join(', ')});
const uint CLOUD_PURPOSES[${OCTAVES.length}] = uint[](${OCTAVES.map(({ purpose }) => `${purpose}u`).join(', ')});
// With only the first two octaves, a cloud has its shape without the bulges of its rim.
float cloudShadow(vec2 meters, float cover, uint seed, int octaves) {
  if (cover <= 0.0) return 0.0;
  if (cover >= 1.0) return 1.0;
  vec2 bend = max(1.0 - vec2(cover, 1.0 - cover) / 0.2, 0.0);
  bend *= bend * bend * 0.17;
  float line = 0.7 - 0.405 * cover + bend.x - bend.y; // cloudLine
  float noise = octaves < ${OCTAVES.length} ? ${SKY.rims.reduce((sum, { weight }) => sum + weight, 0) / 2} : 0.0;
  vec2 way = vec2(u_cloudWay);
  vec2 turned = vec2(dot(meters, way), dot(meters, vec2(-way.y, way.x)));
  for (int i = 0; i < octaves; i++)
    // One call for all: some drivers write out each, and big programs would take seconds to link.
    noise += CLOUD_WEIGHTS[i] * skyNoise(
      i < 2 ? turned : meters,
      i == 0 ? u_cloudCells.xy : i == 1 ? u_cloudCells.zw : ivec2(CLOUD_CELLS[i]),
      seed ^ CLOUD_PURPOSES[i]);
  return smoothstep(line - ${SKY.rim}, line + ${SKY.rim}, noise);
}
`;
