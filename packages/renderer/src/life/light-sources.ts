/**
 * Every light of the night in one list: how high it hangs, how strong it is and how large, as it is in
 * real life. How far its light goes, how long a shadow it throws and how dark that is all follow from
 * these (`groundLight` here, life/lamp-shadows.ts), so whoever draws a light or a shadow asks here.
 *
 * Strengths are in candela. Those of streetlights (50 to 80 W LEDs, the public works department's
 * table), headlights (measured low beams), a train's lamp (the least that US rules ask for), beacons (a
 * maker's page), phones and candles are sourced; the others are estimates from the bulbs that such
 * lamps have. docs/ARCHITECTURE.md "The light at night".
 */
import { float } from '../shaders/float';

export type Source = {
  /** How high up it is, m. */
  high: number;
  /** How strong it is, candela; of a line of flames for each m of it. */
  candela: number;
  /** How large it is, m across: a shadow's edge is the softer for it. */
  size: number;
};

export const SOURCES = {
  streetlight: { high: 8, candela: 2700, size: 0.4 },
  /** A single lamp in a yard or an alley. */
  lone: { high: 3.4, candela: 240, size: 0.15 },
  /** A plaza's or a promenade's lantern: all the heads on its post together, which are apart. */
  lantern: { high: 3.6, candela: 480, size: 0.8 },
  /** The bulb over a vendor's cart. */
  cart: { high: 2.2, candela: 64, size: 0.08 },
  /** Strings of bulbs over tables: many small ones, all over the place. */
  tables: { high: 3, candela: 100, size: 2.4 },
  /** The open front of a shop. */
  shop: { high: 2.6, candela: 300, size: 1.6 },
  /** A lit window of a home, by its lamp. */
  window: { high: 1.6, candela: 30, size: 1 },
  /** One low beam; the ground nearer than `near` m is below its middle and gets less. */
  headlight: { high: 0.7, candela: 20_000, size: 0.15, near: 6 },
  train: { high: 3.4, candela: 200_000, size: 0.3, near: 20 },
  /** The windows down a side of a coach, together. */
  coach: { high: 2.4, candela: 2000, size: 0.8 },
  /** On the roof of its vehicle, so much over that. */
  siren: { high: 0.2, candela: 8000, size: 0.2 },
  /** The flashlight of whoever walks in a brownout, and the lit wand of an enforcer. */
  torch: { high: 1.2, candela: 160, size: 0.04, near: 1.5 },
  wand: { high: 1.4, candela: 12, size: 0.3 },
  /** The floodlight on its stand at a checkpoint. */
  stand: { high: 3, candela: 4000, size: 0.4 },
  /** The lamp of a crew that mends a line, and the amber one that turns on the roof of its truck. */
  work: { high: 3, candela: 1500, size: 0.3 },
  beacon: { high: 2.6, candela: 2400, size: 0.2 },
  /** What bursts at a transformer as a line comes down; arcs that leap there, and at the loose end on the ground. */
  flare: { high: 7, candela: 5600, size: 1 },
  arc: { high: 7, candela: 1800, size: 0.3 },
  spark: { high: 0.4, candela: 25_000, size: 0.3 },
  /**
   * One floodlight of a billboard, in the middle of its beam and by how high it hangs over the edge of that (`FLOODS`
   * in lamp-shadows.ts): an LED flood of 100 to 150 W, which gives 120 lm a W (makers' data sheets) and has lost a
   * third to age and dust, so 10,000 lm. As large as those in the pictures of Naga's billboards are.
   */
  board: { high: 0.6, candela: 6400, size: 0.3 },
  candle: { high: 0.9, candela: 1, size: 0.02 },
  /** A paper star at a home's gate, and a large one over the street or on a lamp's post: made to be seen. */
  parol: { high: 2.6, candela: 25, size: 0.8 },
  star: { high: 5.6, candela: 250, size: 2.4 },
  /** A small lantern in somebody's hand. */
  held: { high: 1, candela: 5, size: 0.2 },
  /** Eight meters of a string of tiny bulbs. */
  string: { high: 3, candela: 32, size: 8 },
  /** The pressure lamp of a boat that fishes. */
  boat: { high: 1.8, candela: 300, size: 0.1 },
  /** Flames have nobody's figure: by a candle's, which turns 80 W of heat into one candela, and less for the soot. */
  house: { high: 4, candela: 9000, size: 4 },
  field: { high: 0.7, candela: 500, size: 0.6 },
  /** Lightning that strikes close by, for the moment it is there: the part of it that is near the ground. */
  bolt: { high: 60, candela: 1_500_000, size: 2 },
} as const satisfies Record<string, Source & { near?: number }>;

export type SourceName = keyof typeof SOURCES;

/** What an LED screen gives off by night, candela a square m; and of the light on it a billboard's tarp throws back so much. */
export const PANEL = 300,
  TARP = 0.5;

/**
 * What the eye makes of light, lux on the ground: from `from` on it sees some, at `full` all it can,
 * and between them each doubling is one step, as for all that it sees. `dark`: from how little on a
 * candle's is seen, where there is nothing else.
 */
export const SEEN = { from: 2, full: 42, dark: 0.05 } as const;
/** Floodlit walls throw their light back on whoever is near, softly and from everywhere, lux. */
export const WALL_LIGHT = 5;
/** All that a flash of lightning in the clouds gives everything, lux. */
export const FLASH_LIGHT = 60;
/** How high up fireworks burst, m, and how large they are for the edges of the shadows they throw. */
export const BURST = { high: 70, size: 12 } as const;
/** What there is without any lamp, lux: the glow of the city's sky. And what a full moon adds. */
export const AROUND = 0.1,
  MOON = 0.25;
/** Light fainter than this throws no shadow that anybody sees, lux: from where it does, to where it is all there. */
export const LEAST = [0.05, 0.15] as const;
/** A lamp counts on the ground until it is so faint, lux. */
export const ENDS = 0.4;

/** How much light comes to the ground `far` m from under a lamp, lux: by the distance, and by the slant. */
export const groundLight = ({ high, candela }: Pick<Source, 'high' | 'candela'>, far: number) =>
  (candela * high) / (high * high + far * far) ** 1.5;

/** `reachOf` for `count` floodlights that shine down, by the power of the cosine that their beam has. */
export const floodReach = (
  { high, candela }: Pick<Source, 'high' | 'candela'>,
  beam: number,
  count: number,
  lux: number,
) =>
  Math.sqrt(
    Math.max(0, ((count * candela * high ** (1 + beam)) / lux) ** (2 / (3 + beam)) - high * high),
  );
/** How far from under a lamp there is still so much light, m; 0 if there never is. */
export const reachOf = ({ high, candela }: Pick<Source, 'high' | 'candela'>, lux: number) =>
  Math.sqrt(Math.max(0, ((candela * high) / lux) ** (2 / 3) - high * high));

/** How bright so much light looks, 0-1. */
export const seenOf = (lux: number, from: number = SEEN.from): number =>
  lux <= from ? 0 : Math.min(1, Math.log(lux / from) / Math.log(SEEN.full / from));
/** The other way round: how much light looks so bright. */
export const luxOf = (seen: number, from: number = SEEN.from): number =>
  seen <= 0 ? 0 : from * (SEEN.full / from) ** seen;

/** How much light on a stage (scenes/stage.ts) looks so bright, 0-1, lux: as much as `seenOf` has it, and none at 0. */
export const stageLux = (seen: number): number => SEEN.from * ((SEEN.full / SEEN.from) ** seen - 1);

/** How much light of headlights the target of that holds, lux (shaders/drawings/headlights.ts). */
export const HOLDS_BEAM = 96;

/** How far the light of a lamp is seen on the ground, m, and how high it hangs, of that. */
const spanOf = (name: SourceName) => {
  const { high } = SOURCES[name];
  const reach = reachOf(SOURCES[name], SEEN.from);
  return { reach, rise: high / reach } as const;
};
/** The heads of one post are less far apart than this, m, and at most so many. */
export const HEADS = { apart: 2.5, each: 4 } as const;
/** The lights that the cells show as pools (life/lights.ts). */
export const POOLS = {
  ...{ streetlight: spanOf('streetlight'), lantern: spanOf('lantern'), lone: spanOf('lone') },
  ...{ shop: spanOf('shop'), cart: spanOf('cart'), boat: spanOf('boat'), stand: spanOf('stand') },
};

export const stageGlsl = /* glsl */ `
float stageLux(float seen) { return ${float(SEEN.from)} * (pow(${float(SEEN.full / SEEN.from)}, seen) - 1.0); }
`;
export const seenGlsl = /* glsl */ `
// How bright so much light on the ground looks (life/light-sources.ts), 0-1.
float seenOf(float lux) { return clamp(log(max(lux, 0.001) / ${float(SEEN.from)}) / ${float(Math.log(SEEN.full / SEEN.from))}, 0.0, 1.0); }
`;
