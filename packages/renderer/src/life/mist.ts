/**
 * The dawn's mist on the water and its fog over the fields (SPEC.md §4 "Dawn mist") in the map's own
 * characters: long banks that lie in rows, with lanes of open water or ground between them, thick in
 * the middle, thin and curled at their rims; and what the visitor's cursor has cleared of them
 * (wildlife/mist-trail.ts). The banks are laid out in meters and drift with the sky's (sky.ts `MIST`
 * and `FOG`), but the characters stay on their place on the ground, which a bank that goes by only
 * thickens and thins. `mistGlsl` is the shaders' twin of these functions, for one of the two.
 */
import { utilitySeed } from '@atlas/shared';
import { cellHash } from '../glyphs/select';
import { clamp, lerp } from '../math';
import { float } from '../shaders/float';
import { NO_FOG_LIGHT } from './fog-light';
import { ramp, SKY, skyNoise, type Meters } from './sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
/** How the banks of one of the two lie. */
type Banks = {
  /** Lattice cells in the sky's wrap: the banks, the wisps that fray them, their folds. */
  banks: number;
  wisps: number;
  folds: number;
  /** How much of the thickness is the bank's; the rest is the wisps'. */
  share: number;
  /** How many times longer than wide they lie: whole, or they would jump at the sky's wrap. */
  flat: number;
  /** What the noise has to reach for any, with none of it and with all; below `last` it goes sooner. */
  edge: readonly [number, number];
  last: number;
  /** From a bank's rim to its middle, in the same noise. */
  depth: number;
  /** How far from a bank neither luck nor a pile brings any. */
  near: number;
  /** Folds show from this thick on, or a large bank would be an even plate. */
  heart: number;
  /** How far luck thickens or thins a stroke, and the share of a rim's characters that curl. */
  luck: number;
  curls: number;
  /** The share of its color that the thinnest has. */
  thin: number;
  /** How much more the noise has to reach on ground with nothing low around it. */
  low: number;
  /** How far toward the sun a place looks for more fog, which would be in its light, m. */
  sunward: number;
  bank: number;
  wisp: number;
  fold: number;
};
export const BANKS = {
  /** Some 40 m long, on the water: a fifth of it is hidden at 0.25, and two thirds at 0.75. */
  banks: cells(38),
  wisps: cells(12),
  folds: cells(9),
  share: 0.62,
  flat: 4,
  edge: [0.725, 0.325],
  last: 0.2,
  depth: 0.2,
  near: -0.3,
  heart: 0.45,
  luck: 0.3,
  curls: 0.65,
  thin: 0.62,
  low: 0,
  sunward: 7,
  /** How thick it is where it spills over the shore, and where that is more than a trace. */
  spill: [0.4, 0.75],
  bank: utilitySeed('mist:bank'),
  wisp: utilitySeed('mist:wisp'),
  fold: utilitySeed('mist:fold'),
} as const satisfies Banks & { spill: readonly [number, number] };

/** The fields' (drawings/fog.ts). */
export const FOG_BANKS = {
  /** Some 150 m long: a third of the fields is in it at 0.25, and nine tenths at 0.75. */
  banks: cells(150),
  wisps: cells(36),
  folds: cells(16),
  share: 0.5,
  flat: 2,
  edge: [0.7, 0.2],
  last: 0.2,
  /** Deep, so that it thickens slowly: an even plate would be a lid on the fields. */
  depth: 0.36,
  near: -0.3,
  heart: 0.45,
  luck: 0.55,
  curls: 0.65,
  /** Never darker than the crops it covers. */
  thin: 0.75,
  low: 0.5,
  sunward: 26,
  bank: utilitySeed('fog:bank'),
  wisp: utilitySeed('fog:wisp'),
  fold: utilitySeed('fog:fold'),
} as const satisfies Banks;

/**
 * Low ground, where fog gathers: fields and water, and what is open between and beside them. The
 * map has no heights as fine as that, so it is told by how many of eight places round it are a field
 * or water: `enough` make it as low as can be. `LOW_RING` is where they are, in reaches.
 */
export const LOW = {
  /** How far away they are, m, and at most, in characters: past the screen's edge little is known. */
  reach: 22,
  most: 14,
  enough: 5,
} as const;
export const LOW_RING = Array.from({ length: 8 }, (_, i): Meters => {
  const turn = (i * Math.PI) / 4 + 0.4,
    far = i % 2 ? 1 : 0.5;
  return [Math.cos(turn) * far, Math.sin(turn) * far];
});

/**
 * From afar: how much ground a character covers, m, while the wisps, which would be specks there,
 * give way to the banks, up to `share`; and while there is less and less of it, down to none.
 */
const FROM_AFAR = { wisps: [4, 12], share: 0.8, thins: [9, 14] } as const;
/** The fog where a character covers so many `meters`: how it lies, what is left, and its reach, m. */
export const fogFrom = (meters: number) => ({
  lay: {
    ...FOG_BANKS,
    share: lerp(FOG_BANKS.share, FROM_AFAR.share, ramp(meters, ...FROM_AFAR.wisps)),
  },
  left: 1 - ramp(meters, ...FROM_AFAR.thins),
  reach: Math.min(LOW.reach, LOW.most * meters),
});

/**
 * Its characters from thin to thick, and up to how thick each row of them is. In a row they go from low to
 * high in a character's box, up to a share of `lift`: the wisps rise and sink across their rows, which would
 * be ruled like a page if all were at one height.
 */
const RAMP = [
  [0.2, [['.', 0.6], ["'", 1]]],
  [0.5, [['.', 0.18], [',', 0.32], ['-', 0.6], ['~', 0.84], ["'", 1]]],
  [0.95, [[',', 0.1], ['_', 0.24], ['-', 0.52], ['~', 0.86], ["'", 1]]],
  [Infinity, [['_', 0.12], ['-', 0.34], ['~', 0.68], ['=', 1]]],
] as const; // prettier-ignore
/**
 * How often the wisps rise and sink with their folds, and how far on in that the next character of a row and
 * the next row are; how far luck lifts one, how much of a stroke's luck each character has for itself, and
 * the share of them that a thin bank leaves open, up to how thick.
 */
const WISPS = {
  waves: 7,
  next: [0.4, 2.4],
  scatter: 0.4,
  own: 0.4,
  gaps: 0.16,
  thin: 0.6,
} as const;
const liftOf = (fold: number, site: readonly [number, number], odd: number) => {
  const [along, down] = WISPS.next;
  const phase = WISPS.waves * fold + along * (site[0] & 1023) + down * (site[1] & 1023);
  return clamp(0.5 + 0.5 * Math.sin(phase) + WISPS.scatter * (odd - 0.5));
};

/** The way the visitor's cursor clears: how it opens, and closes again behind it. */
export const TRAIL = {
  /** Points at most, for the shader. */
  most: 40,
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

const smooth = (a: number, b: number, v: number) => {
  const t = ramp(v, a, b);
  return t * t * (3 - 2 * t);
};

/** The color of it at its thickest by night and by day: cool, but neither a kerb nor the water. */
const NIGHT = [0.5, 0.55, 0.62],
  DAY = [0.7, 0.75, 0.8];
/** How thick it still gets lighter, beside a way. */
const PILED = 1.4;
export const mistInk = (daylight: number): number[] =>
  NIGHT.map((night, i) => lerp(night, DAY[i]!, daylight));

/** How soon a bank that thickens away from the sun has its light, and one that thins its dim side. */
const TURNS = 0.8,
  SHINES = 0.4;

const lying = (meters: Meters, offset: Meters, { flat }: Banks): Meters => [
  meters[0] - offset[0],
  (meters[1] - offset[1]) * flat,
];
/**
 * How thick the mist lies at a place, `offset` along its way: none from 0 down, 1 amid a bank. `low`
 * is how much of what is around it is low, 0-1 (`LOW_RING`).
 */
export function mistAt(
  meters: Meters,
  offset: Meters,
  amount: number,
  lay: Banks = BANKS,
  low = 1,
): number {
  const at = lying(meters, offset, lay);
  const { share, edge, last, depth } = lay;
  const noise =
    lerp(skyNoise(at, lay.wisps, lay.wisp), skyNoise(at, lay.banks, lay.bank), share) +
    lay.low * (low - 1);
  return (noise - lerp(...edge, amount) - last * Math.max(0, 1 - amount / last)) / depth;
}

/** How far the way is open at a place, how high the mist is piled beside it, and where that curls. */
export function clearedAt(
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
    const age = lerp(from[2], to[2], along);
    const shut = ramp(age, TRAIL.hold, TRAIL.gone);
    const reach =
      Math.max(lerp(Math.abs(from[3]), Math.abs(to[3]), along), TRAIL.least * box[0]) *
      lerp(TRAIL.slit, 1, smooth(0, TRAIL.open, age)) *
      (1 - TRAIL.narrow * shut);
    // How many characters past its rim.
    const far = Math.hypot(...off),
      past = (far - reach) / box[0];
    const back = lerp(TRAIL.back[1], TRAIL.back[0], wisp);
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
  mist: {
    amount: number;
    offset?: Meters;
    trail?: readonly TrailPoint[];
    lay?: Banks;
    low?: number;
  },
): { glyph: string; thick: number } | null {
  const { site, meters, step } = place;
  const { amount, offset = [0, 0], trail = [], lay = BANKS, low } = mist;
  const lies = amount > 0 ? mistAt(meters, offset, amount, lay, low) : -1;
  // Neither luck nor a pile brings any so far off a bank.
  if (lies < lay.near) return null;
  const fold = ramp(skyNoise(lying(meters, offset, lay), lay.folds, lay.fold), 0.15, 0.85);
  const { open, pile, curl } = clearedAt(place.at, trail, place.box, fold);
  let thick = Math.min(lies, 1.1);
  if (thick > lay.heart) thick = lerp(lay.heart, thick, 0.1 + 1.1 * fold);
  const held = smooth(lay.near, 0.1, thick);
  // Neighbours in a row share their luck, so it lies in strokes.
  const piece = Math.floor((site[0] + (cellHash(site[1], 91) & 7)) / 5);
  const odd = dice(...site),
    luck = lerp(dice(piece, site[1] + 4096), odd, WISPS.own);
  thick += TRAIL.pile * pile * held - TRAIL.blown * open + lay.luck * (luck - 0.5);
  if (thick <= 0) return null;
  let [x, y] = curl;
  const curled = held > 0.3 && (x !== 0 || y !== 0);
  // Other luck than its rim's, or the gaps would lie along that.
  const own = dice(site[0] + 2048, site[1]);
  if (!curled && thick < WISPS.thin && own < WISPS.gaps) return null;
  if (!curled && thick < 0.4) {
    // A bank's own rim is where the next character has none; it curls the way the bank thins.
    x = mistAt([meters[0] + step[0], meters[1]], offset, amount, lay, low) - lies;
    y = mistAt([meters[0], meters[1] + step[1]], offset, amount, lay, low) - lies;
  }
  if (curled || (thick < Math.max(Math.abs(x), Math.abs(y)) && odd < lay.curls)) {
    if (Math.abs(x) >= Math.abs(y)) return { glyph: x > 0 ? '(' : ')', thick };
    return { glyph: y > 0 ? (odd < 0.12 ? ',' : '.') : odd < 0.12 ? '"' : "'", thick };
  }
  const [, row] = RAMP.find(([most]) => thick < most)!;
  const lift = liftOf(fold, site, own);
  return { glyph: (row.find(([, most]) => lift < most) ?? row.at(-1)!)[0], thick };
}

/** The way the cursor cleared, for whatever it can clear. Needs `drawingGlsl`. */
export const trailGlsl = /* glsl */ `
uniform int u_trailCount;      // the way the visitor's cursor cleared (life/mist.ts \`TrailPoint\`)
uniform vec4 u_trail[${TRAIL.most}];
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
`;

/**
 * How one of the two lies: one to a shader. Needs `drawingGlsl`, `cellHashGlsl` and `skyNoiseGlsl`
 * before it, and to go through `letters`.
 */
export const mistGlsl = (lay: Banks) => /* glsl */ `
uniform float u_mist;          // 0-1: the dawn's, and how far it has drifted, m
uniform vec2 u_mistOffset;
uniform vec3 u_mistInk;
uniform vec4 u_mistGlow;       // the low sun's color in it, and how much it is of it (life/fog-light.ts)
uniform vec3 u_mistDim;        // on the side of a bank that looks away from it
uniform vec2 u_mistWay;        // the way to the sun, east and south
// How low it is here, 0-1, and how much of the thickness is the banks'.
float low = 1.0, share = ${lay.share};
vec2 lying(vec2 meters) { return (meters - u_mistOffset) * vec2(1.0, ${float(lay.flat)}); }
// How thick it lies at a place: none from 0 down, 1 amid a bank.
float mistAt(vec2 meters) {
  vec2 at = lying(meters);
  float noise = mix(skyNoise(at, ${lay.wisps}, ${lay.wisp}u), skyNoise(at, ${lay.banks}, ${lay.bank}u), share) + ${float(lay.low)} * (low - 1.0);
  return (noise - mix(${lay.edge.join(', ')}, u_mist) - ${lay.last} * max(0.0, 1.0 - u_mist / ${lay.last})) / ${lay.depth};
}
${trailGlsl}// How thick it is over this character, once \`mistPart\` has found any, and its color there.
// And how much of the sun's light comes to it past what lies before it, 0-1.
float misted = 0.0, sunny = 0.0;
vec3 sunned(vec3 ink) {
  return mix(ink, mix(u_mistDim, u_mistGlow.rgb, sunny), u_mistGlow.a);
}
// As bright as a color can be, but never another one, by which the light on the ground knows it (life/fog-hues.ts).
vec3 shining(vec3 ink) { return ink / max(1.0, max(ink.r, max(ink.g, ink.b))); }
vec3 mistInk() {
  // What has the sun shines more than any ground, as bright as its color can be.
  return shining(sunned(u_mistInk) * mix(${lay.thin}, 1.0, min(misted, ${PILED})) * (1.0 + ${SHINES} * u_mistGlow.a * sunny));
}
// Which character of the mist lies over a place, or -1.
int mistPart(ivec2 site, vec2 at, vec2 meters) {
  float lies = u_mist > 0.0 ? mistAt(meters) : -1.0;
  if (lies < ${lay.near}) return -1;
  float fold = clamp((skyNoise(lying(meters), ${lay.folds}, ${lay.fold}u) - 0.15) / 0.7, 0.0, 1.0);
  vec4 way = clearedAt(at, fold);
  float thick = min(lies, 1.1);
  if (thick > ${lay.heart}) thick = mix(${lay.heart}, thick, 0.1 + 1.1 * fold);
  float held = smoothstep(${lay.near}, 0.1, thick);
  // Neighbours in a row share their luck, so it lies in strokes.
  int piece = (site.x + int(cellHash(ivec2(site.y, 91)) & 7u)) / 5;
  float odd = float(cellHash(site) & 1023u) / 1023.0;
  float luck = mix(float(cellHash(ivec2(piece, site.y + 4096)) & 1023u) / 1023.0, odd, ${WISPS.own});
  thick += ${TRAIL.pile} * way.y * held - ${TRAIL.blown} * way.x + ${lay.luck} * (luck - 0.5);
  if (thick <= 0.0) return -1;
  misted = thick;
  if (u_mistGlow.a > 0.0) sunny = clamp(0.5 + ${float(TURNS)} * (lies - mistAt(meters + u_mistWay * ${float(lay.sunward)})), 0.0, 1.0);
  vec2 lean = way.zw;
  bool curled = held > 0.3 && lean != vec2(0.0);
  float own = float(cellHash(site + ivec2(2048, 0)) & 1023u) / 1023.0;
  if (!curled && thick < ${WISPS.thin} && own < ${WISPS.gaps}) return -1;
  // A bank's own rim is where the next character has none; it curls the way the bank thins.
  if (!curled && thick < 0.4) {
    vec2 next = u_box / u_cell * u_meterStep;
    lean = vec2(mistAt(meters + vec2(next.x, 0.0)), mistAt(meters + vec2(0.0, next.y))) - lies;
  }
  vec2 side = abs(lean);
  if (curled || (thick < max(side.x, side.y) && odd < ${lay.curls}))
    return side.x >= side.y ? (lean.x > 0.0 ? '(' : ')') : lean.y > 0.0 ? (odd < 0.12 ? ',' : '.') : odd < 0.12 ? '"' : ''';
  float lift = clamp(0.5 + 0.5 * sin(${float(WISPS.waves)} * fold + dot(vec2(site & 1023), vec2(${WISPS.next.map(float).join(', ')}))) + ${WISPS.scatter} * (own - 0.5), 0.0, 1.0);
  return ${RAMP.map(([most, row]) => `${most < 1 ? `thick < ${most} ? ` : ''}(${row.map(([glyph, to]) => (to < 1 ? `lift < ${to} ? '${glyph}' : ` : `'${glyph}'`)).join('')})`).join(' : ')};
}
`;
/** The way as the shader has it, flat and in a buffer reused between frames. */
const flat = new Array<number>(4 * TRAIL.most).fill(0);
export function mistUniforms(
  { mist = 0, mistOffset = [0, 0], mistTrail = [] }: MistWeather,
  daylight: number,
  { color, dim, share, way } = NO_FOG_LIGHT,
) {
  return {
    u_mist: mist,
    u_mistOffset: mistOffset,
    u_mistInk: mistInk(daylight),
    u_mistGlow: [...color, share],
    u_mistDim: dim,
    u_mistWay: way,
    ...trailUniforms(mistTrail),
  };
}
/** What `trailGlsl` asks for. */
export function trailUniforms(trail: readonly TrailPoint[]) {
  trail.forEach((point, i) => point.forEach((value, j) => (flat[4 * i + j] = value)));
  return { u_trailCount: trail.length, u_trail: flat };
}
type MistWeather = {
  mist?: number | undefined;
  mistOffset?: Meters | undefined;
  mistTrail?: readonly TrailPoint[] | undefined;
};
