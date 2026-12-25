/**
 * The city's year, as its trees, grass and rivers show it (the pack's `climate`, SPEC.md §4 "The
 * year"): what has dried, which trees are in flower or bare, and how high the rivers stand on one
 * day. Every plant turns at its own time: a share of 0.4 is some of them all the way and the rest not
 * yet, by dice of their own (`turned`), never all of them by 0.4.
 */
import { monthlyAt, treeKinds, type ClimateConfig } from '@atlas/shared';
import { once } from '../shaders/once';

/** One of the city's kinds of tree (`treeKinds`, in their order): shares of all of them. */
export type KindNow = {
  /** In flower. */
  flowers: number;
  /** Their leaves still on. */
  leaves: number;
  /** Those that have changed color. */
  turning: number;
  /** What was on `LEAF_AGE.young` and `LEAF_AGE.dark` days ago: leaves that were not are new. */
  lately: number;
  before: number;
};
export type YearNow = {
  /** The share of the grass that is straw, 0–1. */
  dry: number;
  /** How high the rivers stand: 0 at their mapped banks, −1 lowest, 1 full. */
  river: number;
  /** How much rain from the mountain comes down them, 0–1: `river` is so much higher for it. */
  rush?: number;
  /** And how high they would stand without that, which their color goes by; the same if left out. */
  own?: number;
  /** How far into the season it is in which hard winds take the old leaves off in clouds, 0–1; left out where there is none. */
  sheds?: number;
  /** How far empty lots, shaded corners and old walls have grown over, 0–1; left out where they never do. */
  overgrown?: number;
  /** The share of the floor of its woods that lies under dry leaves, 0–1; what is left is green. */
  fallen?: number;
  /** How many swallows spend the night in town, 0–1; left out where none do. */
  swallows?: number;
  /** The water hyacinths in flower, how high they pile up at the bridges, and the weeds under the water, 0–1. */
  bloom?: number;
  jams?: number;
  weeds?: number;
  kinds: readonly KindNow[];
};

/**
 * Days until a leaf that has come out loses its brightness, and until it is as dark as the others:
 * illustrative. A golden shower's leafing takes about 100 days from the first to the last (Prayagraj,
 * India, 2019: https://phytojournal.com/archives/2019/vol8issue5/PartAA/8-5-63-555.pdf).
 */
export const LEAF_AGE = { young: 35, dark: 85 } as const;

/** The year of a city whose pack says nothing of it. */
export const EVERGREEN: YearNow = { dry: 0, river: 0, kinds: [] };

/** How it is on a zero-based city day. */
export function yearAt(
  climate: ClimateConfig | undefined,
  year: number,
  dayOfYear: number,
): YearNow {
  const at = (months: number[] | undefined, otherwise: number, ago = 0) =>
    months ? monthlyAt(months, year, (dayOfYear - ago + 365) % 365) : otherwise;
  const plants = climate?.rivers?.plants;
  return {
    dry: at(climate?.grass?.dry, 0),
    river: at(climate?.rivers?.level, 0),
    ...(climate?.trees?.shower && { sheds: at(climate.trees.shower.months, 0) }),
    ...(climate?.overgrowth && { overgrown: at(climate.overgrowth.months, 0) }),
    ...(climate?.trees?.floor && { fallen: at(climate.trees.floor.leaves, 0) }),
    ...(climate?.swallows && { swallows: at(climate.swallows.months, 0) }),
    ...(plants && {
      bloom: at(plants.bloom, 0),
      jams: at(plants.jams, 0),
      weeds: at(plants.weeds, 0),
    }),
    kinds: treeKinds(climate?.trees).map(({ flowers, leaves, turning }) => ({
      flowers: at(flowers?.months, 0),
      leaves: at(leaves, 1),
      turning: at(turning?.months, 0),
      lately: at(leaves, 1, LEAF_AGE.young),
      before: at(leaves, 1, LEAF_AGE.dark),
    })),
  };
}

const SHARES = ['flowers', 'leaves', 'turning', 'lately', 'before'] as const;
/** What only some cities have. */
const EXTRAS = ['sheds', 'overgrown', 'fallen', 'swallows', 'bloom', 'jams', 'weeds'] as const;
const values = ({ dry, river, rush = 0, own = river, kinds, ...extras }: YearNow) => [
  dry,
  river,
  rush,
  own,
  ...EXTRAS.map((extra) => extras[extra] ?? 0),
  ...kinds.flatMap((kind) => SHARES.map((share) => kind[share])),
];
/**
 * Whether one looks like the other: less than this is not worth drawing again for. From one day to the
 * next it is mostly more, so the city's midnight eases over to the new one.
 */
export const sameYear = (a: YearNow, b: YearNow, within = 0.004): boolean => {
  if (a === b) return true;
  const [own, other] = [values(a), values(b)];
  return (
    own.length === other.length && own.every((value, i) => Math.abs(value - other[i]!) <= within)
  );
};

/** Part of the way, 0–1, from one day of the year to another. */
export function betweenYears(from: YearNow, to: YearNow, t: number): YearNow {
  const mix = (a: number, b: number) => a * (1 - t) + b * t;
  return {
    dry: mix(from.dry, to.dry),
    river: mix(from.river, to.river),
    rush: mix(from.rush ?? 0, to.rush ?? 0),
    own: mix(from.own ?? from.river, to.own ?? to.river),
    ...Object.fromEntries(
      EXTRAS.flatMap((extra) => {
        const last = to[extra];
        return last === undefined ? [] : [[extra, mix(from[extra] ?? last, last)]];
      }),
    ),
    kinds: to.kinds.map((kind, i) => {
      const was = from.kinds[i] ?? kind;
      return {
        flowers: mix(was.flowers, kind.flowers),
        leaves: mix(was.leaves, kind.leaves),
        turning: mix(was.turning, kind.turning),
        lately: mix(was.lately, kind.lately),
        before: mix(was.before, kind.before),
      };
    }),
  };
}

/** How much of a share the plants turn at once: the lower, the sharper one is told from the next. */
export const TURN = 0.3;
/** How far a plant with these dice, 0–1, has turned when this share of all of them has. */
export const turned = (share: number, dice: number): number =>
  Math.min(1, Math.max(0, (share * (1 + TURN) - dice) / TURN));

/**
 * How soon what grows dries, times the share of the grass that has: weeds on open ground first, then
 * rough grass, a lawn that is looked after, a pitch; hedges, beds and the floor of a wood hardly do.
 */
export const DRIES = { weeds: 1.6, grass: 1.2, park: 1, pitch: 0.75, bed: 0.4 } as const;
/** The same by the class of the ground (classes.ts); weeds are on ground without one. */
export const driesHow = (cls: string | undefined): number =>
  cls === 'grass' || cls === 'park' || cls === 'pitch' ? DRIES[cls] : DRIES.bed;
/** Dry grass; and how light it is for the green it was. */
export const STRAW = [0.9, 0.71, 0.36] as const;
const PALE = 1.65;

/** `turned`, for shaders. */
export const turnedGlsl = once(
  'TURNED',
  /* glsl */ `
float turned(float share, float dice) { return clamp((share * ${1 + TURN} - dice) / ${TURN}, 0.0, 1.0); }
`,
);
/**
 * Grass through the year, for shaders: `u_straw`, which `strawUniforms` sets, and `strawed`, a green
 * that has dried by so much. How far it has at a place is in patches.ts.
 */
export const strawGlsl = once(
  'STRAW',
  /* glsl */ `
uniform float u_straw;         // 0-1: the share of the grass that has dried
${turnedGlsl}
vec3 strawed(vec3 green, float straw) {
  return mix(green, vec3(${STRAW.join()}) * ${PALE} * max(green.r, max(green.g, green.b)), straw);
}
`,
);
export const strawUniforms = (year: YearNow = EVERGREEN) => ({ u_straw: year.dry });
