/**
 * Showers that come by themselves while the wind is live (SPEC.md §4). The city pack's sourced days
 * of rain (`climate.showers`) say how often and what kind, and the real clock says when: nothing is
 * remembered or drawn at random, so every browser has the same weather at the same moment.
 */
import { RAIN_KINDS, utilitySeed, type RainKind, type ShowersConfig } from '@atlas/shared';
import { hashed, ramp } from './sky';

export const SHOWERS = {
  /** Time is cut into slots this long, each with one shower or none, seconds. */
  slot: 12 * 60,
  /** How long one lasts at least and at most, seconds; each kind has its own part of it (`RAINS`). */
  shortest: 150,
  longest: 360,
  /** The clouds gather this long before the first drops, and clear this long after the last. */
  gather: 60,
  clear: 90,
  /** The gust at its head swells for this long before the first drops, and dies as long after. */
  front: 30,
  /**
   * How likely a slot is to have one, for each shower a day (`showerChance`). Real rain comes a few
   * times on a wet day and can last for hours, so whoever looks for ten minutes would nearly always
   * miss it, or see nothing else. The map's showers are illustrative instead: minutes long, and
   * about 50 times as many (120 slots a day × this). What is real is how the months compare. Ten
   * minutes see one more often than not with 23 wet days a month, and one time in seven with 8.
   */
  often: 0.4,
  /** However wet the month, some slots stay dry. */
  most: 0.85,
  /** How the kinds share the showers of a city that doesn't say. */
  mix: { drizzle: 0.3, steady: 0.35, downpour: 0.25, sunshower: 0.1 },
  /** How high the sun has to stand for rain in sunshine, degrees; under a lower one it drizzles. */
  sun: 8,
} as const;

/**
 * The kinds of rain (SPEC.md §4). How hard each one rains, 0–1, is the one number that all of the
 * city goes by, and no two kinds overlap in it: people open umbrellas for any rain and take shelter
 * from the steady kind on, and only a downpour runs down the streets.
 */
export const RAINS: Readonly<
  Record<
    RainKind,
    {
      rain: readonly [number, number];
      lasts: readonly [number, number];
      /** How far its clouds close the sky, and how much of the light it takes, 0–1. */
      clouds: number;
      gloom: number;
      /** How much of a breeze gets up under its clouds, and how strong the gust at its head is. */
      stirs: number;
      front: number;
    }
  >
> = {
  drizzle: { rain: [0.15, 0.22], lasts: [210, 360], clouds: 1, gloom: 0.3, stirs: 0.4, front: 0 },
  sunshower: { rain: [0.3, 0.36], lasts: [150, 240], clouds: 0.2, gloom: 0, stirs: 1, front: 0 },
  steady: { rain: [0.42, 0.52], lasts: [240, 360], clouds: 1, gloom: 0.7, stirs: 1, front: 0.3 },
  downpour: { rain: [0.85, 1], lasts: [150, 300], clouds: 1, gloom: 1, stirs: 1, front: 1 },
};

/** How much of the light goes where it rains this hard, 0–1: none of it when the sun shines on. */
export const gloomOf = (kind: RainKind | undefined, rain: number): number =>
  kind ? RAINS[kind].gloom * Math.min(1, rain / RAINS[kind].rain[0]) : rain;

/** A shower at one moment, from the clouds before it to the clouds after it. */
export type Shower = {
  /** How hard it rains, 0–1: 0 while its clouds gather and clear. */
  rain: number;
  /** How far its clouds have closed the sky, 0–1. */
  clouds: number;
  /** The gust at its head, 0–1. */
  front: number;
  /** What kind of rain it is, from its first cloud to its last. */
  kind: RainKind;
};

/**
 * How likely a slot of `month` (1–12) is to have a shower. The pack counts days with rain, however
 * many showers each had. For showers that come at random, `n` a day on average, a day stays dry with
 * a chance of e^−n; so a month whose dry days are the share `dry` had at least −ln(dry) a day.
 */
export function showerChance(showers: ShowersConfig | undefined, month: number): number {
  if (!showers) return 0;
  const days = new Date(Date.UTC(2025, month, 0)).getUTCDate();
  const dry = Math.max(0, 1 - showers.rainyDays[month - 1]! / days);
  return Math.min(SHOWERS.most, -Math.log(dry) * SHOWERS.often);
}

/** Which kind a shower of `month` (1–12) is, by a `roll` of 0–1 over the month's shares. */
export function rainKindOf(
  showers: ShowersConfig | undefined,
  month: number,
  roll: number,
): RainKind {
  const share = (kind: RainKind) => showers?.kinds?.shares[kind][month - 1] ?? SHOWERS.mix[kind];
  let left = roll * RAIN_KINDS.reduce((sum, kind) => sum + share(kind), 0);
  return RAIN_KINDS.find((kind) => (left -= share(kind)) < 0) ?? 'steady';
}

/** The kind of a slot's shower from its start, by a `roll` of 0–1. */
type KindAt = (start: Date, roll: number) => RainKind;
const anyKind: KindAt = (_, roll) => rainKindOf(undefined, 1, roll);

/** When a shower's first drop falls and when its last one does, in seconds of the real clock. */
export type Downpour = { from: number; to: number; kind: RainKind; rain: number };

const within = ([from, to]: readonly [number, number], part: number) => from + (to - from) * part;

/** The shower of slot `k`, if it has one, and how hard it rains. */
function slotShower(
  k: number,
  seed: number,
  chanceAt: (start: Date) => number,
  kindAt: KindAt,
): Downpour | undefined {
  const { slot, gather, clear } = SHOWERS;
  const draw = (what: string) => hashed(k, utilitySeed(`shower:${what}`, seed));
  const start = new Date(k * slot * 1000);
  if (draw('comes') >= chanceAt(start)) return undefined;
  const kind = kindAt(start, draw('kind'));
  const length = within(RAINS[kind].lasts, draw('length'));
  const from = k * slot + gather + (slot - gather - length - clear) * draw('start');
  return {
    from,
    to: from + length,
    kind,
    rain: within(RAINS[kind].rain, draw('strength')),
  };
}

/**
 * The shower at `moment`, if one is about, where `chanceAt` gives a slot's chance from its start and
 * `kindAt` what kind it has. All of a shower, clouds included, lies within its slot, so none is cut
 * short where two slots meet. Without the sun (`sunny`) one in sunshine is a drizzle.
 */
export function showerAt(
  moment: Date,
  seed: number,
  chanceAt: (start: Date) => number,
  kindAt: KindAt = anyKind,
  sunny = true,
): Shower | undefined {
  const { slot, gather, clear, front } = SHOWERS;
  const seconds = moment.getTime() / 1000;
  const shower = slotShower(Math.floor(seconds / slot), seed, chanceAt, kindAt);
  if (!shower) return undefined;
  const { kind, rain } = litBy(shower, sunny);
  const length = shower.to - shower.from;
  /** Seconds since the first drops. */
  const at = seconds - shower.from;
  if (at <= -gather || at >= length + clear) return undefined;
  return {
    rain: at >= 0 && at < length ? rain : 0,
    clouds:
      RAINS[kind].clouds * Math.min(ramp(at, -gather, 0), 1 - ramp(at, length, length + clear)),
    front: RAINS[kind].front * Math.min(ramp(at, -front, 0), 1 - ramp(at, 0, front)),
    kind,
  };
}

/** A sunshower without a sun is a drizzle, as light among those as it was among its own. */
function litBy({ kind, rain }: Pick<Downpour, 'kind' | 'rain'>, sunny: boolean) {
  if (sunny || kind !== 'sunshower') return { kind, rain };
  const [from, to] = RAINS.sunshower.rain;
  return {
    kind: 'drizzle',
    rain: within(RAINS.drizzle.rain, (rain - from) / (to - from)),
  } as const;
}

/** How far the sky is closed under a shower, where it would be `cover`: open for rain in sunshine. */
export function skyUnder(shower: Shower | undefined, cover: number): number {
  if (shower?.kind !== 'sunshower') return cover;
  const { clouds } = RAINS.sunshower;
  return within([cover, Math.min(cover, clouds)], shower.clouds / clouds);
}

/** The rain the visitor chose, which has neither begun nor will end: as hard as its kind gets. */
export function chosenRain(choice: RainKind, sunny: boolean): Shower {
  const { kind, rain } = litBy({ kind: choice, rain: RAINS[choice].rain[1] }, sunny);
  return { kind, rain, clouds: RAINS[kind].clouds, front: 0 };
}

/**
 * The showers of the slots between two moments, seconds of the real clock, in their order: for
 * whoever sees them coming, and whoever goes by when it last rained.
 */
export function showersBetween(
  from: number,
  to: number,
  seed: number,
  chanceAt: (start: Date) => number,
  kindAt: KindAt = anyKind,
): Downpour[] {
  const out: Downpour[] = [];
  for (let k = Math.floor(from / SHOWERS.slot); k <= Math.floor(to / SHOWERS.slot); k++) {
    const shower = slotShower(k, seed, chanceAt, kindAt);
    if (shower) out.push(shower);
  }
  return out;
}
