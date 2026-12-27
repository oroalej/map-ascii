/**
 * What the weather does to whoever is out at an event or in a season. Umbrellas open one by one as it
 * starts to rain and fold one by one after it, and in a storm most would only turn inside out, so
 * those who stay have raincoats. That devotions go on in the rain with fewer people, and that they
 * bring umbrellas, raincoats and tents, is what accounts of other years say (the city brief);
 * how many of them do is illustrative.
 */
import { ARTS } from '../drawings/stamps';
import { alongside, glides } from '../scenes/people';
import { mix, type Ink, type Stage } from '../scenes/stage';
import type { FestiveBubble } from './bubbles';
import type { FestiveFrame, FestiveSeen, FestiveSound } from './types';

/** What the parts that draw them say of umbrellas and sheets of canvas: the legend's names, and what is heard. */
export type WeatherSeen = 'umbrellas' | 'tents';
export type WeatherSound = 'umbrella-rain' | 'tarp-rain' | 'tarp-flap';

export type FestiveWeather = {
  /** How hard it rains, 0-1, how wet the streets are, and whether it storms. */
  rain: number;
  wet: number;
  storm: boolean;
  /** How far people have taken cover from the rain, and from the storm, 0-1: each at their own moment. */
  cover: number;
  gale: number;
};
export const DRY: FestiveWeather = { rain: 0, wet: 0, storm: false, cover: 0, gale: 0 };

/** From so much rain on it is worth an umbrella, as for anyone on the map (atlas/weather.ts `rainOnLife`). */
const DRIPS = 0.25;
/** Seconds until all have taken cover, and until the last one has come out again. */
const HIDES = 12,
  RETURNS = 22;

const toward = (from: number, to: number, dt: number) =>
  from < to ? Math.min(to, from + dt / HIDES) : Math.max(to, from - dt / RETURNS);

/** `dt` seconds after `was`; without one, as it would be by then. */
export function coverAt(
  was: Pick<FestiveWeather, 'cover' | 'gale'> | undefined,
  { rain, storm }: Pick<FestiveWeather, 'rain' | 'storm'>,
  dt: number,
): Pick<FestiveWeather, 'cover' | 'gale'> {
  const [cover, gale] = [Number(rain > DRIPS), Number(storm)];
  return was ? { cover: toward(was.cover, cover, dt), gale: toward(was.gale, gale, dt) } : { cover, gale }; // prettier-ignore
}

/** Calm ones, light and dark, so that a crowd of them is a crowd of umbrellas. */
export const UMBRELLAS: readonly Ink[] = [
  ...[0x6f94d0, 0xd0787a, 0xe0c878, 0x78b090, 0xe4e2dc, 0x8a80b8, 0x5a76a8, 0xc89070],
];
/** Thin plastic, and a few in yellow. */
export const RAINCOATS: readonly Ink[] = [0xcfe2ee, 0xcfe2ee, 0xa8c8e0, 0xf0d460];
/** What share of a crowd has an umbrella open, by how many would in rain without wind. */
export const umbrellasOf = (
  share: number,
  { cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>,
) => share * cover * (1 - 0.18 * gale);
/** And in a raincoat, of those without. */
export const raincoatsOf = ({ cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>) =>
  cover * (0.3 + 0.45 * gale);

/** How many of a night's fireworks still go up: fewer in rain, and none in a storm. */
export const fireworksIn = ({ cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>) =>
  (1 - 0.62 * cover) * (1 - gale);

/**
 * The umbrella over a crowd by size (`scaleOf`): a round with its tip in the middle, each in a room of
 * its own with a dark gap beside the next one. The closest is as the map's own are (stamps.ts), and
 * from far up each is but one character.
 */
const ROUNDS = [
  { wide: 8, tall: 5, art: undefined, blown: undefined },
  {
    ...{ wide: 8, tall: 3 },
    art: [' .###. ', '(##*##)', " '###' "],
    blown: [" '\\|/' ", ' --o-- ', ' ,/|\\, '],
  },
  { wide: 6, tall: 3, art: ['/###\\', '##*##', '\\###/'], blown: ["'\\|/'", '--o--', ',/|\\,'] },
  { wide: 3, tall: 1, art: ['(@)'], blown: undefined },
] as const;
/** Which eighth of a round each character of it is in, clockwise; the tip and what is beside it in none. */
const EIGHTHS = ROUNDS.map(({ art }) =>
  art?.map((line, row) =>
    [...line].map((_, col) => {
      const [x, y] = [(col - (line.length - 1) / 2) / line.length, (row - (art.length - 1) / 2) / art.length]; // prettier-ignore
      return x || y ? Math.floor(((Math.atan2(y, x) / Math.PI + 1) * 4) % 8) : 9;
    }),
  ),
);

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 0x2c1b3c6d) ^ Math.imul(y, 0x297a2d39);
  h = Math.imul(h ^ (h >>> 15), 0x2f7c4ab5);
  return (h ^ (h >>> 16)) >>> 0;
};
/** What `canopyAt` found: one for all, since a crowd asks for thousands. */
const found: { glyph: string; ink: Ink } = { glyph: '', ink: 0 };

/** How far apart umbrellas are at a size, in characters. */
export const canopyRoom = (size: number): readonly [wide: number, tall: number] => {
  const room = ROUNDS[size];
  return room ? [room.wide, room.tall] : [1, 1];
};
/**
 * Where the tip of the umbrella is in whose room a place is. Whoever draws them from their tips on has
 * them whole at the edge of a crowd as well.
 */
export function tipOf(size: number, c: number, r: number): readonly [c: number, r: number] {
  const room = ROUNDS[size];
  if (!room) return [c, r];
  const v = Math.floor(r / room.tall);
  const shift = hash(v, 91) % room.wide;
  const u = Math.floor((c + shift) / room.wide);
  return [u * room.wide - shift + ((room.wide - 1) >> 1), v * room.tall + (room.tall >> 1)];
}

/**
 * The character of the umbrella over a place in the thick of a crowd, if there is one: `c`, `r` count
 * characters of whoever stands there, so that umbrellas go along with those who walk. `turned` spins them.
 */
export function canopyAt(
  size: number,
  c: number,
  r: number,
  /** `umbrellasOf` */
  share: number,
  turned = 0,
  gale = 0,
): typeof found | undefined {
  if (share <= 0) return undefined;
  const { wide, tall, art, blown } = ROUNDS[size] ?? { wide: 1, tall: 1 };
  const v = Math.floor(r / tall);
  const along = c + (hash(v, 91) % wide);
  const u = Math.floor(along / wide);
  const dice = hash(u, v);
  if ((dice & 0xffff) / 65536 >= share) return undefined;
  // Two of one color side by side would look like one.
  const color = (dice >>> 16) & 7;
  const same = color === ((hash(u - 1, v) >>> 16) & 7) || color === ((hash(u, v - 1) >>> 16) & 7);
  const paint = UMBRELLAS[same ? (color + 3) & 7 : color]!;
  const [at, row] = [along - u * wide, r - v * tall];
  if (art) {
    // In a storm now and then one is blown inside out, for a moment: a few ribs and no cloth.
    const flips = !!blown && gale > 0.5 && ((turned + (dice >>> 20)) & 31) === 0;
    const glyph = (flips ? blown : art)[row]![at];
    if (!glyph || glyph === ' ') return undefined;
    found.glyph = glyph;
    const eighth = EIGHTHS[size]![row]![at]!;
    if (flips) found.ink = mix(paint, 0, 0.3);
    else if (eighth === 9) found.ink = mix(paint, 0xffffff, tall > 1 ? 0.7 : 0.2);
    // A wet glint goes round as they turn it on their shoulder.
    else if (eighth === ((turned + (dice >>> 21)) & 7)) found.ink = mix(paint, 0xffffff, 0.42);
    // The light is from the top left, and the rim falls away from it.
    else
      found.ink = mix(paint, 0, (row > tall >> 1 ? 0.24 : 0) + ('#@*'.includes(glyph) ? 0 : 0.32));
    return found;
  }
  if (size >= ROUNDS.length) {
    found.glyph = 'O';
    found.ink = paint;
    return found;
  }
  const steps = ARTS.umbrella[size]!;
  const [glyphs, roles] = steps[((dice >>> 20) + turned) % steps.length]![row] ?? ['', ''];
  const glyph = glyphs[at];
  if (!glyph || glyph === ' ') return undefined;
  const role = roles[at];
  found.glyph = glyph;
  found.ink =
    role === 'p' ? paint : mix(paint, role === 'd' ? 0 : 0xffffff, role === 'h' ? 0.6 : 0.3);
  return found;
}

/** One umbrella that somebody by themselves holds, with its middle at a place, m, `n` for its color, or `ink`. */
export function umbrella(
  stage: Stage,
  n: number,
  x: number,
  y: number,
  size: number,
  on = 0,
  ink?: Ink,
  /** Who walks under it, if they do. */
  who?: string,
) {
  const steps = ARTS.umbrella[size];
  const paint = ink ?? UMBRELLAS[Math.floor(stage.dice(n, 26) * 8)]!;
  stage.whole(x, y, () => {
    if (!steps) return alongside(stage, who, x, y, 'O', paint, on);
    // It turns a little on its shoulder.
    const step = stage.beat(0.4, stage.dice(n, 27)) % steps.length;
    if (who !== undefined && glides(stage, who, x, y, steps[step]!, { paint }, on)) return;
    stage.art(`umbrella${size}/${step}`, steps[step]!, x, y, { paint }, { on, bare: true });
  });
}

/** What they feel about it, and what they say. */
const FEELS = { rain: 'rained', gale: 'windy' } as const;
/**
 * In the rain every other one of those who speak up speaks of that. Not whoever is asked by a click,
 * whose bubble says what the click did, nor all of a town that counts the last seconds.
 */
export const weathered = (bubbles: readonly FestiveBubble[], { cover, gale }: FestiveWeather) =>
  cover < 0.3
    ? bubbles
    : bubbles.map((bubble): FestiveBubble => {
        const { id, at, first, own } = bubble;
        if (first || !own) return bubble;
        const dice = hash(
          [...id].reduce((sum, of) => (sum * 31 + of.charCodeAt(0)) | 0, 7),
          5,
        );
        if (dice & 1) return bubble;
        const topic = gale > 0.5 && dice & 2 ? 'gale' : 'rain';
        return { id, at, ...(dice & 4 ? { mood: FEELS[topic] } : { topic, turn: dice >>> 8 }) };
      });

/** How often a gust snaps a sheet of canvas in a storm, s, and from how strong a wind on. */
const SNAPS = 7,
  GUSTS = 0.55;
/** The rain on what they are under, as long as any of that is on the screen. */
export function rainSounds(
  { bounds: [west, south, east, north], weather, wind, time }: FestiveFrame,
  seen: readonly FestiveSeen[],
): FestiveSound[] {
  const { rain, cover, gale } = weather;
  const at = { lng: (west + east) / 2, lat: (south + north) / 2 };
  const level = rain * cover;
  const out: FestiveSound[] = [];
  if (level && seen.includes('umbrellas')) out.push({ of: 'umbrella-rain', ...at, level });
  if (!seen.includes('tents') && !seen.includes('undas-tents')) return out;
  if (level) out.push({ of: 'tarp-rain', ...at, level });
  const id = Math.floor(time / SNAPS);
  // Not at the same moment of each spell.
  const age = time - (id + 0.8 * ((id * 0.618) % 1)) * SNAPS;
  if (gale > 0.5 && wind.strength > GUSTS && age >= 0)
    out.push({ of: 'tarp-flap', ...at, id, age });
  return out;
}
