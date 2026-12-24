/**
 * What the weather does to whoever is out at an event or in a season. Umbrellas open one by one as it
 * starts to rain and fold one by one after it, and in a storm most would only turn inside out, so
 * those who stay have raincoats. That devotions go on in the rain with fewer people, and that they
 * bring umbrellas, raincoats and tents, is what accounts of other years say (docs/cities/naga.md);
 * how many of them do is illustrative.
 */
import { ARTS } from '../drawings/stamps';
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

/** From so much rain on it is worth an umbrella, as for anyone on the map (index.ts `rainOnLife`). */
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
) => share * cover * (1 - 0.3 * gale);
/** And in a raincoat, of those without. */
export const raincoatsOf = ({ cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>) =>
  cover * (0.3 + 0.45 * gale);

/** How many of a night's fireworks still go up: fewer in rain, and none in a storm. */
export const fireworksIn = ({ cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>) =>
  (1 - 0.62 * cover) * (1 - gale);

/** How many characters each takes of a crowd by size (`scaleOf`): so close that they touch. */
const ROOMS = [
  [8, 5],
  [6, 3],
  [4, 2],
] as const;
/** The size at which one is but a round of its color, twice as wide as whoever is under it; and that, turned inside out. */
const ROUND_AT = 2,
  ROUND = ['/##\\', '\\##/'],
  BLOWN = ['\\==/', '/==\\'];

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 0x2c1b3c6d) ^ Math.imul(y, 0x297a2d39);
  h = Math.imul(h ^ (h >>> 15), 0x2f7c4ab5);
  return (h ^ (h >>> 16)) >>> 0;
};
/** What `canopyAt` found: one for all, since a crowd asks for thousands. */
const found: { glyph: string; ink: Ink } = { glyph: '', ink: 0 };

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
  const [wide, tall] = ROOMS[size] ?? [1, 1];
  const v = Math.floor(r / tall);
  const along = c + (hash(v, 91) % wide);
  const u = Math.floor(along / wide);
  const dice = hash(u, v);
  if ((dice & 0xffff) / 65536 >= share) return undefined;
  const paint = UMBRELLAS[(dice >>> 16) & 7]!;
  if (size === ROUND_AT) {
    // In a storm now and then one is blown inside out, for a moment.
    const blown = gale > 0.5 && ((turned + (dice >>> 20)) & 7) === 0;
    const row = r - v * tall;
    found.glyph = (blown ? BLOWN : ROUND)[row]![along - u * wide]!;
    found.ink = blown ? mix(paint, 0, 0.35) : mix(paint, row ? 0 : 0xffffff, row ? 0.24 : 0.16);
    return found;
  }
  if (size >= ROOMS.length) {
    found.glyph = 'O';
    found.ink = paint;
    return found;
  }
  const steps = ARTS.umbrella[size]!;
  const [glyphs, roles] = steps[((dice >>> 20) + turned) % steps.length]![r - v * tall] ?? ['', ''];
  const at = along - u * wide;
  const glyph = glyphs[at];
  if (!glyph || glyph === ' ') return undefined;
  const role = roles[at];
  found.glyph = glyph;
  found.ink =
    role === 'p' ? paint : mix(paint, role === 'd' ? 0 : 0xffffff, role === 'h' ? 0.6 : 0.3);
  return found;
}

/** One umbrella that somebody by themselves holds, with its middle at a place, m, `n` for its color. */
export function umbrella(stage: Stage, n: number, x: number, y: number, size: number, on = 0) {
  const steps = ARTS.umbrella[size];
  const paint = UMBRELLAS[Math.floor(stage.dice(n, 26) * 8)]!;
  stage.whole(x, y, () => {
    if (!steps)
      return stage.set(Math.floor(x / stage.wide), Math.floor(y / stage.tall), 'O', paint, on);
    // It turns a little on its shoulder.
    const step = stage.beat(0.4, stage.dice(n, 27)) % steps.length;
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
  const { rain, cover } = weather;
  const at = { lng: (west + east) / 2, lat: (south + north) / 2 };
  const level = rain * cover;
  const out: FestiveSound[] = [];
  if (level && seen.includes('umbrellas')) out.push({ of: 'umbrella-rain', ...at, level });
  if (!seen.includes('tents') && !seen.includes('undas-tents')) return out;
  if (level) out.push({ of: 'tarp-rain', ...at, level });
  const id = Math.floor(time / SNAPS);
  // Not at the same moment of each spell.
  const age = time - (id + 0.8 * ((id * 0.618) % 1)) * SNAPS;
  if (wind.strength > GUSTS && age >= 0) out.push({ of: 'tarp-flap', ...at, id, age });
  return out;
}
