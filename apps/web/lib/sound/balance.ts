/**
 * Who leads and who steps back (SPEC.md §4 "Sound"): the last word on how loud everything is, once it
 * is known what there is to hear. A busy place has a dozen sounds or more, each at a fair level on its
 * own, and together they are a din in which nothing stands out. So everything makes room for what is
 * louder: a couple of sounds are heard in full, the next are softer, and the rest sink away under them
 * until the place is quieter again.
 */
import type { Level } from './mix';
import type { LoopName, ShotName, SoundName, Worded } from './synth';
import { clamp } from './view';

/** What blends into one sound. Each family has its place among the others by all that it has to say. */
const FAMILIES = {
  air: ['wind', 'heights', 'gale', 'leaves', 'grass', 'rice', 'hedge', 'cityHum'],
  // Rain on roofs, leaves and streets is one rain, shared out already (rainfall.ts).
  rain: [
    'rain',
    'drizzle',
    'downpour',
    'tinDrops',
    'tinRoof',
    'rainLeaves',
    'rainWater',
    'rainStreet',
    'tarpRain',
    'umbrellaRain',
    'wetRoad',
  ],
  water: [
    'water',
    'stream',
    'torrent',
    'waves',
    'pond',
    'flood',
    'wade',
    'whirl',
    'drain',
    'paddle',
    'paddles',
    'hulls',
  ],
  wild: ['crickets', 'frogs', 'cicadas', 'flock', 'gabble', 'swarm', 'purr'],
  engines: [
    'tricycle',
    'motorcycle',
    'car',
    'diesel',
    'bus',
    'truck',
    'bicycle',
    'motorboat',
    'train',
  ],
  signals: ['siren', 'yelp', 'fireSiren', 'crossingBell'],
  people: [
    'crowd',
    'steps',
    'homes',
    'television',
    'schoolyard',
    'lesson',
    'market',
    'mall',
    'graveTalk',
    'familyPrayer',
    'peace',
    'throng',
    'marching',
    'paradeFlags',
    'sizzle',
    'kite',
  ],
  music: [
    'carnival',
    'musicBox',
    'drums',
    'hymn',
    'carols',
    'chant',
    'organ',
    'reading',
    'response',
    'videoke',
    'march',
    'rosary',
    'devotees',
    'openMass',
    'caroling',
    'pastoras',
    'sleighBells',
    'corps',
    'tambol',
    'eveningShow',
    'paradeCadence',
    'bandHymn',
    'peal',
    'nightGuitar',
    'capiz',
  ],
  work: [
    'generator',
    'trimmer',
    'roller',
    'mixer',
    'beeper',
    'hydraulics',
    'winch',
    'buzz',
    'transformer',
    'corona',
    'fans',
  ],
  fire: ['fireCrackle', 'fireRoar', 'hose', 'wicks', 'cityBooms', 'crackers', 'fizz'],
} as const satisfies Record<string, readonly LoopName[]>;
type Family = keyof typeof FAMILIES;
/** Every loop's: a test holds the list above complete. */
export const FAMILY = Object.fromEntries(
  Object.entries(FAMILIES).flatMap(([family, names]) => names.map((name) => [name, family])),
) as Record<LoopName, Family>;
/**
 * How much each counts beside the others at the same loudness. The wind and the hum of the city are
 * what is left when nothing else is there, and a tune is what an ear follows.
 */
const STANDING: Record<Family, number> = {
  air: 0.6,
  rain: 1,
  water: 0.7,
  wild: 0.8,
  engines: 1,
  signals: 1.2,
  people: 1,
  music: 1.3,
  work: 0.8,
  fire: 1,
};
/** What only rushes covers less of the others than what has a voice, an engine or a beat, 0-1. */
const COVERS: Partial<Record<Family, number>> = { air: 0.4, rain: 0.6, water: 0.6 };

/** So many louder ones before it leave half of a sound. */
const ROOM = 1.5;
/** How much `other` stands before `own`, 0-1: half if both are as loud, and soon all or nothing. */
const before = (other: number, own: number) => 1 / (1 + (own / other) ** 4);
/** What is left of a sound, 0-1, with so many before it. */
const left = (crowd: number) => 1 / (1 + (crowd / ROOM) ** 2);
/** Something loud that others are heard beside, and how much it covers. */
type Bed = { loud: number; covers: number };
/** How many of `beds` stand before a sound this loud. */
const crowding = (own: number, beds: readonly Bed[]) =>
  beds.reduce((sum, { loud, covers }) => sum + covers * before(loud, own), 0);
/** What is left of the `own` among all of `beds`: before itself it doesn't stand. */
const among = (own: Bed, beds: readonly Bed[]) =>
  left(crowding(own.loud, beds) - own.covers * before(own.loud, own.loud));

/**
 * What the visitor should not miss: it is always heard in full, and everything else dips under it for
 * as long as it lasts, but no longer than so many s.
 */
const LEADS: ReadonlyMap<string, number> = new Map<ShotName, number>([
  ['thunder', 4],
  ['thunderclap', 4],
  ['farThunder', 3],
  ['thunderTail', 3],
  ['trainHorn', 3],
  // Longer than from one stroke to the next, or everything would heave with them.
  ['bell', 2.6],
  ['schoolBell', 2],
  ['burst', 2.6],
  ['bang', 1.2],
  ['skid', 1.5],
  ['bump', 1.5],
  ['limbFall', 2],
  ['timber', 2],
  ['ignite', 1.6],
  ['sheetClang', 1],
  ['clunk', 1],
  ['relay', 1],
  ['countdown', 9],
  ['newYearRoar', 5],
]);
/** An answer to a click leads as well, for this long. */
const ANSWER = 2;
/** Whether a sound is always heard in full, by itself or because the visitor `asked` for it. */
export const leads = (name: SoundName | Worded, asked = false) => asked || LEADS.has(name);
/** What is heard for as long as the visitor has a hand in it: in full as well, though it is a loop. */
export const HELD: ReadonlySet<LoopName> = new Set(['purr']);
/** How far the others dip under a lead that is this loud, and less under a softer one. */
const DIP = { by: 0.45, loud: 0.25 } as const;

/**
 * Whoever calls out or complains of their own accord, by chance or all at once: the same sound again
 * within `AGAIN` s is one of too many, the more there were the softer. Anything else that comes again
 * is a beat, or is spaced where it is made.
 */
const CALLS: ReadonlySet<string> = new Set<ShotName | 'shout'>([
  'bark',
  'howl',
  'meow',
  'mrr',
  'moo',
  'coo',
  'quack',
  'chirp',
  'twitter',
  'rooster',
  'gecko',
  'greeting',
  'grumble',
  'laugh',
  'kids',
  'cough',
  'cheer',
  'squeal',
  'vendorCall',
  'shout',
  'creak',
  'rattle',
  'skitter',
]);
const AGAIN = 4;
/** All steps are one kind, and all shouts. */
const kindOf = (name: SoundName | Worded) =>
  name.startsWith('step') ? 'step' : name.startsWith('shout:') ? 'shout' : name;
/** With less than this left of it, a sound would only thicken the others: it isn't played at all. */
const LOST = 0.25;

/**
 * A single sound: from when to when it is heard, s, how loud, how loud it is by itself, and until when
 * it leads, if it does.
 */
export type Voice = {
  readonly kind: string;
  readonly from: number;
  to: number;
  readonly gain: number;
  readonly alone: number;
  readonly lead?: number;
};

export class Balance {
  /** The families that are heard now, as loud as they came out. */
  private beds: readonly Bed[] = [];
  private voices: Voice[] = [];

  /** The loops as they are heard together. None is left out, however soft: a tune would begin anew. */
  loops(levels: ReadonlyMap<LoopName, Level>): Map<LoopName, Level> {
    const families = new Map<Family, Bed[]>();
    for (const [name, { gain }] of levels) {
      if (gain <= 0 || HELD.has(name)) continue;
      const own = families.get(FAMILY[name]);
      if (own) own.push({ loud: gain, covers: 1 });
      else families.set(FAMILY[name], [{ loud: gain, covers: 1 }]);
    }
    const standing = new Map(
      [...families].map(([family, own]) => [
        family,
        {
          loud: STANDING[family] * Math.hypot(...own.map(({ loud }) => loud)),
          covers: COVERS[family] ?? 1,
        },
      ]),
    );
    const all = [...standing.values()];
    const beds = new Map<Family, Bed>();
    const out = new Map<LoopName, Level>();
    for (const [name, level] of levels) {
      const family = FAMILY[name];
      let { gain } = level;
      if (gain > 0 && !HELD.has(name)) {
        if (family !== 'rain') gain *= among({ loud: gain, covers: 1 }, families.get(family)!);
        const { covers } = standing.get(family)!;
        gain *= among(standing.get(family)!, all);
        beds.set(family, { loud: Math.hypot(beds.get(family)?.loud ?? 0, gain), covers });
      }
      out.set(name, { ...level, gain });
    }
    this.beds = [...beds.values()];
    return out;
  }

  /**
   * Make room for a single sound from `from` on, for `seconds`: how loud it is among all the others, or
   * nothing if it would be lost among them. What the visitor `asked` for leads.
   */
  admit(
    name: SoundName | Worded,
    gain: number,
    from: number,
    seconds: number,
    asked = false,
  ): Voice | undefined {
    if (!(gain > 0)) return;
    const kind = kindOf(name);
    const to = from + seconds;
    let voice: Voice;
    if (leads(name, asked)) {
      const holds = Math.max(LEADS.get(name) ?? 0, asked ? ANSWER : 0);
      voice = { kind, from, to, gain, alone: gain, lead: Math.min(to, from + holds) };
    } else {
      let crowd = crowding(gain, this.beds);
      /** The loudest of each other kind: a flock that flies up is one sound, however many wings. */
      const others = new Map<string, number>();
      for (const other of this.voices) {
        // Ended before it began.
        if (other.to <= other.from) continue;
        if (other.kind === kind) {
          // One as loud as this counts in full.
          if (CALLS.has(kind) && Math.abs(from - other.from) < AGAIN)
            crowd += 2 * before(other.alone, gain);
        } else if (other.from <= from && from < (other.lead ?? other.to))
          others.set(other.kind, Math.max(others.get(other.kind) ?? 0, other.gain));
      }
      for (const loud of others.values()) crowd += before(loud, gain);
      const share = left(crowd);
      if (share < LOST) return;
      voice = { kind, from, to, gain: gain * share, alone: gain };
    }
    this.voices.push(voice);
    return voice;
  }

  /** How loud all that doesn't lead is from `now` on, s: at first, and at each change before `until`. */
  dips(now: number, until: number): { at: number; level: number }[] {
    this.voices = this.voices.filter(({ from, to }) => now < Math.max(to, from + AGAIN));
    const led = this.voices.flatMap(({ from, to, gain, lead }) =>
      lead === undefined ? [] : [{ from, to: Math.min(to, lead), gain }],
    );
    const turns = led.flatMap(({ from, to }) => [from, to]).filter((at) => now < at && at < until);
    return [now, ...turns.sort((a, b) => a - b)].map((at) => {
      const loud = led.map(({ from, to, gain }) => (from <= at && at < to ? gain : 0));
      return { at, level: 1 - DIP.by * clamp(Math.max(0, ...loud) / DIP.loud) };
    });
  }
}
