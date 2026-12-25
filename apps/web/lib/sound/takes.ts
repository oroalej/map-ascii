import { FESTIVE_TAKES } from './festive/tables';
import type { LoopName, SoundName } from './synth';

/** What people wear, and the footfalls each makes: no two of someone's steps are quite the same. */
export const SHOES = ['slippers', 'sneakers'] as const;
export const FEET = 4;
const FOOTFALLS = SHOES.length * FEET;

/** The whistles of those who direct the traffic, and how many ways each is blown (whistles.ts). */
export const WHISTLES = 4;
export const BREATHS = 2;

/**
 * How many takes there are of each sound, so that no two dogs, horns or songs in a row are the
 * same. A take is another performance: a different dog, a different rhythm on the horn, the next
 * verse. What isn't here has one.
 */
const TAKES: Partial<Record<SoundName, number>> = {
  // Animals.
  bark: 4,
  meow: 3,
  chirp: 3,
  coo: 2,
  quack: 2,
  quacks: 3,
  gabble: 2,
  twitter: 2,
  rooster: 3,
  cluck: 3,
  cackle: 2,
  moo: 2,
  gecko: 2,
  yawn: 2,
  wingsSmall: 4,
  wingsFlock: 3,
  wingsPigeon: 4,
  wingsBroad: 3,
  wingsBat: 3,
  frogCroak: 4,
  frogPip: 3,
  frogHop: 2,
  egretCroak: 3,
  batChirp: 2,
  batFlurry: 3,
  batScold: 3,
  flock: 2,
  flockRush: 3,
  wallow: 3,
  snort: 3,
  // Horns and bells.
  jeepHorn: 4,
  tricycleHorn: 4,
  carHorn: 3,
  truckHorn: 3,
  bikeBell: 2,
  trainHorn: 2,
  ambulanceCall: 2,
  policeWhoop: 2,
  fireHorn: 2,
  airBrake: 2,
  // People.
  greeting: 4,
  kids: 4,
  vendorCall: 4,
  cheer: 3,
  viva: 3,
  amen: 2,
  // Two of a call, and two of the few swings that a click gets (taps.ts).
  vendorBell: 4,
  takatak: 2,
  coins: 3,
  broom: 2,
  pots: 3,
  whistle: 3,
  haltWhistle: WHISTLES * BREATHS,
  goWhistle: WHISTLES * BREATHS,
  bounce: 3,
  splash: 3,
  // Work on the streets.
  truckBell: 2,
  reverseBeep: 2,
  bagThud: 3,
  compactor: 2,
  jackhammer: 3,
  shovel: 3,
  hammering: 4,
  clank: 3,
  castNet: 3,
  haul: 3,
  lap: 3,
  grains: 3,
  // Weather, fireworks and what walks at night.
  thunder: 3,
  limbFall: 3,
  limbDrag: 3,
  sheetRattle: 3,
  sheetClang: 2,
  sputter: 2,
  crank: 2,
  restart: 2,
  hup: 3,
  arc: 3,
  burst: 3,
  launch: 2,
  creak: 3,
  rattle: 3,
  ghost: 2,
  screech: 2,
  // Work in the rice fields.
  gate: 3,
  squelch: 4,
  seedling: 4,
  sickle: 3,
  sweep: 3,
  // In a tree in flower.
  bees: 3,
  // In an empty lot.
  trimmer: 3,
  // Parking lots.
  backBeep: 3,
  carDoor: 3,
  // What answers a touch.
  plop: 3,
  shake: 3,
  swish: 2,
  whoosh: 2,
  kiteLoop: 2,
  knock: 3,
  grumble: 4,
  alarm: 2,
  // One that is set off, bar by bar; and what turns it off.
  carAlarm: 3,
  howl: 3,
  hiss: 2,
  aww: 2,
  relay: 2,
  falter: 2,
  mrr: 2,
  // Two halves each: a flasher's on and off, and a flashlight's.
  flasher: 2,
  torch: 2,
  shout: 3,
  scoop: 3,
  // Over market stalls in the rain.
  tarpPull: 4,
  tarpFlap: 3,
  tarpRain: 2,
  mm: 2,
  crack: 2,
  // Engines.
  tricycle: 3,
  motorcycle: 3,
  car: 2,
  diesel: 3,
  bus: 2,
  truck: 2,
  motorboat: 2,
  // Behind walls and in crowds.
  homes: 3,
  schoolyard: 2,
  lesson: 3,
  market: 2,
  crowd: 2,
  steps: 2,
  // One foot of each walker's pair of shoes (footsteps.ts).
  stepConcrete: FOOTFALLS,
  stepAsphalt: FOOTFALLS,
  stepTile: FOOTFALLS,
  stepWood: FOOTFALLS,
  stepGravel: FOOTFALLS,
  stepEarth: FOOTFALLS,
  stepGrass: FOOTFALLS,
  stepLeaves: FOOTFALLS,
  stepMud: FOOTFALLS,
  stepWet: FOOTFALLS,
  // In water one shoe sounds like another.
  stepWade: FEET,
  // Nature.
  rain: 2,
  wind: 2,
  gale: 2,
  leaves: 4,
  grass: 3,
  rice: 2,
  hedge: 2,
  kite: 2,
  skitter: 3,
  puddle: 3,
  jolt: 3,
  scatter: 3,
  water: 2,
  flood: 2,
  wade: 2,
  whirl: 2,
  generator: 2,
  crickets: 2,
  frogs: 2,
  // Songs.
  videoke: 4,
  hymn: 3,
  carnival: 2,
  musicBox: 3,
  devotees: 2,
  rosary: 2,
  openMass: 2,
  march: 2,
  drums: 2,
  ...FESTIVE_TAKES,
  // A line that is down.
  snap: 4,
  // A road accident.
  skid: 3,
  bump: 3,
};
/** How long one bar of a car's alarm lasts, s, by its take (alarms.ts, touch.ts `carAlarm`). */
export const ALARM_BARS = [1.5, 1.6, 1.4] as const;

/** The words of a shout make no difference to that. */
export const takesOf = (name: SoundName) => TAKES[name.split(':')[0] as SoundName] ?? 1;

/** Tunes whose takes are parts of one piece, or go well together: the next follows on the beat. */
export const PARTS: ReadonlySet<SoundName> = new Set([
  'carnival',
  'musicBox',
  'devotees',
  'march',
  'drums',
  'paradeCadence',
  'corps',
  'eveningShow',
  'bandHymn',
  'caroling',
  'nightGuitar',
  'pastoras',
  'tambol',
  'peal',
]);
/**
 * Whoever sings or prays keeps on for as long as it is heard, and a siren or a truck's beeper stays the
 * same one: the next take is for the next turn.
 */
export const KEPT: ReadonlySet<SoundName> = new Set([
  'videoke',
  'rosary',
  'openMass',
  'siren',
  'yelp',
  'fireSiren',
  'beeper',
]);
/**
 * Whoever greets in one of the recorded voices grumbles in the voice nearest to it: the take of
 * `grumble` for each take of `greeting`.
 */
export const GRUMBLERS = [1, 0, 3, 4, 1, 2, 3, 0] as const;
/** What is sung or said once through at a service (mass.ts): from its beginning to its end. */
export const SUNG: ReadonlySet<LoopName> = new Set([
  'hymn',
  'carols',
  'chant',
  'organ',
  'reading',
  'response',
  'peace',
]);
