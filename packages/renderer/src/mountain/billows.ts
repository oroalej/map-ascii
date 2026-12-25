/**
 * The clouds on a mountain (SPEC.md §4 "Clouds on the mountain") from straight above: heaps of round
 * puffs, large ones with smaller ones on them, that stand on the slopes from some height up. Each
 * puff swells and shrinks by its own clock, so that clouds gather puff by puff and thin out the same
 * way, and boil slowly in between. All of it is laid out in meters from the relief's north-west corner
 * and creeps along with the wind, while where they stand keeps to the mountain. `billowsGlsl` is the
 * shader's twin of these functions; a click asks this one whether it is on a cloud (index.ts).
 */
import { utilitySeed } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { ramp, SKY, skyNoise, type Meters } from '../life/sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = ramp(v, a, b);
  return t * t * (3 - 2 * t);
};

/** The puffs from the largest to those that only roughen them. */
export const PUFFS = [
  /**
   * `size` is how far apart they stand, m; `high` how much each adds to the heap; `slope` how much it
   * tilts it to the light; `turn` how long one takes to swell and shrink, s; `fast` how fast it
   * creeps, in the wind's.
   */
  { size: 380, high: 1, slope: 0.8, turn: 1500, fast: 1, seed: utilitySeed('billow:heap') },
  { size: 140, high: 0.42, slope: 0.7, turn: 420, fast: 1.05, seed: utilitySeed('billow:head') },
  { size: 60, high: 0.18, slope: 0.5, turn: 150, fast: 1.1, seed: utilitySeed('billow:knob') },
  { size: 25, high: 0.08, slope: 0.3, turn: 60, fast: 1.15, seed: utilitySeed('billow:curl') },
] as const;
/** Those that decide where there is any cloud; the rest is only what it looks like. */
export const SHAPE = 3;

export const HEAP = {
  /** How far a puff may stand off its place, and how wide it is, in its size. */
  stray: 0.7,
  wide: [0.42, 0.8],
  /** How much more cloud it takes from a puff's first sign to all of it, and for the last of them. */
  swell: 0.3,
  last: 0.92,
  /** The bends in the rows they would else stand in: how long, and how far, m. */
  bends: [
    { cells: cells(170), far: 120 },
    { cells: cells(60), far: 60 },
  ],
  /** Patches of more and of fewer, m, and between which shares of what there is. */
  patches: cells(1000),
  thick: [0.5, 1.45],
  /** From how far below their base, and up to how far above it, they come up, m. */
  foot: [160, 420],
  /** A large puff carries smaller ones, fewer at its rim; the loose ones beside it need so much. */
  carried: [0.35, 0.75],
  loose: 0.4,
  /** From this height of the heap on there is a cloud. */
  from: 0.12,
  /** How many characters wide a puff has to be to show: none at the first, all of it at the second. */
  fits: [1.8, 3.4],
  bend: utilitySeed('billow:bend'),
  patch: utilitySeed('billow:patch'),
} as const;

/** What they are at a moment, for both twins. */
export type Billows = {
  /** 0–1: how much of the slopes they cover, and from which height up, m. */
  share: number;
  base: number;
  /** How far they have crept, m, and how far along each size is in its turns, 0–1. */
  drift: Meters;
  turns: readonly number[];
};

/** How far along each size's turn is at a time, s. */
export const turnsAt = (seconds: number) => PUFFS.map(({ turn }) => (seconds / turn) % 1);

/** How much cloud there is to a place so high, m, by the patches there: 0–1. */
export function coverAt(at: Meters, high: number, { share, base, drift }: Billows): number {
  if (share <= 0) return 0;
  const there = smooth(base - HEAP.foot[0], base + HEAP.foot[1], high);
  if (there <= 0) return 0;
  const patch = skyNoise([at[0] - drift[0], at[1] - drift[1]], HEAP.patches, HEAP.patch);
  return Math.min(1, dense(share) * there * mix(...HEAP.thick, patch));
}
/** Where they stand they stand close: a share is told by how far down they come, too. */
const dense = (share: number) => (0.42 + 0.7 * share) * ramp(share, 0, 0.1);

type Puff = readonly [offX: number, offY: number, high: number];
const NONE: Puff = [0, 0, 0];
/** The highest puff of a size over a place, and how far off its middle that is. */
function puffAt([x, y]: Meters, size: number, seed: number, cover: number, turned: number): Puff {
  if (cover <= 0) return NONE;
  const [px, py] = [x / size, y / size],
    [cx, cy] = [Math.floor(px), Math.floor(py)];
  let best = NONE;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const hash = cellHash(cx + dx, (cy + dy) ^ seed);
      const part = (shift: number) => ((hash >>> shift) & 255) / 255;
      const rank = Math.abs(2 * ((part(16) + turned) % 1) - 1) * HEAP.last;
      const wide = mix(...HEAP.wide, part(24)) * smooth(0, HEAP.swell, cover - rank);
      const [offX, offY] = [
        px - (cx + dx + 0.5 + HEAP.stray * (part(0) - 0.5)),
        py - (cy + dy + 0.5 + HEAP.stray * (part(8) - 0.5)),
      ];
      const high = Math.sqrt(Math.max(0, wide * wide - offX * offX - offY * offY));
      if (high > best[2]) best = [offX, offY, high];
    }
  return best;
}

/** How high the clouds are heaped up over a place, where there is so much `cover`; none below `HEAP.from`. */
export function heapAt([x, y]: Meters, cover: number, { drift, turns }: Billows): number {
  if (cover <= 0) return 0;
  const lying: Meters = [x - drift[0], y - drift[1]];
  const [bx, by] = HEAP.bends.reduce<[number, number]>(
    ([sx, sy], { cells: size, far }) => [
      sx + far * (skyNoise(lying, size, HEAP.bend) - 0.5),
      sy + far * (skyNoise(lying, size, HEAP.bend + 1) - 0.5),
    ],
    [0, 0],
  );
  let high = 0,
    large = 0;
  PUFFS.slice(0, SHAPE).forEach(({ size, high: adds, fast, seed }, i) => {
    const share = i === 0 ? cover : carried(large, cover, i);
    const at: Meters = [x + bx - drift[0] * fast, y + by - drift[1] * fast];
    const [, , over] = puffAt(at, size, seed, share, turns[i]!);
    if (i === 0) large = over;
    high += adds * over;
  });
  return high;
}
const carried = (large: number, cover: number, size: number) =>
  large > 0
    ? mix(...HEAP.carried, smooth(0, 0.2, large)) * ramp(cover, 0, 0.3)
    : size === 1
      ? Math.max(0, cover - HEAP.loose)
      : 0;

/** The way the cursor opened, in the shader's words (life/mist.ts), takes clouds away and piles them up. */
export const OPENED = { pile: 0.3 } as const;

/**
 * Needs `cellHashGlsl`, `skyNoiseGlsl` and `u_perMeter`. `heapAt` gives how the heap leans in xy and
 * how high it is in z.
 */
export const billowsGlsl = /* glsl */ `
uniform sampler2D u_relief;    // how high the ground lies, in 255ths of u_top
uniform vec2 u_span;           // how far the relief goes, m east and south of its corner
uniform float u_top;
uniform float u_share;
uniform float u_foot;
uniform vec2 u_drift;
uniform vec4 u_turns;
const float SIZE[${PUFFS.length}] = float[](${PUFFS.map(({ size }) => float(size)).join(', ')});
const float ADDS[${PUFFS.length}] = float[](${PUFFS.map(({ high }) => float(high)).join(', ')});
const float LEAN[${PUFFS.length}] = float[](${PUFFS.map(({ slope }) => float(slope)).join(', ')});
const float FAST[${PUFFS.length}] = float[](${PUFFS.map(({ fast }) => float(fast)).join(', ')});
const int SEED[${PUFFS.length}] = int[](${PUFFS.map(({ seed }) => `int(${seed >>> 0}u)`).join(', ')});
float coverAt(vec2 at) {
  float high = textureLod(u_relief, at / u_span, 0.0).r * u_top;
  float there = smoothstep(u_foot - ${float(HEAP.foot[0])}, u_foot + ${float(HEAP.foot[1])}, high);
  if (there <= 0.0 || u_share <= 0.0) return 0.0;
  float patches = mix(${HEAP.thick.map(float).join(', ')}, skyNoise(at - u_drift, ${HEAP.patches}, ${HEAP.patch >>> 0}u));
  return min(1.0, (0.42 + 0.7 * u_share) * clamp(u_share * 10.0, 0.0, 1.0) * there * patches);
}
vec3 puffAt(vec2 at, int i, float cover) {
  vec3 best = vec3(0.0);
  if (cover <= 0.0) return best;
  vec2 p = at / SIZE[i];
  ivec2 cell = ivec2(floor(p));
  for (int j = 0; j < 9; j++) {
    ivec2 c = cell + ivec2(j % 3, j / 3) - 1;
    uint hash = cellHash(ivec2(c.x, c.y ^ SEED[i]));
    vec4 part = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
    float rank = abs(2.0 * fract(part.z + u_turns[i]) - 1.0) * ${HEAP.last};
    float wide = mix(${HEAP.wide.join(', ')}, part.w) * smoothstep(0.0, ${HEAP.swell}, cover - rank);
    vec2 off = p - (vec2(c) + 0.5 + ${HEAP.stray} * (part.xy - 0.5));
    float high = sqrt(max(0.0, wide * wide - dot(off, off)));
    if (high > best.z) best = vec3(off, high);
  }
  return best;
}
vec3 heapAt(vec2 at, float cover, int sizes, float characters) {
  vec3 heap = vec3(0.0);
  if (cover <= 0.0) return heap;
  vec2 lying = at - u_drift, bend = vec2(0.0);
${HEAP.bends.map(({ cells: size, far }) => `  bend += ${float(far)} * (vec2(skyNoise(lying, ${size}, ${HEAP.bend >>> 0}u), skyNoise(lying, ${size}, ${(HEAP.bend + 1) >>> 0}u)) - 0.5);`).join('\n')}
  float large = 0.0;
  for (int i = 0; i < sizes; i++) {
    float shows = i < ${SHAPE} ? 1.0 : smoothstep(${HEAP.fits.map(float).join(', ')}, SIZE[i] / characters);
    if (shows <= 0.0) break;
    float share = i == 0 ? cover
      : large > 0.0 ? mix(${HEAP.carried.join(', ')}, smoothstep(0.0, 0.2, large)) * clamp(cover / 0.3, 0.0, 1.0)
      : i == 1 ? max(0.0, cover - ${HEAP.loose}) : 0.0;
    vec3 puff = puffAt(at + bend - u_drift * FAST[i], i, share);
    if (i == 0) large = puff.z;
    heap.z += ADDS[i] * shows * puff.z;
    // Steepest where a puff goes under its neighbour, but never upright.
    float seen = i == 0 ? 1.0 : smoothstep(${HEAP.fits.map(float).join(', ')}, SIZE[i] / characters);
    heap.xy += LEAN[i] * seen * puff.xy / max(puff.z, 0.12);
  }
  return heap;
}
`;
