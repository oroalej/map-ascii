/**
 * What each vehicle's headlights are like, always the same for the same one: from the deep yellow of a
 * tired old bulb to the icy blue of a cheap LED, and from a soft pool of light to a crisp, long beam.
 * How a pair of lamps is worn, too: here and there one of them is out, or hardly shines any more.
 *
 * The colors go by those of real bulbs: halogen about 3,200 K, xenon and LED from 4,300 to 6,000 K, and
 * bluer from the market. Which vehicles have which is a guess by their kind and age.
 */
import { BEAM } from './config';
import { sample } from './random';
import type { CraftType } from './vehicles';
import type { VisibleAgent } from './visible-agent';

/**
 * Their colors, evenly spaced along `HeadlightLook.cool`, 0-1: an old bulb, halogen, white and icy.
 * Close by it is this, and the square of it, which is deeper, where the light ends.
 */
export const HEAD_TINTS = [
  [1, 0.8, 0.46],
  [1, 0.94, 0.7],
  [0.97, 0.99, 0.98],
  [0.7, 0.85, 1],
] as const;

/** The color of a lamp that is so `cool`, as `headTint` (shaders/drawings/headlights.ts) has it. */
export function headTint(cool: number): readonly number[] {
  const at = cool * (HEAD_TINTS.length - 1),
    from = Math.min(Math.floor(at), HEAD_TINTS.length - 2);
  return HEAD_TINTS[from]!.map((n, i) => n + (HEAD_TINTS[from + 1]![i]! - n) * (at - from));
}

type Bulb = {
  cool: number;
  /** Times those of `HEADLIGHTS` (headlights.ts). */
  reach: number;
  spread: number;
  strength: number;
  /** How crisp its edges are, 0-1: a lens cuts the light off, and an old reflector scatters it. */
  hard: number;
};
const BULBS = {
  old: { cool: 0.04, reach: 0.66, spread: 0.9, strength: 0.66, hard: 0 },
  halogen: { cool: 0.33, reach: 1, spread: 1, strength: 1, hard: 0.15 },
  /** Behind a lens, as new cars have them: far and wide, and dark right beside it. */
  white: { cool: 0.67, reach: 1.16, spread: 1.2, strength: 1, hard: 1 },
  /** An LED in a lamp that was made for a bulb: it glares all over, and not far. */
  icy: { cool: 0.98, reach: 0.82, spread: 1.6, strength: 1.2, hard: 0 },
} as const satisfies Record<string, Bulb>;
export type BulbKind = keyof typeof BULBS;
const KINDS = Object.keys(BULBS) as BulbKind[];

/** How many of a hundred have which, in the order of `BULBS`. */
type Shares = readonly [old: number, halogen: number, white: number, icy: number];
const TRUCKS: Shares = [28, 50, 13, 9];
const SHARES: Partial<Record<CraftType, Shares>> = {
  car: [8, 48, 32, 12],
  motorcycle: [16, 34, 28, 22],
  tricycle: [42, 30, 6, 22],
  jeepney: [46, 38, 4, 12],
  van: [10, 60, 24, 6],
  bus: [8, 50, 36, 6],
  ambulance: [0, 45, 55, 0],
  police: [0, 40, 60, 0],
  firetruck: [6, 64, 30, 0],
};

/** How much each differs from others of its kind, as a share of it; the color, of the whole scale. */
const APART = { reach: 0.08, spread: 0.12, cool: 0.07 } as const;
/** How far the farthest reaches, times the reach of `HEADLIGHTS`. */
export const LONGEST = Math.max(...KINDS.map((kind) => BULBS[kind].reach)) * (1 + APART.reach);
/** How many pairs, of the old ones and of others, have one lamp out, and one that is weak, and how weak. */
const WORN = {
  out: { old: 0.09, halogen: 0.05, white: 0, icy: 0.03 },
  weak: { old: 0.22, halogen: 0.1, white: 0, icy: 0.06 },
  left: [0.35, 0.6],
} as const;
/** Those whose crew sees to their lamps. */
const KEPT = new Set<CraftType>(['ambulance', 'police', 'firetruck']);
/** What has a single lamp. */
export const oneLamp = (vehicle: CraftType | undefined) =>
  vehicle === 'motorcycle' || vehicle === 'tricycle';

export type HeadlightLook = Bulb & {
  kind: BulbKind;
  tint: readonly number[];
  /** How well its left and its right lamp still shine, 0-1. */
  lamps: readonly [left: number, right: number];
  /** Its own light on the map's cells (lights.ts `packBeams`). */
  beam: (typeof CELL_BEAMS)[BulbKind];
  /** What the drawing of the vehicle is told (`toldHeads`), and one so small that both lamps are one. */
  told: number;
  toldSmall: number;
};

/** The cells' beams of each kind, for which `seed` in the light texture tells the color. */
const CELL_BEAMS = Object.fromEntries(
  KINDS.map((kind) => {
    const { reach, spread, strength } = BULBS[kind];
    const seed = { old: 0, halogen: 0, white: 6, icy: 7 }[kind];
    return [
      kind,
      {
        length: BEAM.length * reach,
        spread: BEAM.spread * spread,
        strength: Math.min(1, BEAM.strength * strength),
        seed,
      },
    ];
  }),
) as Record<BulbKind, { length: number; spread: number; strength: number; seed: number }>;
/** The colors of those that aren't warm, as bright as the others are (shaders/glyph.ts, bloom.ts). */
export const CELL_TINTS = [
  { seed: CELL_BEAMS.white.seed, color: [0.84, 0.86, 0.84] },
  { seed: CELL_BEAMS.icy.seed, color: [0.58, 0.76, 1] },
] as const;

/** Of a lamp's color the drawing of a vehicle knows so many steps. */
const STEPS = 7;
/** A number for its drawing, 0-63 (shaders/drawings/agents.ts): 1 more than four times its color, and which lamps are out. */
const toldHeads = (cool: number, left: boolean, right: boolean) =>
  1 + 4 * Math.round(cool * STEPS) + +left + 2 * +right;
/** What a drawing without a look of its own is told. */
export const PLAIN_HEADS = 0;
export const HEADS = { steps: STEPS, all: 64 } as const;

function make(id: number, vehicle: CraftType): HeadlightLook {
  const dice = (nth: number) => sample(id, nth, 83);
  const shares = SHARES[vehicle] ?? TRUCKS;
  let left = dice(0) * 100;
  const kind = KINDS.find((_, i) => (left -= shares[i]!) < 0) ?? 'halogen';
  const bulb = BULBS[kind];
  const off = (nth: number, by: number) => 1 + by * (2 * dice(nth) - 1);
  const cool = Math.min(1, Math.max(0, bulb.cool + off(1, APART.cool) - 1));
  const lamps: [number, number] = [1, 1];
  if (!oneLamp(vehicle) && !KEPT.has(vehicle)) {
    const [worn, side] = [dice(4), dice(5) < 0.5 ? 0 : 1];
    const [out, weak] = [WORN.out[kind], WORN.weak[kind]];
    const [least, most] = WORN.left;
    if (worn < out) lamps[side] = 0;
    else if (worn < out + weak) lamps[side] = least + (most - least) * dice(6);
  }
  return {
    ...{ ...bulb, kind, cool, lamps, beam: CELL_BEAMS[kind] },
    reach: bulb.reach * off(2, APART.reach),
    spread: bulb.spread * off(3, APART.spread),
    tint: headTint(cool),
    told: toldHeads(cool, !lamps[0], !lamps[1]),
    toldSmall: toldHeads(cool, false, false),
  };
}

const plain = toldHeads(BULBS.halogen.cool, false, false);
/** One nobody knows anything of has two good halogen lamps. */
const PLAIN: HeadlightLook = {
  ...{ ...BULBS.halogen, kind: 'halogen', lamps: [1, 1], beam: CELL_BEAMS.halogen },
  ...{ tint: headTint(BULBS.halogen.cool), told: plain, toldSmall: plain },
};
/** Those of vehicles that were asked for: every frame asks for all of them. */
const known = new Map<number, HeadlightLook & { of: CraftType }>();
const MOST_KNOWN = 4096;

export function headlightLook({
  inspectionId,
  drawSeed,
  vehicle,
}: Pick<VisibleAgent, 'inspectionId' | 'drawSeed' | 'vehicle'>): HeadlightLook {
  const id = inspectionId ?? drawSeed;
  if (id === undefined || !vehicle) return PLAIN;
  let look = known.get(id);
  if (look?.of !== vehicle) {
    if (known.size >= MOST_KNOWN) known.clear();
    known.set(id, (look = { ...make(id, vehicle), of: vehicle }));
  }
  return look;
}
/** What the drawing of one is told whose lamps are both off. */
export const OUT_HEADS = toldHeads(0, true, true);
