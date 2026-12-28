import type { FeatureInfo, Interaction, SoundingAgent, Surroundings } from '@atlas/renderer';
import { isPedalled, numberOf, type EmojiMood, type RuntimeLifeSounds } from '@atlas/shared';
import { castOf } from './bells';
import { crowed } from './chickens';
import { cheerOf } from './events';
import { FESTIVE_TAPS } from './festive/tables';
import type { LocalSounds } from './mix';
import type { ShotName } from './synth';

/** A sound that answers a click, and how fast to play it: faster is higher and smaller. */
export type Answer = {
  name: ShotName;
  /** The syllables of a `shout`. */
  words?: string;
  rate?: number;
  /** How loud, beside the usual 1. */
  gain?: number;
  /** When it starts, in seconds after the click. */
  after?: number;
  /** Kept up for so many seconds, over and over if need be, and then cut short. */
  seconds?: number;
  /** Whose voice it is, if not that of whoever was clicked: always the same take at the same pitch. */
  who?: number;
  /** Whose answer it is, if not that of whoever was clicked: only their own next one ends it. */
  by?: string;
  /** Where it comes from, if not from what was clicked: then it is heard as from so far off. */
  from?: { lng: number; lat: number };
};
/** A sound as it is played at some temper, in one or more parts. */
type Way = readonly Omit<Answer, 'name'>[];

const HORNS: Partial<Record<NonNullable<SoundingAgent['vehicle']>, Answer>> = {
  car: { name: 'carHorn' },
  motorcycle: { name: 'tricycleHorn', rate: 1.2 },
  tricycle: { name: 'tricycleHorn' },
  jeepney: { name: 'jeepHorn' },
  van: { name: 'carHorn', rate: 0.92 },
  bus: { name: 'truckHorn' },
  truck: { name: 'truckHorn', rate: 0.9 },
  bicycle: { name: 'bikeBell' },
  pedicab: { name: 'bikeBell', rate: 0.92 },
  golfcart: { name: 'bikeBell', rate: 0.85 },
  ambulance: { name: 'ambulanceCall' },
  police: { name: 'policeWhoop' },
  firetruck: { name: 'fireHorn' },
  garbagetruck: { name: 'truckHorn', rate: 0.9 },
  roller: { name: 'carHorn', rate: 0.8 },
  linetruck: { name: 'truckHorn' },
  towtruck: { name: 'truckHorn', rate: 1.05 },
  tractor: { name: 'truckHorn', rate: 1.15 },
  harvester: { name: 'truckHorn', rate: 1.05 },
  bulldozer: { name: 'truckHorn', rate: 0.8 },
  excavator: { name: 'truckHorn', rate: 0.85 },
  mixertruck: { name: 'truckHorn', rate: 0.95 },
  dumptruck: { name: 'truckHorn', rate: 0.95 },
  grader: { name: 'truckHorn', rate: 0.82 },
  container: { name: 'truckHorn', rate: 0.78 },
  forklift: { name: 'carHorn', rate: 1.15 },
};
/** What is steel all over: with nobody in it, it only clanks. */
const STEEL: ReadonlySet<string> = new Set(['tractor', 'harvester', 'bulldozer', 'excavator', 'dumptruck', 'grader', 'roller']); // prettier-ignore
const BIRDS: Record<NonNullable<SoundingAgent['bird']>['species'], Answer> = {
  maya: { name: 'chirp' },
  swallow: { name: 'twitter' },
  pigeon: { name: 'coo' },
  duck: { name: 'quack' },
  egret: { name: 'egretCroak' },
  bat: { name: 'batScold' },
};
/**
 * What lies or stands about where the city works, as if the visitor knocked on it or set foot in it:
 * also with nobody there, so none of it is the sound of work.
 */
const WORKS: Partial<Record<NonNullable<SoundingAgent['works']>['kind'], Answer>> = {
  lot: { name: 'knock' },
  building: { name: 'knock' },
  hut: { name: 'knock' },
  blocks: { name: 'knock', rate: 1.3 },
  bars: { name: 'clank' },
  crane: { name: 'clank', rate: 0.8 },
  mixer: { name: 'clank', rate: 0.65 },
  sand: { name: 'stepEarth' },
  gravel: { name: 'stepGravel' },
  soil: { name: 'stepEarth' },
  pit: { name: 'stepEarth' },
  sack: { name: 'bagThud', gain: 0.5 },
  dump: { name: 'bagThud', gain: 0.6 },
  // Glass and plastic underfoot, and the marks of tires.
  shards: { name: 'stepGravel', rate: 1.2 },
  skid: { name: 'stepAsphalt' },
};
/** The birds that burst out of a tapped tree are heard like any that take off (flights.ts). */
const PLACES: Record<
  Exclude<
    Interaction['kind'],
    | 'agent'
    | 'crown'
    | 'folklore'
    | 'procession'
    | 'tree'
    | 'knock'
    | 'bell'
    | 'lamp'
    | 'outage'
    | 'roofing'
    | 'billboard'
    | 'stands'
    | 'nightlife'
    | 'fire'
    | 'drain'
    | 'pet'
    | 'lift'
    | 'land'
    | 'gust'
    | 'cloud'
    | 'raincloud'
    | 'letout'
    | 'farm'
    | 'falls'
    | 'signal'
    | 'flashlight'
    | 'crow'
    | 'festive'
    | 'sparks'
    | 'slap'
    | 'cheers'
  >,
  Answer
> = {
  carnival: { name: 'rideBell' },
  candle: { name: 'flame' },
  firework: { name: 'launch' },
  rice: { name: 'grains' },
  water: { name: 'plop' },
  // It is shallow: a flat splash, and no plop.
  flood: { name: 'splash', rate: 0.85, gain: 0.9 },
  bed: { name: 'stepMud' },
  grass: { name: 'swish' },
};

/**
 * A burst of arcs at a line that is down, by how loud it is, 0-1: about two in five crackle, the
 * others snap, and the smallest of those are hardly heard.
 */
const arcOf = (loud: number): Answer =>
  loud > 0.68
    ? { name: 'arc', rate: 1.25 - 0.35 * loud, gain: loud ** 2 }
    : { name: 'snap', rate: 1.2 - 0.4 * loud, gain: 0.3 + loud };

/** A sheet of iron on a roof: loose at one edge, then off, and down; and stones on the tarp over the hole. */
const ROOFING: Record<Extract<Interaction, { kind: 'roofing' }>['did'], Answer> = {
  flaps: { name: 'sheetRattle', rate: 1.1, gain: 0.8 },
  tears: { name: 'sheetRattle', rate: 0.85 },
  lands: { name: 'sheetClang' },
  weighs: { name: 'thump', rate: 1.25, gain: 0.45 },
};

/** The tarp of a billboard: it flaps, tears off its frame, and comes down in a heap. */
const BILLBOARD: Record<Extract<Interaction, { kind: 'billboard' }>['did'], Answer> = {
  flaps: { name: 'tarpFlap', rate: 0.8, gain: 1.1 },
  tears: { name: 'tarpPull', rate: 0.7, gain: 1.4 },
  lands: { name: 'tarpFlap', rate: 0.6, gain: 1.2 },
};

/** What stands on a map that leans: a gate that is rattled has a dog behind it. */
const STANDS: Record<Extract<Interaction, { kind: 'stands' }>['of'], readonly Answer[]> = {
  gate: [{ name: 'gate' }, { name: 'bark', after: 0.5, gain: 0.6 }],
  wall: [{ name: 'knock', rate: 0.8 }],
  fence: [{ name: 'gate', rate: 1.25, gain: 0.7 }],
  hedge: [{ name: 'swish' }],
  court: [{ name: 'bounce' }],
  pumps: [{ name: 'clank', rate: 1.2 }],
  roof: [{ name: 'clank', rate: 0.9 }],
};

/** Glasses, a laugh, coals that flare up, a horn that is pressed; at an empty table a knock on its top. */
const NIGHTLIFE: Record<Extract<Interaction, { kind: 'nightlife' }>['of'], readonly Answer[]> = {
  table: [
    { name: 'pots', rate: 1.5, gain: 0.6 },
    { name: 'laugh', after: 0.45 },
  ],
  empty: [{ name: 'knock', rate: 1.25, gain: 0.7 }],
  guest: [{ name: 'greeting' }],
  waiter: [{ name: 'greeting' }],
  grill: [{ name: 'steam', rate: 1.35, gain: 0.6 }],
  bike: [{ name: 'tricycleHorn', rate: 1.2 }],
};

/** What is begun at a rice farm: water, a plow in the mud, seedlings, blades, sickles and fire. */
const FARM: Record<Extract<Interaction, { kind: 'farm' }>['step'], readonly Answer[]> = {
  water: [{ name: 'gate' }, { name: 'splash', after: 0.5, rate: 0.8, gain: 0.6 }],
  plow: [{ name: 'moo' }, { name: 'squelch', after: 0.9 }, { name: 'squelch', after: 1.6, rate: 0.9 }], // prettier-ignore
  plant: [0, 0.35, 0.8].map((after, i) => ({ name: 'seedling', after, rate: 1 + 0.06 * i, gain: 1.4 })), // prettier-ignore
  green: [{ name: 'swish' }],
  gold: [
    { name: 'swish', rate: 0.85 },
    { name: 'twitter', after: 0.5, gain: 0.5 },
  ],
  harvest: [0, 0.45, 0.95].map((after, i) => ({ name: 'sickle', after, rate: 1 + 0.05 * i, gain: 1.4 })), // prettier-ignore
  burn: [{ name: 'ignite', gain: 0.6, rate: 0.9 }],
};

/** What breaks in a house on fire: a beam, or the glass of a window. */
const BLAZE: Record<Extract<Interaction, { kind: 'fire' }>['did'], Answer> = {
  // It takes hold: a gust of flame, and the first window goes.
  catches: { name: 'ignite' },
  cracks: { name: 'timber' },
  bursts: { name: 'glass' },
};

/** A storm drain: a clogged one comes loose, dry leaves are raked out of it, or something drops into it. */
const DRAIN: Record<Extract<Interaction, { kind: 'drain' }>['did'], Answer> = {
  cleared: { name: 'gurgle' },
  raked: { name: 'broom', rate: 1.1, gain: 0.7 },
  plop: { name: 'plop', rate: 0.8 },
};

/** A wave against a wall, the harder the lower; a fence or a gate rattles a little too. */
const slapOf = (force: number): Answer => ({
  ...{ name: 'splash', rate: 0.95 - 0.3 * force, gain: 0.25 + 0.6 * force },
});
/** The houses of a block, each time a little different; a few of them are not as loud as many. */
const cheersOf = (houses: number): Answer => ({ name: 'cheer', gain: Math.min(0.75, 0.3 + 0.09 * houses) }); // prettier-ignore

/** The horn at whoever keeps poking the driver, who is annoyed, then angry, then furious. */
const HONKS: readonly Way[] = [
  [{ seconds: 0.3 }, { after: 0.42, seconds: 0.5 }],
  [0, 0.24, 0.48].map((after) => ({ after, seconds: 0.16 })),
  // Leaning on it: one horn fills the pauses of the other.
  [
    { seconds: 1.5, gain: 0.5 },
    { after: 0.37, seconds: 1.13, gain: 0.5 },
  ],
];
/** The horn in fog says "I am here", to nobody in particular: two short taps, and soft. */
const FOG_TAPS: Way = [
  { seconds: 0.14, gain: 0.6 },
  { after: 0.28, seconds: 0.18, gain: 0.5 },
];
/** What can be tapped so. A bell or a siren cut short would only be a click. */
const TAPPED: ReadonlySet<ShotName> = new Set(['carHorn', 'tricycleHorn', 'jeepHorn', 'truckHorn']);
export const fogHorn = (horn: Answer): Answer[] =>
  TAPPED.has(horn.name) ? FOG_TAPS.map((part) => ({ ...horn, ...part })) : [{ ...horn, gain: 0.5 }];
const BARKS: readonly Way[] = [
  [{ seconds: 1.4, rate: 1.05 }],
  [{ seconds: 2.1, rate: 1.1 }],
  [{ seconds: 2.8, rate: 1.15 }],
];
const GRUMBLES: readonly Way[] = [
  [{ gain: 0.8 }],
  [{ rate: 1.07 }],
  // All in one breath.
  [{ gain: 1.2, rate: 1.15, seconds: 1.55 }],
];
/** The sound as it is while they are friendly, and past that the way their temper has it. */
const inTemper = (sound: Answer, ways: readonly Way[], temper = 0): Answer[] =>
  (ways[Math.min(temper, ways.length) - 1] ?? [{}]).map(({ rate = 1, ...part }) => ({
    ...sound,
    ...part,
    rate: rate * (sound.rate ?? 1),
  }));

/** What a gust goes through is heard from this share of its way on, s after it set off, and how loud. */
const RUSTLE = { from: 0.15, trees: 0.5, blades: 0.3, gain: 0.5 } as const;

/**
 * How full a crown is when its leaves drown out its boughs, how loud a bare one still rustles, and how
 * loud a bough creaks: that of a bare one, and one that gives way.
 */
const CROWN = { full: 0.7, least: 0.25, bough: 0.8, gives: 2 } as const;
/** A shaken tree: its leaves, as many as are on, and the creak of the boughs that are bare. */
function shaken(leaves: number, creaks = false): Answer[] {
  const rustle = Math.min(1, Math.max(CROWN.least, leaves / CROWN.full));
  // One of them is about to break off.
  const bare = creaks ? CROWN.gives : 1 - leaves / CROWN.full;
  return [
    { name: 'shake', ...(rustle < 1 && { gain: rustle }) },
    ...(bare > 0.2 ? [{ name: 'creak', gain: CROWN.bough * bare, after: 0.1 } as const] : []),
  ];
}

/** The drops off a wet tree that is shaken, s after the click; what drips by itself is softer. */
const PATTER = [0.35, 0.44, 0.55, 0.62, 0.75, 0.92] as const;

/** Gust upon gust, or puff upon puff, they are quieter, or they would be a storm. */
const spent = (again: number) => Math.max(0.4, 0.75 ** again);

/** What falls out of a cloud that rains as it closes again: s after the click, how loud and how fast. */
const DROPS = [
  [0.8, 2, 1],
  [1.15, 1.4, 1.3],
] as const;

/** The strokes of a church's bell, s after the click, and how loud: the others still ring on. */
const STROKES = [
  [0, 1],
  [0.9, 0.7],
  [1.8, 0.6],
] as const;
/** The take of `knock` (touch.ts) with three quick raps, for whoever knocks again. */
const QUICK = 1;

/** Kinds of building that are sheet iron on steel. */
const IRON = /=(fuel|warehouse|industrial|hangar)$/;

/** The building it is, or is a part of: a tower rings its church's bell. */
export const buildingOf = ({ id, parentId }: Pick<FeatureInfo, 'id' | 'parentId'>) =>
  parentId ?? id;

/** A church's bell is always the same one, on the same note. */
const ownBell = (id: string) => ({ who: numberOf(id), rate: castOf(id) });

/** What a vehicle, a train or an animal says for itself; nothing while parked. */
export function voiceOf(agent: SoundingAgent): Answer | undefined {
  const { kind, vehicle } = agent;
  if (agent.parked) return;
  if (kind === 'dog') return { name: 'bark' };
  if (kind === 'cat') return { name: 'meow' };
  if (kind === 'train') return { name: 'trainHorn' };
  if (kind === 'bird') return agent.bird && BIRDS[agent.bird.species];
  if (kind === 'vehicle') return vehicle && HORNS[vehicle];
}

/** What a street vendor calls with: a few swings of their own bell, or the words of the pack. */
export function calledOut(
  { peddler, inspectionId = 0 }: SoundingAgent,
  { bellRingers, shouts }: LocalSounds,
): Answer | undefined {
  if (bellRingers?.has(peddler!.id)) return { name: 'vendorBell', who: 2 + (inspectionId & 1) };
  const words = shouts?.get(peddler!.id);
  return words ? { name: 'shout', words } : undefined;
}

/** What whoever comes to a window has to say, `after` so many s. */
function atWindow(mood: EmojiMood, temper: number, after: number, who: number): Answer[] {
  // A classroom's worth of children looks up from its books.
  if (mood === 'study') return [{ name: 'kids', after, who, gain: 0.7 }];
  // The made dog's yawn, slowed down, is a sleepy neighbor's.
  const said: Answer[] = temper
    ? inTemper({ name: 'grumble' }, GRUMBLES, temper)
    : [mood === 'sleepy' || mood === 'yawn' ? { name: 'yawn', rate: 0.6 } : { name: 'greeting' }];
  return said.map((sound) => ({ ...sound, after, who }));
}

/** What answers a click, if anything on the map did: one sound, or several in turn. */
/** What a waterfall answers, from so much water on. */
const FALLS: readonly [number, Answer[]][] = [
  [
    0.6,
    [
      { name: 'pour', rate: 0.75 },
      { name: 'splash', after: 0.12, rate: 0.7 },
    ],
  ],
  [0.16, [{ name: 'splash' }, { name: 'drip', after: 0.5, gain: 0.6 }]],
  [0, [0, 0.42, 1.1].map((after, i) => ({ name: 'drip', after, gain: 0.8, rate: 1 + 0.08 * i }))],
];
export function answer(
  tap: Interaction,
  local: LocalSounds = {},
  { rain, event, past }: Partial<Pick<Surroundings, 'rain' | 'event' | 'past'>> = {},
): Answer[] {
  if (tap.kind === 'folklore') return [{ name: tap.figure === 'ghost' ? 'ghost' : 'screech' }];
  if (tap.kind === 'procession') return [{ name: cheerOf(event) }];
  if (tap.kind === 'festive') return [...FESTIVE_TAPS[tap.of]];
  if (tap.kind === 'tree') return [];
  if (tap.kind === 'signal') return past ? [] : signalOf(tap.went);
  if (tap.kind === 'flashlight') return [{ name: 'torch', who: tap.on ? 1 : 0 }];
  if (tap.kind === 'crow') {
    const { woken, seed } = tap;
    const said = woken
      ? atWindow(woken.mood, woken.mood === 'angry' ? 2 : 0, woken.comes, seed)
      : [];
    return [...crowed(tap), ...said.map((sound) => ({ ...sound, by: `yard/${seed}` }))];
  }
  if (tap.kind === 'lamp' || tap.kind === 'outage') return past ? [] : powerOf(tap);
  if (tap.kind === 'roofing') return past ? [] : [ROOFING[tap.did]];
  if (tap.kind === 'billboard') return past ? [] : [BILLBOARD[tap.did]];
  if (tap.kind === 'stands') return past ? [] : [...STANDS[tap.of]];
  if (tap.kind === 'nightlife') return [...NIGHTLIFE[tap.of]];
  if (tap.kind === 'fire') return past ? [] : [BLAZE[tap.did]];
  if (tap.kind === 'drain') return [DRAIN[tap.did]];
  if (tap.kind === 'sparks') return [arcOf(tap.loud)];
  if (tap.kind === 'slap')
    return [
      slapOf(tap.force),
      ...(tap.fence ? [{ name: 'gate', gain: 0.35 * tap.force, after: 0.05 } as const] : []),
    ];
  if (tap.kind === 'cheers') return past ? [] : [cheersOf(tap.houses)];
  if (tap.kind === 'gust') {
    const { from, trees, blades, gain } = RUSTLE;
    return [
      { name: 'whoosh', gain: spent(tap.again) },
      ...(tap.trees > from ? [{ name: 'shake', after: trees, gain } as const] : []),
      ...(tap.blades > from ? [{ name: 'swish', after: blades, gain } as const] : []),
    ];
  }
  // The dry leaves on the floor of a wood crackle over the blades.
  if (tap.kind === 'grass' && tap.leaves)
    return [{ name: 'swish' }, { name: 'shake', gain: 0.8 * tap.leaves }];
  if (tap.kind === 'crown') {
    // What still sat in a wet tree comes down with its leaves.
    const drops = PATTER.map((after) => ({ name: 'drip', after, gain: 2 }) as const);
    return [...shaken(tap.leaves, tap.creaks), ...(tap.drips ? drops : [])];
  }
  if (tap.kind === 'cloud') {
    const gain = spent(tap.again);
    const drops = DROPS.map(([after, loud, rate]): Answer => {
      return { name: 'drip', after, gain: loud * gain, rate };
    });
    return [{ name: 'waft', gain }, ...(tap.rains ? drops : [])];
  }
  if (tap.kind === 'farm') return past ? [] : [...FARM[tap.step]];
  // The bell of the school, and the children who have waited for it. Not every church has one.
  if (tap.kind === 'letout') {
    if (past) return [];
    if (tap.of === 'school')
      return [{ name: 'schoolBell' }, { name: 'cheer', after: 1.6, gain: 0.5, rate: 1.25 }, { name: 'kids', after: 2.8 }]; // prettier-ignore
    const bell = tap.bell;
    return bell ? STROKES.map(([after, gain]) => ({ name: 'bell', ...ownBell(bell), after, gain })) : []; // prettier-ignore
  }
  // It comes with a breath of air and its first drops, before the rain itself is heard, and goes
  // with a lighter breath and the last one.
  if (tap.kind === 'raincloud')
    return tap.comes
      ? [
          { name: 'waft', gain: 0.8 },
          { name: 'drip', after: 0.3, gain: 1.6 },
          { name: 'drip', after: 0.5, gain: 1.8, rate: 1.25 },
        ]
      : [
          { name: 'waft', gain: 0.6, rate: 1.2 },
          { name: 'drip', after: 0.75, gain: 1.4, rate: 1.1 },
        ];
  // Drops off the rock, a splash, or a whole river that comes down.
  if (tap.kind === 'falls') return FALLS.find(([from]) => tap.flow >= from)![1];
  if (tap.kind === 'water' && tap.muddy)
    return [
      { name: 'plop', rate: 0.8 },
      { name: 'squelch', after: 0.18, gain: 0.4, rate: 0.85 },
    ];
  if (tap.kind === 'bell') {
    const bell: Answer = { name: 'bell', ...ownBell(buildingOf(tap.feature)) };
    return past ? [] : STROKES.map(([after, gain]) => ({ ...bell, after, gain }));
  }
  if (tap.kind === 'knock') {
    const { visitor, feature } = tap;
    // A roof on posts or a shed of sheet iron rings where a house's door is wood.
    const iron: Answer | false = IRON.test(feature.kind ?? '') && {
      name: 'clank',
      rate: 0.7,
      gain: 0.6,
    };
    if (!visitor) return [iron || { name: 'knock' }];
    const { mood, temper, comes } = visitor;
    const who = numberOf(buildingOf(feature));
    return [
      // They come sooner each time, which ends the knocking.
      iron || { name: 'knock', ...(temper > 0 && { who: QUICK, rate: 1.25, seconds: comes }) },
      ...atWindow(mood, temper, comes, who),
    ];
  }
  if (tap.kind === 'pet' || tap.kind === 'lift' || tap.kind === 'land') return handled(tap);
  if (tap.kind !== 'agent') return [PLACES[tap.kind]];
  const { agent, reply } = tap;
  const { kind, vehicle, peddler } = agent;
  // A kite flaps, as slowly as a large bird, unless it flies a loop for it.
  const { loops } = reply ?? {};
  const loop: Answer[] =
    loops === undefined ? [] : [{ name: 'kiteLoop', ...(loops && { after: loops }) }];
  if (agent.kite) return loop.length ? loop : [{ name: 'wingsBroad', rate: 0.75, gain: 0.5 }];
  const thing = agent.works && WORKS[agent.works.kind];
  if (thing) return [thing];
  if (agent.line || (agent.prop && agent.prop !== 'event')) return loop;
  if (kind === 'boat' && vehicle === 'motorboat' && !agent.event)
    return inTemper({ name: 'carHorn', rate: 0.8 }, HONKS, reply?.temper);
  if (kind !== 'person' && kind !== 'boat' && vehicle !== 'cart') return callOf(tap);
  // One that bathes heaves itself over, and is heard as it does (wild.ts `Cues`).
  if (vehicle === 'carabao') return agent.known === 'bathers' ? [] : [{ name: 'moo' }];
  // A child's voice is higher.
  const rate = agent.people?.[0]?.figure === 'child' ? 1.4 : 1;
  if (reply?.temper) return inTemper({ name: 'grumble', rate }, GRUMBLES, reply.temper);
  // In the rain an open cart sells nothing.
  const sale: Answer[] = (rain ?? 0) < 0.5 ? [{ name: 'coins' }] : [];
  // Whoever is under a tarp pushes it up from below.
  if (vehicle === 'cart') return agent.tarp ? [{ name: 'tarpFlap' }] : sale;
  if (agent.event) return [{ name: cheerOf(event) }];
  // An oar's slap would pass for the net: a boat that fishes only rocks, and whoever fishes keeps
  // their voice down.
  if (agent.known === 'net-fishing' || agent.known === 'lamp-fishing')
    return [kind === 'boat' ? { name: 'haul' } : { name: 'greeting', rate, gain: 0.7 }];
  if (kind === 'boat') return [{ name: 'splash' }];
  if (peddler) {
    const call = calledOut(agent, local);
    if (call) return [call];
    if (peddler.prop === 'chest-tray') return [{ name: 'takatak' }];
    if (peddler.prop === 'fry-cart' || peddler.prop === 'flatbed-cart') return sale;
  }
  return [{ name: 'greeting', rate }, ...loop];
}

/** What is heard of whoever is petted, picked up or set down; a cat's purr goes on by itself (mix.ts). */
function handled({
  kind,
  agent,
  water,
}: Extract<Interaction, { kind: 'pet' | 'lift' | 'land' }>): Answer[] {
  // It stretches, half asleep already.
  if (kind === 'pet')
    return agent.kind === 'dog' ? [{ name: 'dogYawn', rate: 1.2, gain: 0.6 }] : [];
  // The heavier, the lower.
  const rate = agent.vehicle ? 0.75 : agent.people?.[0]?.figure === 'child' ? 1.3 : 1;
  // They have to fall there first.
  if (water) return [{ name: 'plop', rate: 0.8 * rate, after: 0.2 }];
  return [{ name: kind === 'lift' ? 'lift' : 'thump', rate }];
}

/** What happened without anyone's click, by what it carries as far as: nothing for the rest. */
export function byItself(tap: Interaction): ShotName | undefined {
  if (tap.kind === 'signal') return tap.went === 'mended' ? 'flasher' : undefined;
  if (tap.kind === 'sparks') return arcOf(tap.loud).name;
  if (tap.kind === 'roofing') return ROOFING[tap.did].name;
  if (tap.kind === 'billboard') return BILLBOARD[tap.did].name;
  if (tap.kind === 'fire') return BLAZE[tap.did].name;
  if (tap.kind === 'slap') return 'splash';
  if (tap.kind === 'cheers') return 'cheer';
  return tap.kind === 'outage' && tap.cause === 'storm' ? 'bang' : undefined;
}

/** The houses that the light comes back to, farther and farther off: when, how loud, and how fast. */
const FLICKER = (
  [
    [0.3, 0.45, 1.12],
    [1.25, 0.32, 0.94],
    [2.3, 0.2, 1.2],
  ] as const
).map(([after, gain, rate]): Answer => ({ name: 'ballast', after, gain, rate }));

/** A streetlight that is switched, or a brownout that begins or ends, and what the neighbors say. */
function powerOf(tap: Extract<Interaction, { kind: 'lamp' | 'outage' }>): Answer[] {
  if (tap.kind === 'lamp')
    return [{ name: 'lampSwitch' }, ...(tap.on ? [{ name: 'ballast', after: 0.05 } as const] : [])];
  // A line that comes down is dark a moment later (power.ts `FLARE`).
  const late = tap.on && tap.cause === 'storm' ? 0.25 : 0;
  const voices: Answer = tap.on
    ? { name: 'aww', after: 0.35 + 2 * late }
    : { name: 'cheer', gain: 0.6, after: 0.6 };
  return [
    ...(late ? [{ name: 'bang' } as const] : []),
    { name: tap.on ? 'clunk' : 'hum', ...(late && { after: late }) },
    // The light flickers in one house after another before it stays.
    ...(tap.on ? [] : FLICKER),
    ...(tap.crowd ? [voices] : []),
  ];
}

/** A traffic light that is pressed, and what its controller makes of it (life/signals.ts). */
function signalOf(went: Extract<Interaction, { kind: 'signal' }>['went']): Answer[] {
  switch (went) {
    case 'changed':
      return [{ name: 'button' }, { name: 'relay', after: 0.45 }];
    case 'busy':
      return [{ name: 'button', gain: 0.7 }];
    // Its button is dead at once, and stays so.
    case 'broke':
      return [{ name: 'falter' }];
    case 'dead':
      return [];
    case 'mended':
      return [{ name: 'relay' }, { name: 'hum', rate: 1.3, gain: 0.5, after: 0.08 }];
  }
}

/** How a vehicle, a train or an animal answers, by how it took the click. */
function callOf({ agent, reply }: Extract<Interaction, { kind: 'agent' }>): Answer[] {
  const { kind, vehicle } = agent;
  const { mood, temper } = reply ?? {};
  // Parked, it can only sound its alarm, but for one that is at work with its lights on.
  if (kind === 'vehicle' && agent.parked && mood === 'hush') return [{ name: 'keyFob' }];
  if (kind === 'vehicle' && agent.parked && reply && !isPedalled(vehicle))
    return [(agent.beacon && vehicle && HORNS[vehicle]) || { name: 'alarm' }];
  // One that is left on the field for the night, or in its yard, has nobody in it.
  if (agent.parked && vehicle && STEEL.has(vehicle)) return [{ name: 'clank', gain: 0.5 }];
  // A sleeping dog wakes with a yawn.
  if (kind === 'dog' && agent.resting && !temper) return [{ name: 'dogYawn' }];
  if (kind === 'cat' && mood === 'scared') return [{ name: 'hiss' }];
  const voice = voiceOf(agent);
  if (!voice) return [];
  // Its wings are heard as it takes off (flights.ts).
  if (kind === 'bird' && mood === 'scared') return [{ ...voice, after: 0.15 }];
  if (kind === 'vehicle') return inTemper(voice, HONKS, temper);
  return kind === 'dog' ? inTemper(voice, BARKS, temper) : [voice];
}

/** One in so many who are cold is heard to shiver. */
const SHIVERS = 3;
/** What is heard when a mood shows over an agent's head (its bubble), clicked or not. */
export function moodSound(agent: SoundingAgent): Answer | undefined {
  const mood = agent.emoji?.mood;
  if ((mood === 'cold' || mood === 'chilly') && agent.kind === 'person') {
    if (numberOf(agent.emoji!.id) % SHIVERS) return;
    return { name: 'shiver', ...(agent.people?.[0]?.figure === 'child' && { rate: 1.25 }) };
  }
  // The visitor's flashlight has found it, and it wonders.
  if (mood === 'scared' && (agent.rest === 'hop' || agent.rest === 'stare')) return { name: 'mrr' };
  // Whoever looks for a bay, or has just found one, keeps their hands off the horn.
  if (mood === 'honk' && agent.parking) return;
  // Someone leans out of a jeepney and calls for passengers.
  if (mood === 'calling') return { name: 'greeting', rate: 0.9 };
  if (mood === 'honk' || mood === 'bark') return voiceOf(agent);
  if (agent.kind === 'cat' && (mood === 'scared' || mood === 'hungry')) return voiceOf(agent);
}

/** What a landmark sounds when its facts open. */
export function landmarkSound(
  { id, class: cls }: Pick<FeatureInfo, 'id' | 'class'>,
  { bells, market }: RuntimeLifeSounds = {},
): Answer | undefined {
  if (bells?.places.includes(id)) return { name: 'bell', ...ownBell(id) };
  if (market?.places.includes(id)) return { name: 'vendorCall' };
  if (cls === 'building_school') return { name: 'schoolBell' };
  if (cls === 'building_market' || cls === 'building_station') return { name: 'chime' };
}
