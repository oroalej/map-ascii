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
  work: ['generator', 'roller', 'mixer', 'beeper', 'hydraulics', 'winch', 'buzz'],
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
  ['bell', 1.5],
  ['schoolBell', 2],
  ['burst', 1.2],
  ['bang', 1.2],
  ['skid', 1.5],
  ['bump', 1.5],
  ['limbFall', 2],
  ['timber', 2],
  ['sheetClang', 1],
  ['clunk', 1],
  ['relay', 1],
  ['countdown', 9],
  ['newYearRoar', 5],
]);
/** An answer to a click leads as well, for this long. */
const ANSWER = 2;
/** How far the others dip under a lead that is this loud, and less under a softer one. */
const DIP = { by: 0.45, loud: 0.25 } as const;

/**
 * What comes in beats, or from several at once by nature, and is spaced where it is made: the last of
 * its own never takes room from the next. All steps are one kind.
 */
const SERIES: ReadonlySet<string> = new Set<ShotName | 'step'>([
  'step',
  'flasher',
  'carAlarm',
  'jeepHorn',
  'tricycleHorn',
  'carHorn',
  'truckBell',
  'hammering',
  'reverseBeep',
  'backBeep',
  'bounce',
  'takatak',
  'wingsSmall',
  'wingsPigeon',
  'wingsBroad',
  'wingsFlock',
  'flockRush',
  'paradeStamp',
  'potBang',
  'torotot',
  'tarpPull',
  'snap',
]);
const kindOf = (name: SoundName | Worded) =>
  name.startsWith('step') ? 'step' : name.startsWith('shout:') ? 'shout' : name;
/** Any other sound that is heard again within so many s is one of too many, the more the softer. */
const AGAIN = 4;
/** With less than this left of it, a sound would only thicken the others: it isn't played at all. */
const LOST = 0.25;

/** A single sound: from when to when it is heard, s, how loud, and until when it leads, if it does. */
export type Voice = {
  readonly kind: string;
  readonly from: number;
  to: number;
  readonly gain: number;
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
      if (gain <= 0) continue;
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
      if (gain > 0) {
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
    const kind = kindOf(name);
    const to = from + seconds;
    const holds = Math.max(LEADS.get(name) ?? 0, asked ? ANSWER : 0);
    let voice: Voice = { kind, from, to, gain, lead: Math.min(to, from + holds) };
    if (!holds) {
      const series = SERIES.has(kind);
      let crowd = crowding(gain, this.beds);
      for (const other of this.voices) {
        if (other.kind === kind) {
          if (!series && Math.abs(from - other.from) < AGAIN) crowd++;
        } else if (other.from <= from && from < (other.lead ?? other.to))
          crowd += before(other.gain, gain);
      }
      const share = left(crowd);
      if (share < LOST) return;
      voice = { kind, from, to, gain: gain * share };
    }
    this.voices.push(voice);
    return voice;
  }

  /** How loud all that doesn't lead is at `now`, s, 0-1. */
  under(now: number): number {
    this.voices = this.voices.filter(({ from, to }) => now < Math.max(to, from + AGAIN));
    let loud = 0;
    for (const { from, to, gain, lead = from } of this.voices)
      if (from <= now && now < Math.min(to, lead)) loud = Math.max(loud, gain);
    return 1 - DIP.by * clamp(loud / DIP.loud);
  }
}
