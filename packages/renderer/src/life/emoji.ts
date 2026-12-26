/** Read-only moods. All randomness, timers and identities belong to this observer. */
import {
  DIALOGUE_WEATHER,
  EMOJI_ZOOM,
  EMOJI_EVENING,
  isPedalled,
  traitOf,
  type Trait,
  type EmojiMood,
  type EmojiSubject,
  type SeasonEmojiEntry,
} from '@atlas/shared';
import { ANSWERS, answerTo } from './answers';
import { random } from './random';
import type { Flock, Gatherer, LifeEnv, Mover, Stall } from './simulate';
import type { Visit } from './interactions';
import { exhaustKind, PUFF } from './exhaust';
import { HEAT, hotAt, inHours, lowSun } from './config';
import type { PeddlerOwner } from './peddlers';
import type { Wading } from './wade';
export { inHours } from './config';

const DAY_MS = 24 * 60 * 60 * 1000;
export const EMOJI = {
  tick: 0.5,
  capacity: 4,
  /** How long a bubble shows, s, give or take (`varies`). */
  duration: 2.5,
  sleeping: 5,
  cooldown: 45,
  chance: 0.35,
  ambientWindow: 50,
  ambientChance: 0.2,
  /** How much shorter or longer than usual a bubble, a rest and a wait may each be, so none keep time. */
  varies: [0.95, 1.5] as const,
  seasonalChance: 0.2,
  followupChance: 0.25,
  playfulShare: 0.5,
  honkShare: 0.4,
  gossipShare: 1 / 3,
  variantShare: 1 / 3,
  churchWeight: 0.15,
  /** Who looks up at the clouds: now and then, as they are there for most of the day. */
  cloudyWeight: 0.6,
  /** The same for a gray day, and for a bright moon and fog in the first sun, which more people stop for. */
  skyWeight: { gray: 0.6, moonlit: 0.9, goldfog: 1.2 },
  /** Who looks at the river while it stands high, by how far off at most, m. */
  floodingWeight: 0.6,
  riverReach: 20,
  /** The low sun is for few to notice, and mostly where there is an outlook. */
  lowSun: { outlook: 2.5, elsewhere: 0.5 },
  maxFollowups: 4,
  maxCats: 6,
  stoppedSpeed: 0.3,
  cruiseFraction: 0.85,
  hotAltitude: HEAT.altitude,
  rainThreshold: 0.5,
  /** From this strength on the wind is worth a bubble: a breeze's surges are not, a squall's are. */
  windy: 0.95,
  /** Water up to their knees, m. */
  knees: 0.25,
  driver: {
    angryWait: 6,
    angryStop: 25,
    impatientWait: 2,
    boredStop: 8,
    coolCruise: 8,
    rushSpeed: 10,
  },
  person: { impatientWait: 12, blockedWait: 3 },
  peddler: { window: 20, chance: 0.5 },
  /** A jeepney, tricycle or bus that has stood for so long, s, calls for passengers. */
  callsAfter: 1.5,
  pet: { blockedWait: 1.5, rest: { day: 20, night: 10 } },
  standoff: 4,
  firstAttempt: [2, 12] as const,
  pairReach: 3,
  begReach: 4,
  /** How far apart two who have talked may stand and still share how it ended, m. */
  talkReach: 10,
  hours: {
    night: [1320, 390],
    cold: [1200, 480],
    coffee: [330, 540],
    hot: HEAT.hours,
    mosquito: [1050, 1170],
    karaoke: [1140, 1380],
    churchMorning: [300, 540],
    lunch: [660, 780],
    supper: [1050, 1200],
  },
} as const;
export type EmojiCue = {
  id: string;
  subject: EmojiSubject;
  mood: EmojiMood;
  pair?: string;
  order?: 0 | 1;
  /** Answers a click on them, so it shows whatever else they are at or saying. */
  poke?: true;
  /** Who it is, for the words that go with it: told by whoever draws them (emoji-view.ts). */
  figure?: 'adult' | 'child';
  ride?: string;
  /** What they are like, for the same. */
  trait?: Trait;
  /** They answer somebody else in this mood. */
  to?: EmojiMood;
  /** The end of their route they call out (route-calls.ts). */
  bound?: string;
  /** The conversation whose line it is, instead of any words for such a mood. */
  says?: string;
  /** It is about something that the words for such a mood know nothing of (works-cues.ts). */
  wordless?: true;
  /** It belongs to something that happens: rather over one of the map's names than not to be seen. */
  event?: true;
};
export type EmojiRequest = {
  owner: object;
  subject: EmojiSubject;
  mood: EmojiMood;
  eligible: boolean;
  speaking: boolean;
  duration?: number;
  expires: number;
  /** `EmojiCue.poke`: at once, in the place of whatever shows. */
  poke?: true;
  /** `EmojiCue.wordless`. */
  wordless?: true;
  /** Somebody near enough to notice may have an answer to it, as to a mood that comes by itself. */
  answers?: true;
};
export type PointerEvent = { owner: object; mood: 'scared' | 'happy' | 'relaxed' | 'mosquito' };
/** How somebody finished a talk (`DialogueChoice.ends`), and whoever they had it with. */
export type VoiceCompletion = {
  token: object;
  owners: readonly object[];
  ends?: { mood: EmojiMood; by: object; with?: object };
};
export type Temperament = Trait | 'plain';
export const TEMPERAMENT: Record<
  Temperament,
  {
    chances: Partial<Record<EmojiMood, number>>;
    up: readonly EmojiMood[];
    down: readonly EmojiMood[];
  }
> = {
  plain: { chances: {}, up: [], down: [] },
  joker: {
    chances: { impatient: 0.2, angry: 0.2, happy: 0.5, cool: 0.5, playful: 0.5 },
    up: [
      'happy',
      'cool',
      'playful',
      'love',
      'party',
      'festive',
      'music',
      'wave',
      'thumbs',
      'karaoke',
      'laugh',
      'silly',
    ],
    down: ['bored', 'hot'],
  },
  shy: {
    chances: { angry: 0.2, happy: 0.3 },
    up: ['sorry', 'relaxed', 'curious', 'confused', 'cloudy', 'moonlit', 'sunrise', 'sunset'],
    down: ['party', 'karaoke', 'wave', 'laugh', 'gossip'],
  },
  grumbler: {
    chances: { impatient: 0.55, angry: 0.55, happy: 0.2 },
    up: [
      'impatient',
      'bored',
      'hot',
      'cold',
      'angry',
      'sneeze',
      'mosquito',
      'tired',
      'chilly',
      'gray',
    ],
    down: ['happy', 'cool', 'playful', 'love'],
  },
  chatty: {
    chances: { happy: 0.5, playful: 0.5 },
    up: ['gossip', 'phone', 'curious', 'wave', 'happy'],
    down: ['bored', 'relaxed'],
  },
  sleepyhead: {
    chances: {},
    up: ['sleepy', 'sleeping', 'coffee', 'yawn', 'tired'],
    down: ['cool', 'party', 'karaoke'],
  },
  singer: {
    chances: { happy: 0.5 },
    up: ['music', 'karaoke', 'party', 'love'],
    down: ['bored'],
  },
};
export function temperament(rank: number): Temperament {
  return traitOf(rank) ?? 'plain';
}
export function eveningDate(env: Pick<LifeEnv, 'date' | 'minutes'>) {
  if (!env.date || env.minutes === undefined) return;
  const d = new Date((env.date.epochDay - Number(env.minutes < EMOJI_EVENING.end)) * DAY_MS);
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
export type EmojiObservation = {
  owner: Mover | Gatherer | Stall | Flock | PeddlerOwner;
  subject: EmojiSubject;
  figure?: 'adult' | 'child';
  eligible: boolean;
  speaking: boolean;
  mover?: Mover;
  gatherer?: Gatherer;
  /** The water in the streets of their tile, if there is any. */
  wading?: Pick<Wading, 'afoot'> | undefined;
  visit?: Visit;
  held?: boolean;
  passenger?: Mover;
  arrival?: boolean;
  still?: boolean;
  vendor?: boolean;
  cursorShaded?: boolean;
  /** At work on the street, with their mind on that (works-cues.ts). */
  busy?: boolean;
  peddler?: PeddlerObservation;
};
export type PeddlerObservation = {
  goods: string;
  cart: boolean;
  call: 'voice' | 'bell';
  progress: number;
  elapsed: number;
  dawn: boolean;
  wrappingNight: boolean;
  leaving: boolean;
  umbrella: boolean;
  shade: boolean;
  shelter: boolean;
  waitingNear: boolean;
  sinceCall: number;
  resumeToken: number;
  callToken: number;
  hover: boolean;
  heat?: 'cool';
};
type Weighted = { mood: EmojiMood; weight: number };
const CALLS = new Set(['jeepney', 'tricycle', 'pedicab', 'bus']);
const mealtime = (minutes: number | undefined) =>
  inHours(minutes, EMOJI.hours.lunch) || inHours(minutes, EMOJI.hours.supper);
type Small = readonly [EmojiMood, number];
const PETS: Record<'dog' | 'cat', { still: readonly Small[]; about: readonly Small[] }> = {
  dog: {
    still: [
      ['relaxed', 0.8],
      ['yawn', 0.6],
      ['curious', 0.4],
    ],
    about: [
      ['curious', 0.8],
      ['playful', 0.8],
      ['happy', 0.6],
    ],
  },
  cat: {
    still: [
      ['relaxed', 0.8],
      ['sideeye', 0.8],
      ['beauty', 0.5],
      ['bored', 0.5],
    ],
    about: [
      ['curious', 1],
      ['playful', 0.5],
    ],
  },
};
/**
 * What goes through anybody's head on an ordinary day, whatever the hour and the sky. Each weighs less
 * than what the place, the hour or the weather puts there, but there are many of them.
 */
function* smallThings(
  { subject, figure, mover: m, gatherer: g, busy }: Omit<EmojiObservation, 'owner'>,
  env: LifeEnv,
  still: boolean,
  stop: number,
): Iterable<Small> {
  const hungry = (often: number): Small => ['hungry', mealtime(env.minutes) ? 1.2 : often];
  if (subject === 'dog' || subject === 'cat') {
    yield* PETS[subject][still ? 'still' : 'about'];
    yield hungry(0.6);
    return;
  }
  // At worship and at work they have their minds on that, and nobody dawdles in the rain.
  if (g?.place === 'worship' || g?.behavior === 'work' || busy || env.rain >= EMOJI.rainThreshold)
    return;
  if (subject !== 'person' && subject !== 'driver') return;
  yield ['music', subject === 'driver' ? 0.7 : 0.4];
  yield ['happy', 0.4];
  yield hungry(0.3);
  if (subject === 'driver') {
    if (m?.vehicle && CALLS.has(m.vehicle) && stop >= EMOJI.callsAfter) yield ['calling', 3];
    return;
  }
  yield ['curious', 0.6];
  const child = figure === 'child';
  if ((m?.group?.length ?? 0) > 1 || g?.behavior === 'gather') {
    yield ['laugh', 0.9];
    yield ['gossip', child ? 0.2 : 0.6];
  }
  if (child) {
    yield ['playful', 0.8];
    yield ['silly', 0.5];
  } else {
    if (g?.behavior !== 'play') yield ['phone', 0.8];
    yield ['relaxed', still ? 0.6 : 0.2];
  }
}
function selectedSeason(env: Pick<LifeEnv, 'emojiSeasons' | 'season'>) {
  return env.emojiSeasons?.find((season) => season.id === env.season);
}
/** What of a season few have in mind while it rains, and how much of it is left then. */
const DAMPENED: Partial<Record<EmojiMood, number>> = {
  ...{ fireworks: 0.2, party: 0.3, balloon: 0.2, festive: 0.5, photo: 0.4, star: 0.5 },
};
/** The rain and the wind come to mind that much more to those who came out for a season. */
const SOAKED = 2;
const isWet = ({ rain }: LifeEnv) => rain >= EMOJI.rainThreshold;
export function seasonalPool(
  o: Pick<EmojiObservation, 'subject' | 'figure'>,
  env: LifeEnv,
  entries: readonly SeasonEmojiEntry[],
): Weighted[] {
  const date = eveningDate(env);
  const wet = isWet(env);
  return entries.flatMap((e) => {
    if (
      !e.subjects.includes(o.subject) ||
      (e.figure && e.figure !== o.figure) ||
      (e.hours && !inHours(env.minutes, e.hours))
    )
      return [];
    if (
      e.days &&
      !env.date?.preview &&
      (!date || !e.days.some((d) => d.month === date.month && d.day === date.day))
    )
      return [];
    const left = (wet && DAMPENED[e.mood]) || 1;
    return [{ mood: e.mood, weight: e.weight * left * (e.days && env.date?.preview ? 0.5 : 1) }];
  });
}
const blowing = ({ windPreset, wind }: Pick<LifeEnv, 'windPreset' | 'wind'>) =>
  windPreset === 'gusty' || windPreset === 'storm' || (wind?.strength ?? 0) >= EMOJI.windy;
export function ambientPool(
  o: Omit<EmojiObservation, 'owner'> & { owner: { rank: number } },
  env: LifeEnv,
  entries: readonly SeasonEmojiEntry[] = [],
  cruise = 0,
  graveVisitors = !!selectedSeason(env)?.visitors,
  stop = 0,
  byRiver = false,
  outlook = false,
): Weighted[] {
  // In a cloud on the mountain nobody is hot.
  const inside = env.slopes === 'inside';
  const hot = !inside && hotAt(env.minutes, env.rain, env.sunAltitude);
  if (o.peddler) {
    const p = o.peddler,
      pool: Weighted[] = [];
    const add = (mood: EmojiMood, weight = 1) => pool.push({ mood, weight });
    if (p.leaving || p.progress > 0.6) add('tired', p.leaving ? 3 : (p.progress - 0.6) * 5);
    if (p.cart) add('working');
    if (hot && !p.shade && !p.umbrella) {
      if (p.heat === 'cool') add('cool', 2);
      else {
        add('hot', 2);
        add('melting', 0.5);
      }
    } else if (hot && p.heat === 'cool') add('cool', 2);
    if (env.rain >= EMOJI.rainThreshold && !p.umbrella && !p.shelter) {
      add('rained', 2);
      add('sneeze');
    }
    if (blowing(env)) add('windy', 2);
    if (p.dawn && p.elapsed < 60) add('yawn');
    if (p.wrappingNight) add('sleepy');
    if (p.waitingNear || p.sinceCall > 90) add('bored');
    if (!p.leaving && env.rain < EMOJI.rainThreshold) {
      add('curious', 0.4);
      add('music', 0.4);
      add('happy', 0.4);
      if (mealtime(env.minutes)) add('hungry', 0.6);
    }
    return pool;
  }
  const pool = seasonalPool(o, env, entries);
  const minds = pool.length ? 1.5 * SOAKED : 1.5;
  const add = (mood: EmojiMood, weight = 1.5) => pool.push({ mood, weight });
  const { subject, mover: m, gatherer: g } = o;
  const still = g ? g.pause > 0 || g.behavior === 'sit' : !!o.still;
  const human = subject === 'person' || subject === 'driver';
  if (human && inHours(env.minutes, EMOJI.hours.night)) add('sleepy');
  if (
    human &&
    inHours(env.minutes, EMOJI.hours.coffee) &&
    (subject === 'driver' || o.figure === 'adult')
  )
    add('coffee');
  const open =
    m?.vehicle && ['motorcycle', 'bicycle', 'pedicab', 'tricycle', 'jeepney'].includes(m.vehicle);
  if (
    hot &&
    ((subject === 'person' && !o.cursorShaded && o.visit?.state !== 'shade') ||
      (subject === 'driver' && open) ||
      ((subject === 'dog' || subject === 'cat') && o.still))
  ) {
    add('hot');
    if (human) add('melting', 0.5);
  }
  /** Nobody on a tricycle gets as wet or cold. */
  const uncovered =
    m?.vehicle === 'motorcycle' || (m?.vehicle !== undefined && isPedalled(m.vehicle));
  // Nobody else has to push two passengers along by themselves.
  if (subject === 'driver' && m?.vehicle === 'pedicab') add('tired', hot ? 2 : 0.8);
  if (
    env.rain >= EMOJI.rainThreshold &&
    ((subject === 'person' && o.visit?.state !== 'shelter') || (subject === 'driver' && uncovered))
  )
    add('rained', minds);
  if (subject === 'person' && blowing(env)) add('windy', minds);
  if (
    env.chill &&
    (inHours(env.minutes, EMOJI.hours.cold) || env.rain >= EMOJI.rainThreshold) &&
    ((subject === 'person' && o.visit?.state !== 'shelter') || (subject === 'driver' && uncovered))
  )
    add('cold');
  // Under a tree by day they look up, and see how green it has become.
  if (
    env.sprouts &&
    subject === 'person' &&
    o.visit?.state === 'shade' &&
    env.rain < EMOJI.rainThreshold &&
    (env.sunAltitude ?? 0) > 0
  )
    add('sprout');
  // Of what they might show anyway: so there is no bubble more for it.
  const afoot = subject === 'person' ? (m ?? g) : undefined;
  if (afoot && o.wading && o.wading.afoot(afoot) >= EMOJI.knees) add('tired', 3);
  if (subject === 'person') {
    if ((env.wetStreets ?? 0) > DIALOGUE_WEATHER.wet && env.rain < EMOJI.rainThreshold) {
      // The rain is over: puddles are for children, and the lights in the street for a picture.
      if (o.figure === 'child') {
        add('playful', 1);
        add('silly', 1);
      } else if (still && (env.sunAltitude ?? 90) < -6) add('photo');
      // Whoever goes under a tree for its shade is dripped on.
      if (o.visit?.state === 'shade') add('rained');
    }
    if (inside || env.slopes === 'shaded') add('chilly');
    else if (env.slopes === 'flowing') {
      add('chilly');
      add('foggy');
    } else if (
      env.slopes &&
      env.slopes !== 'few' &&
      (env.sunAltitude ?? -90) > 0 &&
      env.rain < EMOJI.rainThreshold
    )
      add('cloudy', EMOJI.cloudyWeight);
    // At worship and at work they have their minds on that.
    if (env.sky && !env.falls && g?.place !== 'worship' && g?.behavior !== 'work')
      add(env.sky, EMOJI.skyWeight[env.sky]);
    if (byRiver && (env.mountainRain === 'rising' || env.mountainRain === 'high'))
      add('flooding', EMOJI.floodingWeight);
    if (still && inHours(env.minutes, EMOJI.hours.mosquito)) add('mosquito');
    if (
      (env.rain >= EMOJI.rainThreshold && o.visit?.state !== 'shelter') ||
      env.windPreset === 'storm'
    )
      add('sneeze', 1);
    if (
      g?.behavior === 'gather' &&
      g.place !== 'worship' &&
      inHours(env.minutes, EMOJI.hours.karaoke)
    )
      add('karaoke');
    if (g?.behavior === 'play' && o.figure === 'child') add('silly', 1);
    if (g?.place === 'worship' && g.behavior === 'gather') {
      if (still) {
        for (const mood of ['moved', 'angelic', 'hush'] as const) add(mood, EMOJI.churchWeight);
        if (inHours(env.minutes, EMOJI.hours.churchMorning)) add('yawn', EMOJI.churchWeight);
      }
      add('music', EMOJI.churchWeight);
      if (graveVisitors) add('candle', EMOJI.churchWeight);
    }
  }
  const low = subject === 'person' && lowSun(env);
  // At worship and at work they have their minds on that.
  if (low && g?.place !== 'worship' && g?.behavior !== 'work')
    add(low, outlook ? EMOJI.lowSun.outlook : EMOJI.lowSun.elsewhere);
  if (subject === 'driver' && cruise >= EMOJI.driver.coolCruise) add('cool', 1);
  if (subject === 'person' && m?.group?.length === 1) add('bored', 1);
  if (g) {
    if (g.behavior === 'play') add('playful', 1);
    if (g.behavior === 'sit') add('relaxed', 1);
    if (g.behavior === 'work' && (env.sunAltitude ?? -90) > 0) add('working', 1);
    if (g.behavior === 'gather') add('happy', 1);
    if (g.place === 'worship')
      add('pray', env.date?.weekday === 0 && inHours(env.minutes, [360, 660]) ? 4.5 : 1.5);
    if (
      g.place === 'school' &&
      env.date &&
      env.date.weekday > 0 &&
      env.date.weekday < 6 &&
      inHours(env.minutes, [420, 1020])
    )
      add('study');
    if (g.place === 'pitch' && g.behavior === 'play') add('basketball');
    if (g.place === 'monument' && (env.sunAltitude ?? -90) > 0) add('photo');
    if (g.place === 'farm' && g.behavior === 'work' && (env.sunAltitude ?? -90) > 0) add('harvest');
  }
  for (const [mood, weight] of smallThings(o, env, still, stop)) add(mood, weight);
  if (!pool.length) return pool;
  const t = TEMPERAMENT[temperament(o.owner.rank)];
  return pool.map((p) => ({
    ...p,
    weight: p.weight * (t.up.includes(p.mood) ? 2 : t.down.includes(p.mood) ? 0.5 : 1),
  }));
}
// Only sampled event conditions use this mask; ambient moods remain weighted entries.
const CONDITIONS = {
  angry: 1 << 0,
  impatient: 1 << 1,
  sleeping: 1 << 2,
  sleepy: 1 << 3,
  happy: 1 << 4,
  bored: 1 << 5,
  crying: 1 << 6,
} as const;
const CONDITION_MOODS = Object.keys(CONDITIONS) as (keyof typeof CONDITIONS)[];
type Track = {
  requestedAt?: number;
  cooldownUntil: number;
  attemptAt?: number;
  clock?: number;
  epoch: number;
  rest: number;
  stop: number;
  cruise: number;
  wait: number;
  resting: boolean;
  stopped: boolean;
  cruising: boolean;
  visit?: { identity: Visit; state: Visit['state']; time: number; stall?: Stall };
  passenger?: Mover;
  trot: boolean;
  grooming: boolean;
  groomingHappy: boolean;
  rushing: boolean;
  running: boolean;
  turnedAt?: number;
  lying: boolean;
  paused: boolean;
  triggers: number;
  edges: Set<EmojiMood>;
  pointerEdges?: Set<PointerEvent['mood']>;
  replies: Map<EmojiMood, object>;
  seen: WeakSet<object>;
  followups: object[];
  /** How a talk they were in has just ended for them. */
  ended?: NonNullable<VoiceCompletion['ends']>;
  rng: () => number;
  group?: Group;
  eligible?: boolean;
  speaking?: boolean;
  standoff?: object;
};
type Episode = { owner: object; cue: EmojiCue };
type Group = { index: EmojiObserver; members: Episode[]; end: number };
/** Weak tracks do not keep departed owners alive. Only bounded active groups hold owners. */
export class EmojiMemory {
  private tracks = new WeakMap<object, Track>();
  private serial = 0;
  private generation = 0;
  /** Apart from every track's own, so how long things last changes nothing about what comes. */
  private dice = random(0x5e1f03a9);
  chance(share: number) {
    return this.dice() < share;
  }
  one<T>(of: readonly T[]) {
    return of[Math.floor(this.dice() * of.length)]!;
  }
  /** `seconds`, give or take. */
  about(seconds: number) {
    const [least, most] = EMOJI.varies;
    return seconds * (least + (most - least) * this.dice());
  }
  reset() {
    this.tracks = new WeakMap();
    this.dice = random(0x5e1f03a9);
    this.serial = 0;
    this.generation++;
  }
  id() {
    return `emoji:${this.generation}:${++this.serial}`;
  }
  track(owner: object, epoch: number, rng: () => number, ownerRng?: () => number): Track {
    let t = this.tracks.get(owner);
    if (!t) {
      t = {
        cooldownUntil: 0,
        attemptAt: undefined,
        clock: undefined,
        epoch,
        rest: 0,
        stop: 0,
        cruise: 0,
        wait: 0,
        resting: false,
        stopped: false,
        cruising: false,
        visit: undefined,
        passenger: undefined,
        trot: false,
        grooming: false,
        groomingHappy: false,
        rushing: false,
        running: false,
        lying: false,
        paused: false,
        triggers: 0,
        edges: new Set(),
        replies: new Map(),
        seen: new WeakSet(),
        followups: [],
        rng: ownerRng ?? random(Math.floor(rng() * 4294967296)),
        group: undefined,
        eligible: undefined,
        speaking: undefined,
        standoff: undefined,
      };
      this.tracks.set(owner, t);
    }
    return t;
  }
  get(owner: object) {
    return this.tracks.get(owner);
  }
  cue(owner: object) {
    return this.get(owner)?.group?.members.find((e) => e.owner === owner)?.cue;
  }
  retire(group: Group) {
    group.index.groups.delete(group);
    for (const e of group.members) {
      const t = this.get(e.owner);
      if (t?.group === group) t.group = undefined;
    }
    group.members.length = 0;
  }
}

/** Separate weak tracks keep peddlers out of reply/pair scans and ordinary RNG. */
export class PeddlerEmojiObserver {
  private tracks = new WeakMap<
    PeddlerOwner,
    {
      rng: () => number;
      token: number;
      resume: number;
      attempt: number;
      cooldown: number;
      pending?: EmojiMood;
      cue?: EmojiCue;
      until: number;
      serial: number;
    }
  >();
  private active = new Set<PeddlerOwner>();
  private clock = 0;
  forget(owner: PeddlerOwner) {
    this.tracks.delete(owner);
    this.active.delete(owner);
  }
  clear() {
    this.tracks = new WeakMap();
    this.active.clear();
  }
  cue(owner: PeddlerOwner) {
    return this.tracks.get(owner)?.cue;
  }
  /** Answers a click at once, in the place of whatever shows. */
  poke(owner: PeddlerOwner, mood: EmojiMood): boolean {
    const t = this.tracks.get(owner);
    if (!t) return false;
    t.cue = {
      id: `peddler-emoji:${owner.identity}:${++t.serial}`,
      subject: 'person',
      mood,
      poke: true,
    };
    t.until = this.clock + EMOJI.duration;
    return true;
  }
  step(dt: number, env: LifeEnv, observations: readonly EmojiObservation[]) {
    this.clock += dt;
    const shown = new Set(observations.filter((o) => o.eligible).map((o) => o.owner));
    for (const owner of this.active) if (!shown.has(owner)) this.forget(owner);
    let count = 0;
    for (const o of observations) {
      const p = o.peddler;
      if (!p || !o.eligible) continue;
      const owner = o.owner as PeddlerOwner;
      let t = this.tracks.get(owner);
      if (!t) {
        t = {
          rng: random(owner.seed ^ 0x84d3ca5b),
          token: p.callToken,
          resume: p.resumeToken,
          attempt: this.clock + EMOJI.peddler.window,
          cooldown: 0,
          until: 0,
          serial: 0,
        };
        this.tracks.set(owner, t);
        this.active.add(owner);
      }
      if (this.clock >= t.until) t.cue = undefined;
      const pick = () => {
        const pool = ambientPool(o, env);
        let choice = t.rng() * pool.reduce((n, e) => n + e.weight, 0);
        return pool.find((e) => (choice -= e.weight) < 0)?.mood;
      };
      if (p.callToken !== t.token) {
        t.token = p.callToken;
        t.pending = p.call === 'bell' ? 'bell' : p.hover ? 'wave' : pick();
      }
      if (p.resumeToken !== t.resume) {
        t.resume = p.resumeToken;
        if (p.call !== 'bell') t.pending = 'happy';
      }
      if (!t.pending && this.clock >= t.attempt) {
        t.attempt = this.clock + EMOJI.peddler.window;
        if (this.clock >= t.cooldown && t.rng() < EMOJI.peddler.chance) t.pending = pick();
      }
      if (o.speaking && !t.cue?.poke) {
        t.cue = undefined;
        continue;
      }
      if (t.cue) {
        count++;
        continue;
      }
      if (!t.pending || count >= EMOJI.capacity) continue;
      t.cue = {
        id: `peddler-emoji:${owner.identity}:${++t.serial}`,
        subject: 'person',
        mood: t.pending,
      };
      t.pending = undefined;
      t.until = this.clock + EMOJI.duration;
      t.cooldown = this.clock + EMOJI.cooldown;
      count++;
    }
  }
}
export type EmojiObserverOptions = {
  memory?: EmojiMemory;
  enabled?: boolean;
  rng?: () => number;
  /** The end of the route that a driver calls out, if the city has any. */
  bound?: (m: Mover) => string | undefined;
  /** Whether a river's bank is within `EMOJI.riverReach` of somebody; asked only while it rains up there. */
  byRiver?: (at: { x: number; y: number }) => boolean;
  /** Whether somebody there has the sky before them: on a plaza, by a monument or by the river. */
  outlook?: (at: { x: number; y: number }) => boolean;
};
export class EmojiObserver {
  readonly groups = new Set<Group>();
  readonly memory: EmojiMemory;
  private readonly enabled: boolean;
  private readonly rng: () => number;
  private epoch = 0;
  private nextTick = 0;
  private clock = 0;
  private frozenAt?: number;
  private readonly ownerRng?: () => number;
  private table?: LifeEnv['emojiSeasons'];
  private season?: string | null;
  private entries: readonly SeasonEmojiEntry[] = [];
  private graveVisitors = false;
  private pointerMosquito = new WeakMap<object, number>();
  private readonly bound?: EmojiObserverOptions['bound'];
  private readonly byRiver?: EmojiObserverOptions['byRiver'];
  private readonly outlook?: EmojiObserverOptions['outlook'];
  constructor(
    seed: number,
    readonly perMeter: number,
    options: EmojiObserverOptions = {},
  ) {
    this.memory = options.memory ?? new EmojiMemory();
    this.enabled = options.enabled ?? true;
    this.rng = options.rng ?? random(seed ^ 0x3b1d5e27);
    this.ownerRng = options.rng;
    this.bound = options.bound;
    this.byRiver = options.byRiver;
    this.outlook = options.outlook;
  }
  /** What their words depend on. */
  private who(o: EmojiObservation | undefined, mood: EmojiMood) {
    if (!o || (o.subject !== 'person' && o.subject !== 'driver')) return;
    const trait = traitOf(o.owner.rank);
    const bound = mood === 'calling' && o.mover && this.bound?.(o.mover);
    return { ...(trait && { trait }), ...(bound && { bound }) };
  }
  cue(owner: object) {
    return this.memory.cue(owner);
  }
  observes(zoom: number) {
    return this.enabled && zoom >= EMOJI_ZOOM;
  }
  get size() {
    return this.groups.size;
  }
  dispose() {
    for (const g of this.groups) this.memory.retire(g);
    this.epoch++;
    this.pointerMosquito = new WeakMap();
  }
  freeze() {
    this.frozenAt ??= this.clock;
    this.epoch++;
    this.nextTick = 0;
  }
  release(owner: object) {
    const g = this.memory.get(owner)?.group;
    if (g?.index === this) this.memory.retire(g);
  }
  adopt(owner: object, source: EmojiObserver) {
    if (this.memory !== source.memory) {
      source.release(owner);
      return;
    }
    const t = this.memory.get(owner);
    if (!t) return;
    t.epoch = t.epoch === source.epoch ? this.epoch : -1;
    const g = t.group;
    if (!g || g.index === this) return;
    if (this.size >= EMOJI.capacity) {
      this.memory.retire(g);
      return;
    }
    g.index.groups.delete(g);
    this.groups.add(g);
    g.index = this;
  }
  private chance(o: EmojiObservation, mood: EmojiMood) {
    return TEMPERAMENT[temperament(o.owner.rank)].chances[mood] ?? EMOJI.chance;
  }
  /** Explicit cues do not use observer chance, ambient priorities or cooldown. */
  request(
    requests: readonly EmojiRequest[],
    zoom: number,
    clock: number,
    observations: readonly EmojiObservation[] = [],
  ) {
    if (!this.observes(zoom)) return;
    for (const r of requests.slice(0, 32)) {
      const o = observations.find((candidate) => candidate.owner === r.owner);
      const t = this.memory.get(r.owner);
      if (!r.eligible || o?.eligible === false || r.expires < clock) continue;
      if (r.poke) this.makeRoom(t?.group);
      else if (
        r.speaking ||
        o?.speaking ||
        t?.group ||
        this.size >= EMOJI.capacity ||
        (t?.requestedAt !== undefined && clock - t.requestedAt < 1)
      )
        continue;
      // New event/train owners need a track, without drawing from any existing stream.
      const state = t ?? this.memory.track(r.owner, this.epoch, () => 0, random(0x71a5));
      const answer = r.answers && o ? this.answer(o, r.mood, observations) : undefined;
      const pair = answer && this.memory.id();
      const g: Group = {
        index: this,
        members: [
          {
            owner: r.owner,
            cue: {
              id: this.memory.id(),
              subject: r.subject,
              mood: r.mood,
              order: 0,
              ...(r.poke && { poke: true }),
              ...(r.wordless && { wordless: true }),
              ...(pair && { pair }),
              ...this.who(o, r.mood),
            },
          },
          ...(answer ? [this.answering(answer.by, answer.mood, r.mood, pair)] : []),
        ],
        end:
          clock +
          Math.max(0, r.duration ?? this.memory.about(EMOJI.duration)) +
          (answer ? ANSWERS.after : 0),
      };
      this.groups.add(g);
      if (answer) {
        const other = this.memory.get(answer.by.owner)!;
        other.group = g;
        other.cooldownUntil = clock + this.memory.about(EMOJI.cooldown);
      }
      state.group = g;
      state.requestedAt = clock;
      state.eligible = true;
      state.speaking = false;
    }
  }
  /** The answer to a poke takes the place of what they show, or else of the oldest one around. */
  private makeRoom(own?: Group) {
    if (own) this.memory.retire(own);
    if (this.size < EMOJI.capacity) return;
    const groups = [...this.groups];
    this.memory.retire(groups.find((g) => !g.members[0]?.cue.poke) ?? groups[0]!);
  }
  private free(o: EmojiObservation) {
    return o.eligible && !o.speaking && !this.memory.get(o.owner)?.group;
  }
  private apart(a: EmojiObservation, b: EmojiObservation) {
    return Math.hypot(a.owner.x - b.owner.x, a.owner.y - b.owner.y);
  }
  /** The nearest one who notices and has something to say to it, or for a driver whoever is ahead. */
  private answer(o: EmojiObservation, mood: EmojiMood, observations: readonly EmojiObservation[]) {
    const answer = answerTo(o.subject, mood);
    // Nobody answers back at worship, or somebody asleep.
    if (!answer || o.gatherer?.place === 'worship' || !this.memory.chance(ANSWERS.chance)) return;
    let by: EmojiObservation | undefined;
    let nearest = answer.reach * this.perMeter;
    for (const p of observations) {
      if (p === o || p.subject !== answer.by || !this.free(p) || p.gatherer?.place === 'worship')
        continue;
      const far = this.apart(p, o);
      if (far > nearest) continue;
      if (answer.by === 'driver') {
        const { x, y, hx, hy } = o.mover!;
        const [dx, dy] = [p.owner.x - x, p.owner.y - y];
        if (
          dx * hx + dy * hy <= 0 ||
          Math.abs(dx * hy - dy * hx) > ANSWERS.lane * this.perMeter ||
          hx * p.mover!.hx + hy * p.mover!.hy <= 0
        )
          continue;
      }
      [by, nearest] = [p, far];
    }
    return by && { by, mood: this.memory.one(answer.moods) };
  }
  private answering(
    by: EmojiObservation,
    mood: EmojiMood,
    to: EmojiMood,
    pair: string | undefined,
  ): Episode {
    const id = this.memory.id();
    const { owner, subject } = by;
    return { owner, cue: { id, subject, mood, pair, order: 1, to, ...this.who(by, mood) } };
  }
  private admit(
    o: EmojiObservation,
    mood: EmojiMood,
    observations: readonly EmojiObservation[],
    reply?: object,
    replyMood?: EmojiMood,
    reach: number = EMOJI.pairReach,
  ) {
    const t = this.memory.get(o.owner)!;
    if (
      !o.eligible ||
      o.speaking ||
      t.group ||
      this.clock < t.cooldownUntil ||
      this.size >= EMOJI.capacity
    )
      return false;
    let partner = reply
      ? observations.find(
          (p) => p.owner === reply && this.free(p) && this.apart(p, o) <= reach * this.perMeter,
        )
      : undefined;
    if (!partner) {
      const answer = this.answer(o, mood, observations);
      partner = answer?.by;
      replyMood = answer?.mood;
    }
    // Choose the cat's reply only after the leader and partner admission gates.
    if (
      partner?.subject === 'cat' &&
      o.subject === 'dog' &&
      mood === 'angry' &&
      this.memory.get(partner.owner)!.rng() < EMOJI.variantShare
    )
      replyMood = 'sideeye';
    const pair = partner ? this.memory.id() : undefined;
    const members: Episode[] = [
      {
        owner: o.owner,
        cue: {
          id: this.memory.id(),
          subject: o.subject,
          mood,
          order: 0,
          ...(pair && { pair }),
          ...this.who(o, mood),
        },
      },
    ];
    if (partner) members.push(this.answering(partner, replyMood ?? 'happy', mood, pair));
    const g: Group = {
      index: this,
      members,
      end:
        this.clock +
        this.memory.about(mood === 'sleeping' ? EMOJI.sleeping : EMOJI.duration) +
        (partner ? ANSWERS.after : 0),
    };
    this.groups.add(g);
    for (const e of members) {
      const state = this.memory.get(e.owner)!;
      state.group = g;
      state.cooldownUntil = this.clock + this.memory.about(EMOJI.cooldown);
    }
    return true;
  }
  step(
    dt: number,
    zoom: number,
    env: LifeEnv,
    observations: readonly EmojiObservation[],
    purchases: readonly { mover: Mover; stall: Stall; key: object }[] = [],
    completions: readonly VoiceCompletion[] = [],
    startled: readonly object[] = [],
    pointerEvents: readonly PointerEvent[] = [],
    requested: readonly EmojiRequest[] = [],
  ) {
    dt = env.emojiTime?.dt ?? dt;
    this.clock = env.emojiTime?.clock ?? env.clock ?? this.clock + dt;
    if (!this.observes(zoom)) {
      this.dispose();
      this.freeze();
      return;
    }
    if (this.frozenAt !== undefined) {
      for (const g of this.groups) g.end += this.clock - this.frozenAt;
      this.frozenAt = undefined;
    }
    if (this.table !== env.emojiSeasons || this.season !== env.season) {
      this.table = env.emojiSeasons;
      this.season = env.season;
      const selected = selectedSeason(env);
      this.entries = selected?.emoji ?? [];
      this.graveVisitors = !!selected?.visitors;
    }
    const night = inHours(env.minutes, EMOJI.hours.night);
    for (const o of observations) {
      const existing = this.memory.get(o.owner);
      if (!o.eligible && !existing) continue;
      // A bird's first track seeds only the observer RNG, never the physical bird stream.
      const t = existing ?? this.memory.track(o.owner, this.epoch, this.rng, this.ownerRng);
      t.eligible = o.eligible;
      t.speaking = o.speaking;
      const gap =
        !existing ||
        t.epoch !== this.epoch ||
        (t.clock !== undefined && this.clock - t.clock > dt + 0.00001);
      if (!o.eligible) {
        this.release(o.owner);
        t.clock = undefined;
        t.epoch = -1;
        t.edges.clear();
        t.pointerEdges?.clear();
        t.groomingHappy = false;
        t.replies.clear();
        t.followups.length = 0;
        t.ended = undefined;
        t.standoff = undefined;
        t.passenger = undefined;
        t.visit = undefined;
        continue;
      }
      // Explicit flock events survive evaluation gaps, including the first observation.
      // Birds have no sampled conditions, voice follow-ups or ambient opportunities.
      if (o.subject === 'bird') {
        t.epoch = this.epoch;
        t.clock = this.clock;
        if (startled.includes(o.owner)) t.edges.add('scared');
        continue;
      }
      if (gap) {
        t.rest = t.stop = t.cruise = t.wait = 0;
        t.edges.clear();
        t.pointerEdges?.clear();
        t.groomingHappy = false;
        t.replies.clear();
        t.followups.length = 0;
        t.ended = undefined;
        t.visit = undefined;
        t.passenger = o.passenger;
        if (t.attemptAt !== undefined && t.attemptAt <= this.clock)
          t.attemptAt = this.clock + EMOJI.ambientWindow;
      }
      t.epoch = this.epoch;
      t.clock = this.clock;
      for (const event of pointerEvents)
        if (event.owner === o.owner) (t.pointerEdges ??= new Set()).add(event.mood);
      const mosquito =
        o.subject === 'person' &&
        (env.pointerRest ?? 0) >= 1 &&
        !!env.pointerPeople?.has(o.owner) &&
        inHours(env.minutes, EMOJI.hours.mosquito);
      if (!mosquito) t.pointerEdges?.delete('mosquito');
      else if (this.clock >= (this.pointerMosquito.get(o.owner) ?? -Infinity)) {
        (t.pointerEdges ??= new Set()).add('mosquito');
        this.pointerMosquito.set(o.owner, this.clock + 10);
      }
      if (t.attemptAt === undefined) {
        // Bias the one initial opportunity toward the early part of its 2–12 s window.
        // Slow rendering must not require most owners to wait near the upper bound.
        const delay = t.rng();
        const [lo, hi] = EMOJI.firstAttempt;
        t.attemptAt = this.clock + lo + delay * delay * (hi - lo);
      }
      const m = o.mover;
      const resting =
        !!o.still &&
        !m?.grooming &&
        (o.subject === 'cat' || (o.subject === 'dog' && (!!m?.lying || o.visit?.state === 'rest')));
      const stopped = m?.v !== undefined && m.v / this.perMeter < EMOJI.stoppedSpeed;
      const cruising = m?.v !== undefined && m.v >= EMOJI.cruiseFraction * m.speed;
      const rushing = m?.v !== undefined && m.v / this.perMeter >= EMOJI.driver.rushSpeed;
      const running = (m?.run ?? 0) > 0;
      if (!gap) {
        if (o.subject === 'driver') {
          if (rushing && !t.rushing) t.edges.add('rushing');
          if (
            t.stopped &&
            t.stop + 1e-8 >= PUFF.pullAway.minStop &&
            !stopped &&
            (exhaustKind(m?.vehicle) ?? 'petrol') !== 'petrol'
          )
            t.edges.add('smoke');
        } else if (o.subject === 'person') {
          if (running && !t.running) t.edges.add('rushing');
          if (m?.turnedAt !== undefined && m.turnedAt !== t.turnedAt) t.edges.add('confused');
        }
      }
      t.rest = resting ? (!gap && t.resting ? t.rest + dt : 0) : 0;
      t.stop = stopped ? (!gap && t.stopped ? t.stop + dt : 0) : 0;
      t.cruise = cruising ? (!gap && t.cruising ? t.cruise + dt : 0) : 0;
      t.wait =
        o.visit?.state === 'wait' &&
        !gap &&
        t.visit?.identity === o.visit &&
        t.visit.state === 'wait'
          ? t.wait + dt
          : 0;
      let conditions = 0;
      if (o.subject === 'driver') {
        if (
          !o.held &&
          ((m?.waiting ?? 0) >= EMOJI.driver.angryStop || t.stop + 1e-8 >= EMOJI.driver.angryStop)
        )
          conditions |= CONDITIONS.crying;
        if ((m?.waiting ?? 0) >= EMOJI.driver.angryWait || t.stop + 1e-8 >= EMOJI.driver.angryStop)
          conditions |= CONDITIONS.angry;
        if ((m?.waiting ?? 0) >= EMOJI.driver.impatientWait) conditions |= CONDITIONS.impatient;
        if (!gap && o.passenger && o.passenger !== t.passenger) {
          t.edges.add('happy');
          t.replies.set('happy', o.passenger);
        }
        if (t.stop + 1e-8 >= EMOJI.driver.boredStop && !o.held) conditions |= CONDITIONS.bored;
      } else if (o.subject === 'dog' || o.subject === 'cat') {
        if (o.subject === 'dog' && (m?.waiting ?? 0) >= EMOJI.pet.blockedWait)
          conditions |= CONDITIONS.angry;
        if (t.rest + 1e-8 >= (night ? EMOJI.pet.rest.night : EMOJI.pet.rest.day))
          conditions |= CONDITIONS.sleeping;
        if (
          night &&
          ((!t.lying && m?.lying) || (o.subject === 'cat' && !t.paused && (m?.pause ?? 0) > 0))
        )
          conditions |= CONDITIONS.sleepy;
        if (
          ((m?.trot ?? 0) > 0 && !t.trot) ||
          (!!m?.grooming && !t.grooming) ||
          (o.visit?.state === 'rest' && t.visit?.state !== 'rest')
        )
          conditions |= CONDITIONS.happy;
      } else if (!o.vendor) {
        if (
          !o.held &&
          (t.wait + 1e-8 >= EMOJI.person.impatientWait ||
            (m?.waiting ?? 0) >= EMOJI.person.impatientWait)
        )
          conditions |= CONDITIONS.crying;
        if (
          t.wait + 1e-8 >= EMOJI.person.impatientWait ||
          (m?.waiting ?? 0) >= EMOJI.person.blockedWait
        )
          conditions |= CONDITIONS.impatient;
        if (
          !gap &&
          o.visit?.state === 'shelter' &&
          t.visit?.state !== 'shelter' &&
          env.rain >= EMOJI.rainThreshold
        )
          t.edges.add('rained');
        if (!gap && o.visit?.state === 'shade' && t.visit?.state !== 'shade')
          t.edges.add('relaxed');
        if (!gap && o.arrival && o.visit?.state === 'wait') t.edges.add('happy');
      }
      const edges = conditions & ~t.triggers;
      if (!gap && edges)
        for (const mood of CONDITION_MOODS) if (edges & CONDITIONS[mood]) t.edges.add(mood);
      if (!gap && edges & CONDITIONS.happy && o.subject === 'cat' && m?.grooming && !t.grooming)
        t.groomingHappy = true;
      t.triggers = conditions;
      t.resting = resting;
      t.stopped = stopped;
      t.cruising = cruising;
      t.trot = (m?.trot ?? 0) > 0;
      t.grooming = !!m?.grooming;
      t.rushing = rushing;
      t.running = running;
      t.turnedAt = m?.turnedAt;
      t.lying = !!m?.lying;
      t.paused = (m?.pause ?? 0) > 0;
      t.passenger = o.passenger;
      if (o.visit) {
        t.visit ??= {
          identity: o.visit,
          state: o.visit.state,
          time: o.visit.time,
          stall: o.visit.site.stall,
        };
        t.visit.identity = o.visit;
        t.visit.state = o.visit.state;
        t.visit.time = o.visit.time;
        t.visit.stall = o.visit.site.stall;
      } else t.visit = undefined;
      if (!gap) {
        for (const p of purchases) {
          if (p.mover !== o.owner && o.subject !== 'dog') continue;
          if (t.seen.has(p.key)) continue;
          if (p.mover === o.owner) {
            t.seen.add(p.key);
            t.edges.add('yummy');
            t.replies.set('yummy', p.stall);
          } else if (
            o.subject === 'dog' &&
            Math.hypot(o.owner.x - p.mover.x, o.owner.y - p.mover.y) <=
              EMOJI.begReach * this.perMeter + 1e-8
          ) {
            t.seen.add(p.key);
            t.edges.add('beg');
            t.replies.set('beg', p.mover);
          }
        }
        for (const c of completions)
          if (c.owners.includes(o.owner) && !t.seen.has(c.token)) {
            t.seen.add(c.token);
            if (c.ends) {
              if (c.ends.by === o.owner) t.ended = c.ends;
            } else if (t.followups.length < EMOJI.maxFollowups) t.followups.push(c.token);
          }
      }
    }
    for (const g of this.groups)
      if (
        this.clock >= g.end ||
        g.members.some((e) => {
          const t = this.memory.get(e.owner);
          return !t?.eligible || (t.speaking && !e.cue.poke);
        })
      )
        this.memory.retire(g);
    this.request(requested, zoom, this.clock, observations);
    if (this.clock + 1e-8 < this.nextTick) return;
    this.nextTick = (Math.floor((this.clock + 1e-8) / EMOJI.tick) + 1) * EMOJI.tick;
    // Pair opportunities precede all solo admissions. Cat scans are deliberately bounded.
    const cats = observations
      .filter((o) => o.subject === 'cat' && o.eligible)
      .slice(0, EMOJI.maxCats);
    for (const dog of observations.filter((o) => o.subject === 'dog' && o.eligible)) {
      const t = this.memory.get(dog.owner)!;
      const cat = cats.find(
        (c) =>
          Math.hypot(c.owner.x - dog.owner.x, c.owner.y - dog.owner.y) <=
          EMOJI.standoff * this.perMeter,
      );
      const edge = !!cat && t.standoff !== cat.owner;
      t.standoff = cat?.owner;
      if (edge && t.rng() < this.chance(dog, 'angry'))
        this.admit(dog, 'angry', observations, cat.owner, 'angry');
    }
    for (const cat of cats) {
      const t = this.memory.get(cat.owner)!;
      const dog = observations.find(
        (o) =>
          o.subject === 'dog' &&
          o.eligible &&
          Math.hypot(o.owner.x - cat.owner.x, o.owner.y - cat.owner.y) <=
            EMOJI.standoff * this.perMeter,
      );
      if (dog && t.standoff !== dog.owner) t.edges.add('angry');
      t.standoff = dog?.owner;
    }
    const priorities: readonly EmojiMood[] = [
      'crying',
      'angry',
      'impatient',
      'sleeping',
      'sleepy',
      'rained',
      'relaxed',
      'yummy',
      'beg',
      'rushing',
      'smoke',
      'confused',
      'happy',
      'bored',
    ];
    // Give latched purchase owners their opportunity before any dog claims a buyer.
    const buying = (o: EmojiObservation) => this.memory.get(o.owner)?.edges.has('yummy');
    const evaluation = observations.some(buying)
      ? [...observations.filter(buying), ...observations.filter((o) => !buying(o))]
      : observations;
    for (const o of evaluation) {
      const t = this.memory.get(o.owner);
      if (!t) continue;
      if (t.pointerEdges?.size) {
        for (const mood of t.pointerEdges) this.admit(o, mood, observations);
        t.pointerEdges.clear();
      }
      if (o.subject === 'bird') {
        // Chance 1; admission retains the shared eligibility, cooldown and capacity gates.
        if (t.edges.has('scared')) this.admit(o, 'scared', observations);
        t.edges.clear();
        continue;
      }
      if (t.ended) {
        // A talk that ends on a laugh is always laughed at, however lately they had a bubble.
        const { mood, with: other } = t.ended;
        t.ended = undefined;
        t.cooldownUntil = this.clock;
        this.admit(o, mood, observations, other, mood, EMOJI.talkReach);
      }
      if (t.edges.size)
        for (const mood of priorities) {
          if (!t.edges.has(mood)) continue;
          if (
            !o.eligible ||
            o.speaking ||
            t.group ||
            this.clock < t.cooldownUntil ||
            this.size >= EMOJI.capacity ||
            t.rng() >= this.chance(o, mood)
          )
            continue;
          let selectedMood = mood,
            reply = t.replies.get(mood),
            replyMood: EmojiMood = mood === 'yummy' ? 'happy' : mood === 'happy' ? 'wave' : 'sorry';
          if (
            o.subject === 'driver' &&
            (mood === 'impatient' || mood === 'angry') &&
            (o.mover?.waiting ?? 0) >= EMOJI.driver.impatientWait
          ) {
            const m = o.mover!;
            let nearest = Infinity;
            reply = undefined;
            for (const p of observations) {
              if (!p.mover?.group || !p.eligible) continue;
              const dx = p.owner.x - m.x,
                dy = p.owner.y - m.y;
              if (dx * m.hx + dy * m.hy <= 0) continue;
              const distance = dx * dx + dy * dy;
              if (distance < nearest) {
                nearest = distance;
                reply = p.owner;
              }
            }
            replyMood = 'sorry';
            if (reply && t.rng() < EMOJI.honkShare) selectedMood = 'honk';
          }
          if (mood === 'yummy' && t.rng() < EMOJI.variantShare) {
            selectedMood = 'drooling';
            replyMood = 'profit';
          } else if (mood === 'happy' && t.groomingHappy && t.rng() < EMOJI.variantShare)
            selectedMood = 'beauty';
          else if (
            mood === 'angry' &&
            o.subject === 'cat' &&
            t.standoff &&
            t.rng() < EMOJI.variantShare
          )
            selectedMood = 'sideeye';
          this.admit(o, selectedMood, observations, reply, replyMood);
        }
      t.edges.clear();
      t.groomingHappy = false;
      t.replies.clear();
      if (!o.vendor)
        for (let i = 0; i < t.followups.length; i++) {
          const adjustment = this.chance(o, 'playful') / EMOJI.chance;
          if (t.rng() < EMOJI.followupChance * adjustment)
            this.admit(
              o,
              o.figure === 'adult' && t.rng() < EMOJI.gossipShare
                ? 'gossip'
                : t.rng() < EMOJI.playfulShare
                  ? 'playful'
                  : 'thumbs',
              observations,
            );
        }
      t.followups.length = 0;
      if (!o.eligible || t.attemptAt === undefined || this.clock + 1e-8 < t.attemptAt) continue;
      t.attemptAt = this.clock + this.memory.about(EMOJI.ambientWindow);
      const byRiver = !!env.mountainRain && o.subject === 'person' && !!this.byRiver?.(o.owner);
      const pool = ambientPool(
        o,
        env,
        this.entries,
        t.cruise,
        this.graveVisitors,
        t.stop,
        byRiver,
        !!lowSun(env) && this.outlook?.(o.owner),
      );
      const applicable = seasonalPool(o, env, this.entries).length > 0;
      if (t.rng() >= (applicable ? EMOJI.seasonalChance : EMOJI.ambientChance) || !pool.length)
        continue;
      let pick = t.rng() * pool.reduce((sum, p) => sum + p.weight, 0);
      const mood = pool.find((p) => (pick -= p.weight) < 0)?.mood ?? pool.at(-1)!.mood;
      if (!o.vendor) this.admit(o, mood, observations);
    }
  }
}
