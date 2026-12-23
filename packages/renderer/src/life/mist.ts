/**
 * The dawn's mist on the water (SPEC.md §4 "Dawn mist") in the map's own characters: long banks that
 * lie in rows, with lanes of open water between them, thick in the middle, thin and curled at their
 * rims; and what the visitor's cursor has cleared of them (wildlife/mist-trail.ts). The banks are
 * laid out in meters and drift with the sky's mist (sky.ts `MIST`), but the characters stay on their
 * place on the ground, which a bank that goes by only thickens and thins. `mistGlsl` is the ground
 * shader's twin of these functions.
 */
import { utilitySeed } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { ramp, SKY, skyNoise, type Meters } from './sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
export const BANKS = {
  /** Lattice cells in the sky's wrap: banks some 40 m long, the wisps that fray them, their folds. */
  banks: cells(38),
  wisps: cells(12),
  folds: cells(9),
  /** How much of the thickness is the bank's; the rest is the wisps'. */
  share: 0.62,
  /** How many times longer than wide they lie: whole, or they would jump at the sky's wrap. */
  flat: 4,
  /**
   * What the noise has to reach for mist, with none of it and with all: a fifth of the water is
   * hidden at 0.25, and two thirds at 0.75. Below `last` it goes sooner, down to nothing.
   */
  edge: [0.725, 0.325],
  last: 0.2,
  /** From a bank's rim to its middle, in the same noise. */
  depth: 0.2,
  /** How far from a bank neither luck nor a pile brings any mist. */
  near: -0.3,
  /** Folds show from this thick on, or a large bank would be an even plate. */
  heart: 0.45,
  /** How far luck thickens or thins a stroke, and the share of a rim's characters that curl. */
  luck: 0.3,
  curls: 0.65,
  /** How thick it is where it spills over the shore, and where that is more than a trace. */
  spill: [0.4, 0.75],
  bank: utilitySeed('mist:bank'),
  wisp: utilitySeed('mist:wisp'),
  fold: utilitySeed('mist:fold'),
} as const;

/** Its characters from thin to thick, and up to how thick each one is; then the last. */
const RAMP = [
  ['.', 0.2],
  ['-', 0.55],
  ['~', 0.95],
] as const;
const THICKEST = '=';

/** The way the visitor's cursor clears: how it opens, and closes again behind it. */
export const TRAIL = {
  /** Points at most, for the shader. */
  most: 14,
  /** Never narrower than so many characters to a side. */
  least: 3,
  /** It opens from this share of its width to all of it, in s. */
  slit: 0.4,
  open: 0.3,
  /** It stays so for a while, and has closed when it is `gone`, s old, and by then this much narrower. */
  hold: 2,
  gone: 10,
  narrow: 0.3,
  /** When in that time the wisps come back, the thick ones first, and how long each takes. */
  back: [0.2, 0.7],
  fill: 0.3,
  /** How many characters wide the mist is piled up beside it, and how much thicker. */
  rim: 3,
  pile: 0.9,
  /** How much thinner it is where the way is open: more than the thickest there is. */
  blown: 1.6,
} as const;
/**
 * A point of that way: where it is, how old, s, and how far it reaches to either side, which is
 * negative where no way leads to it from the point before. In cells and m for the shader, and in
 * canvas px for `mistPart`.
 */
export type TrailPoint = readonly [x: number, y: number, age: number, reach: number];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = ramp(v, a, b);
  return t * t * (3 - 2 * t);
};

/** The color of it at its thickest by night and by day: cool, but neither a kerb nor the water. */
const NIGHT = [0.5, 0.55, 0.62],
  DAY = [0.7, 0.75, 0.8];
/** The share of that which the thinnest has, and how thick it still gets lighter, beside a way. */
const THIN = 0.62;
const PILED = 1.4;
export const mistInk = (daylight: number): number[] =>
  NIGHT.map((night, i) => mix(night, DAY[i]!, daylight));

const lying = (meters: Meters, offset: Meters): Meters => [
  meters[0] - offset[0],
  (meters[1] - offset[1]) * BANKS.flat,
];
/** How thick the mist lies at a place, `offset` along its way: none from 0 down, 1 amid a bank. */
export function mistAt(meters: Meters, offset: Meters, amount: number): number {
  const at = lying(meters, offset);
  const { share, edge, last, depth } = BANKS;
  const noise = mix(
    skyNoise(at, BANKS.wisps, BANKS.wisp),
    skyNoise(at, BANKS.banks, BANKS.bank),
    share,
  );
  return (noise - mix(...edge, amount) - last * Math.max(0, 1 - amount / last)) / depth;
}

/** How far the way is open at a place, how high the mist is piled beside it, and where that curls. */
function clearedAt(
  [x, y]: readonly [number, number],
  trail: readonly TrailPoint[],
  box: readonly [number, number],
  wisp: number,
) {
  let open = 0,
    pile = 0,
    curl: readonly [number, number] = [0, 0];
  trail.forEach((to, i) => {
    const from = i && to[3] >= 0 ? trail[i - 1]! : to;
    const run = [to[0] - from[0], to[1] - from[1]] as const;
    const away = [x - from[0], y - from[1]] as const;
    const long = Math.max(0.01, run[0] ** 2 + run[1] ** 2);
    const along = ramp(away[0] * run[0] + away[1] * run[1], 0, long);
    const off = [away[0] - run[0] * along, away[1] - run[1] * along] as const;
    const age = mix(from[2], to[2], along);
    const shut = ramp(age, TRAIL.hold, TRAIL.gone);
    const reach =
      Math.max(mix(Math.abs(from[3]), Math.abs(to[3]), along), TRAIL.least * box[0]) *
      mix(TRAIL.slit, 1, smooth(0, TRAIL.open, age)) *
      (1 - TRAIL.narrow * shut);
    // How many characters past its rim.
    const far = Math.hypot(...off),
      past = (far - reach) / box[0];
    const back = mix(TRAIL.back[1], TRAIL.back[0], wisp);
    open = Math.max(open, (1 - smooth(-0.5, 0, past)) * (1 - ramp(shut, back, back + TRAIL.fill)));
    if (past < 0) return;
    const piled = (1 - smooth(TRAIL.rim / 2, TRAIL.rim, past)) * (1 - smooth(0.1, 0.6, shut));
    if (piled <= pile) return;
    pile = piled;
    // The first character past it, in its row or else in its column, is the rim.
    const [wide, tall] = [Math.abs(off[0]), Math.abs(off[1])];
    const first = past * far < (wide >= tall ? wide : (tall * box[1]) / box[0]);
    curl = first && piled > 0.5 ? off : [0, 0];
  });
  return { open, pile: pile * (1 - open), curl: open < 0.5 ? curl : ([0, 0] as const) };
}

const dice = (x: number, y: number) => (cellHash(x, y) & 1023) / 1023;
/** Which character of the mist lies over a place, and how thick it is there, or null for none. */
export function mistPart(
  place: {
    /** The character's number on the ground; its middle and its box, canvas px. */
    site: readonly [number, number];
    at: readonly [number, number];
    box: readonly [number, number];
    /** The same middle, m, and how many m to the next character. */
    meters: Meters;
    step: Meters;
  },
  mist: { amount: number; offset?: Meters; trail?: readonly TrailPoint[] },
): { glyph: string; thick: number } | null {
  const { site, meters, step } = place;
  const { amount, offset = [0, 0], trail = [] } = mist;
  const lies = amount > 0 ? mistAt(meters, offset, amount) : -1;
  // Neither luck nor a pile brings any so far off a bank.
  if (lies < BANKS.near) return null;
  const fold = ramp(skyNoise(lying(meters, offset), BANKS.folds, BANKS.fold), 0.15, 0.85);
  const { open, pile, curl } = clearedAt(place.at, trail, place.box, fold);
  let thick = Math.min(lies, 1.1);
  if (thick > BANKS.heart) thick = mix(BANKS.heart, thick, 0.1 + 1.1 * fold);
  const held = smooth(BANKS.near, 0.1, thick);
  // Neighbours in a row share their luck, so it lies in strokes.
  const piece = Math.floor((site[0] + (cellHash(site[1], 91) & 7)) / 5);
  const luck = dice(piece, site[1] + 4096),
    odd = dice(...site);
  thick += TRAIL.pile * pile * held - TRAIL.blown * open + BANKS.luck * (luck - 0.5);
  if (thick <= 0) return null;
  let [x, y] = curl;
  const curled = held > 0.3 && (x !== 0 || y !== 0);
  if (!curled && thick < 0.4) {
    // A bank's own rim is where the next character has none; it curls the way the bank thins.
    x = mistAt([meters[0] + step[0], meters[1]], offset, amount) - lies;
    y = mistAt([meters[0], meters[1] + step[1]], offset, amount) - lies;
  }
  if (curled || (thick < Math.max(Math.abs(x), Math.abs(y)) && odd < BANKS.curls)) {
    if (Math.abs(x) >= Math.abs(y)) return { glyph: x > 0 ? '(' : ')', thick };
    return { glyph: y > 0 ? (odd < 0.12 ? ',' : '.') : odd < 0.12 ? '"' : "'", thick };
  }
  return { glyph: RAMP.find(([, most]) => thick < most)?.[0] ?? THICKEST, thick };
}

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Needs `drawingGlsl`, `cellHashGlsl` and `skyNoiseGlsl` before it, and to go through `letters`. */
export const mistGlsl = /* glsl */ `
uniform float u_mist;          // 0-1: the dawn's, and how far it has drifted, m
uniform vec2 u_mistOffset;
uniform vec3 u_mistInk;
uniform int u_trailCount;      // the way the visitor's cursor cleared (life/mist.ts \`TrailPoint\`)
uniform vec4 u_trail[${TRAIL.most}];
vec2 lying(vec2 meters) { return (meters - u_mistOffset) * vec2(1.0, ${float(BANKS.flat)}); }
// How thick it lies at a place: none from 0 down, 1 amid a bank.
float mistAt(vec2 meters) {
  vec2 at = lying(meters);
  float noise = mix(skyNoise(at, ${BANKS.wisps}, ${BANKS.wisp}u), skyNoise(at, ${BANKS.banks}, ${BANKS.bank}u), ${BANKS.share});
  return (noise - mix(${BANKS.edge.join(', ')}, u_mist) - ${BANKS.last} * max(0.0, 1.0 - u_mist / ${BANKS.last})) / ${BANKS.depth};
}
// How far the way is open here, how high the mist is piled beside it, and in zw where that curls.
vec4 clearedAt(vec2 at, float wisp) {
  float open = 0.0, pile = 0.0;
  vec2 curl = vec2(0.0);
  for (int i = 0; i < u_trailCount; i++) {
    vec4 to = u_trail[i], from = i > 0 && to.w >= 0.0 ? u_trail[i - 1] : to;
    vec2 run = (to.xy - from.xy) * u_cell, away = at - (from.xy * u_cell - u_shift);
    float along = clamp(dot(away, run) / max(0.01, dot(run, run)), 0.0, 1.0);
    vec2 off = away - run * along;
    float shut = mix(from.z, to.z, along);
    float reach = max(mix(abs(from.w), abs(to.w), along) * u_perMeter, ${float(TRAIL.least)} * u_box.x) * mix(${TRAIL.slit}, 1.0, smoothstep(0.0, ${TRAIL.open}, shut));
    shut = clamp((shut - ${float(TRAIL.hold)}) / ${float(TRAIL.gone - TRAIL.hold)}, 0.0, 1.0);
    float far = length(off), past = (far - reach * (1.0 - ${TRAIL.narrow} * shut)) / u_box.x;
    open = max(open, (1.0 - smoothstep(-0.5, 0.0, past)) * (1.0 - clamp((shut - mix(${TRAIL.back[1]}, ${TRAIL.back[0]}, wisp)) / ${TRAIL.fill}, 0.0, 1.0)));
    float piled = past < 0.0 ? 0.0 : (1.0 - smoothstep(${float(TRAIL.rim / 2)}, ${float(TRAIL.rim)}, past)) * (1.0 - smoothstep(0.1, 0.6, shut));
    if (piled <= pile) continue;
    pile = piled;
    // The first character past it, in its row or else in its column, is the rim.
    vec2 side = abs(off);
    curl = piled > 0.5 && past * far < (side.x >= side.y ? side.x : side.y * u_box.y / u_box.x) ? off : vec2(0.0);
  }
  return vec4(open, pile * (1.0 - open), open < 0.5 ? curl : vec2(0.0));
}
// How thick it is over this character, once \`mistPart\` has found any, and its color there.
float misted = 0.0;
vec3 mistInk() { return u_mistInk * mix(${THIN}, 1.0, min(misted, ${PILED})); }
// Which character of the mist lies over a place, or -1.
int mistPart(ivec2 site, vec2 at, vec2 meters) {
  float lies = u_mist > 0.0 ? mistAt(meters) : -1.0;
  if (lies < ${BANKS.near}) return -1;
  float fold = clamp((skyNoise(lying(meters), ${BANKS.folds}, ${BANKS.fold}u) - 0.15) / 0.7, 0.0, 1.0);
  vec4 way = clearedAt(at, fold);
  float thick = min(lies, 1.1);
  if (thick > ${BANKS.heart}) thick = mix(${BANKS.heart}, thick, 0.1 + 1.1 * fold);
  float held = smoothstep(${BANKS.near}, 0.1, thick);
  // Neighbours in a row share their luck, so it lies in strokes.
  int piece = (site.x + int(cellHash(ivec2(site.y, 91)) & 7u)) / 5;
  float luck = float(cellHash(ivec2(piece, site.y + 4096)) & 1023u) / 1023.0;
  float odd = float(cellHash(site) & 1023u) / 1023.0;
  thick += ${TRAIL.pile} * way.y * held - ${TRAIL.blown} * way.x + ${BANKS.luck} * (luck - 0.5);
  if (thick <= 0.0) return -1;
  misted = thick;
  vec2 lean = way.zw;
  bool curled = held > 0.3 && lean != vec2(0.0);
  // A bank's own rim is where the next character has none; it curls the way the bank thins.
  if (!curled && thick < 0.4) {
    vec2 next = u_box / u_cell * u_meterStep;
    lean = vec2(mistAt(meters + vec2(next.x, 0.0)), mistAt(meters + vec2(0.0, next.y))) - lies;
  }
  vec2 side = abs(lean);
  if (curled || (thick < max(side.x, side.y) && odd < ${BANKS.curls}))
    return side.x >= side.y ? (lean.x > 0.0 ? '(' : ')') : lean.y > 0.0 ? (odd < 0.12 ? ',' : '.') : odd < 0.12 ? '"' : ''';
  return ${RAMP.map(([glyph, most]) => `thick < ${most} ? '${glyph}' : `).join('')}'${THICKEST}';
}
`;
/** The way as the shader has it, flat and in a buffer reused between frames. */
const flat = new Array<number>(4 * TRAIL.most).fill(0);
export function mistUniforms(
  { mist = 0, mistOffset = [0, 0], mistTrail = [] }: MistWeather,
  daylight: number,
) {
  mistTrail.forEach((point, i) => point.forEach((value, j) => (flat[4 * i + j] = value)));
  return {
    u_mist: mist,
    u_mistOffset: mistOffset,
    u_mistInk: mistInk(daylight),
    u_trailCount: mistTrail.length,
    u_trail: flat,
  };
}
type MistWeather = {
  mist?: number | undefined;
  mistOffset?: Meters | undefined;
  mistTrail?: readonly TrailPoint[] | undefined;
};
