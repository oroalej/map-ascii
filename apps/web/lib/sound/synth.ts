/**
 * City sounds synthesized from small physical models, for what has no recording (recordings.ts) and
 * for when one can't be loaded: no audio files, no dependencies. Each sound is
 * one mono buffer, built once and then played by the sound engine. Loops are circular by
 * construction: events wrap past the end, slow movements span whole periods, and filters start in
 * the state the previous lap would have left them in.
 */

import { filter, seeded, SOUND_RATE } from './dsp';
import { FESTIVE_LOOPS, FESTIVE_SHOTS, type FestiveLoop, type FestiveShot } from './festive/tables';
import { LOOPS } from './loops';
import { SHOTS } from './shots';
import { takesOf } from './takes';

export { SOUND_RATE };

const LOOPED = [
  'rain',
  'wind',
  'water',
  'crickets',
  'frogs',
  'tricycle',
  'motorcycle',
  'car',
  'diesel',
  'motorboat',
  'paddle',
  'train',
  'crowd',
  'siren',
  'yelp',
  'sizzle',
  'crossingBell',
  'tinRoof',
  'cicadas',
  'steps',
  'carnival',
  'musicBox',
  'drums',
  'cityHum',
  'wetRoad',
  'stream',
  'waves',
  'pond',
  'flood',
  'wade',
  'whirl',
  'generator',
  'homes',
  'schoolyard',
  'lesson',
  'market',
  'mall',
  'hymn',
  'videoke',
  'fireSiren',
  'bus',
  'truck',
  'bicycle',
  'march',
  'marching',
  'throng',
  'rosary',
  'devotees',
  'paddles',
  'openMass',
  'gale',
  'leaves',
  'grass',
  'rice',
  'hedge',
  'purr',
  'kite',
  'roller',
  'mixer',
  'flock',
  'gabble',
  // A line that is down.
  'buzz',
  // The transformers of a power station, and its wires in the wet.
  'transformer',
  'corona',
  // The fans of long barns, and the vents of a factory.
  'fans',
  // A tow truck at work.
  'beeper',
  'hydraulics',
  'winch',
  'tarpRain',
] as const;
const SINGLE = [
  'bell',
  'rooster',
  'bark',
  'meow',
  'chirp',
  'coo',
  'quack',
  'jeepHorn',
  'tricycleHorn',
  'bikeBell',
  'vendorBell',
  'takatak',
  'trainHorn',
  'moo',
  'bounce',
  'burst',
  'thunder',
  'gecko',
  'schoolBell',
  'airBrake',
  'twitter',
  'ghost',
  'carHorn',
  'truckHorn',
  'ambulanceCall',
  'policeWhoop',
  'fireHorn',
  'greeting',
  'coins',
  'cheer',
  'rideBell',
  'flame',
  'ignite',
  'wingsSmall',
  'wingsPigeon',
  'wingsBroad',
  'launch',
  'grains',
  'button',
  'screech',
  'splash',
  'yawn',
  'broom',
  'pots',
  'kids',
  'vendorCall',
  'chime',
  'whistle',
  'flagWhistle',
  'haltWhistle',
  'goWhistle',
  'viva',
  'amen',
  'handbells',
  'creak',
  'rattle',
  'plop',
  'shake',
  'limbFall',
  'limbDrag',
  'sheetRattle',
  'sheetClang',
  'sputter',
  'crank',
  'restart',
  'hup',
  'swish',
  'whoosh',
  'kiteLoop',
  'knock',
  'grumble',
  'alarm',
  'carAlarm',
  'keyFob',
  'howl',
  'hiss',
  'skitter',
  'puddle',
  'jolt',
  'scatter',
  'stepConcrete',
  'stepAsphalt',
  'stepTile',
  'stepWood',
  'stepGravel',
  'stepEarth',
  'stepGrass',
  'stepLeaves',
  'stepMud',
  'stepWet',
  'stepWade',
  'lift',
  'cluck',
  'cackle',
  'peep',
  'thump',
  'lampSwitch',
  'golfHit',
  'golfCup',
  'ballast',
  'jingle',
  'clunk',
  'bang',
  'arc',
  'aww',
  'hum',
  'relay',
  'falter',
  'flasher',
  'torch',
  'mrr',
  'shout',
  'scoop',
  'mm',
  'crack',
  'frogCroak',
  'frogPip',
  'frogHop',
  'egretCroak',
  'wingsBat',
  'batChirp',
  'batFlurry',
  'batScold',
  'truckBell',
  'reverseBeep',
  'bagThud',
  'compactor',
  'jackhammer',
  'shovel',
  'hammering',
  'clank',
  'flockRush',
  'wallow',
  'snort',
  'castNet',
  'haul',
  'lap',
  'wingsFlock',
  'gate',
  'squelch',
  'seedling',
  'sickle',
  'quacks',
  'sweep',
  'bees',
  // A line that is down.
  'snap',
  // A road accident.
  'skid',
  'bump',
  'backBeep',
  'carDoor',
  'tarpPull',
  'tarpFlap',
] as const;

export type MadeLoop = (typeof LOOPED)[number] | FestiveLoop;
export type MadeShot = (typeof SINGLE)[number] | FestiveShot;
export const LOOP_NAMES: readonly MadeLoop[] = [
  ...LOOPED,
  ...(Object.keys(FESTIVE_LOOPS) as FestiveLoop[]),
];
export const SHOT_NAMES: readonly MadeShot[] = [
  ...SINGLE,
  ...(Object.keys(FESTIVE_SHOTS) as FestiveShot[]),
];
/** What only recordings do justice (recordings.ts), and what is made if one can't be loaded. */
const LOOP_STAND_INS = {
  drizzle: 'rain',
  downpour: 'rain',
  carols: 'hymn',
  chant: 'hymn',
  organ: 'hymn',
  reading: 'openMass',
  response: 'rosary',
  peace: 'crowd',
  // A family at a grave talks among themselves.
  graveTalk: 'homes',
  swarm: 'flock',
  television: 'homes',
  heights: 'wind',
  torrent: 'stream',
  drain: 'whirl',
  tinDrops: 'tinRoof',
  rainLeaves: 'rain',
  rainWater: 'rain',
  rainStreet: 'rain',
  // A house on fire.
  fireCrackle: 'sizzle',
  fireRoar: 'gale',
  hose: 'stream',
  // A grass cutter in an empty lot.
  trimmer: 'motorcycle',
} as const satisfies Record<string, MadeLoop>;
const SHOT_STAND_INS = {
  applause: 'cheer',
  laugh: 'kids',
  baby: 'kids',
  cough: 'grumble',
  pour: 'splash',
  saw: 'broom',
  drip: 'plop',
  bamboo: 'creak',
  dogYawn: 'yawn',
  bedClank: 'clank',
  sweepUp: 'broom',
  // Children on a ride, and a whole city as the year is over.
  carnivalLaugh: 'squeal',
  newYearRoar: 'cheer',
  shiver: 'grumble',
  waft: 'whoosh',
  gurgle: 'splash',
  thunderclap: 'thunder',
  farThunder: 'thunder',
  thunderTail: 'thunder',
  gravel: 'scatter',
  // A house on fire.
  steam: 'swish',
  glass: 'sheetClang',
  timber: 'limbFall',
} as const satisfies Record<string, MadeShot>;
const STAND_INS: Partial<Record<string, MadeLoop | MadeShot>> = {
  ...LOOP_STAND_INS,
  ...SHOT_STAND_INS,
};
type RecordedLoop = keyof typeof LOOP_STAND_INS;
type RecordedShot = keyof typeof SHOT_STAND_INS;
export const RECORDED_LOOPS = Object.keys(LOOP_STAND_INS) as RecordedLoop[];
export const RECORDED_SHOTS = Object.keys(SHOT_STAND_INS) as RecordedShot[];
export type LoopName = MadeLoop | RecordedLoop;
export type ShotName = MadeShot | RecordedShot;
/** A shout with the syllables that a city's pack gives it, as in `shout:he-yo`. */
export type Worded = `shout:${string}`;
export type SoundName = LoopName | ShotName | Worded;

/** Centers a loop and brings it to a common loudness, rounding off peaks near full scale. */
function finishLoop(x: Float32Array): Float32Array {
  const n = x.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += x[i]! / n;
  let power = 0;
  for (let i = 0; i < n; i++) power += (x[i]! - mean) ** 2 / n;
  const gain = 0.12 / Math.sqrt(power);
  for (let i = 0; i < n; i++) x[i] = 0.88 * Math.tanh(((x[i]! - mean) * gain) / 0.88);
  return x;
}

/** Takes out rumble below hearing, eases the last 50 ms to silence and sets the peak to 0.8. */
function finishShot(x: Float32Array): Float32Array {
  const n = x.length;
  const tail = 0.05 * SOUND_RATE;
  filter(x, 'high', 50, 0.7, false);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    x[i]! *= Math.min(1, (n - 1 - i) / tail);
    peak = Math.max(peak, Math.abs(x[i]!));
  }
  for (let i = 0; i < n; i++) x[i]! *= 0.8 / peak;
  return x;
}

/**
 * Builds one take of a sound: mono samples at `SOUND_RATE`, the same on every call. There may be more
 * recordings of it than takes that can be made: past the last one they begin again.
 */
export function synthesize(name: SoundName, take = 0): Float32Array {
  const [wanted, words] = name.split(':') as [string, string?];
  const sound = STAND_INS[wanted] ?? (wanted as MadeLoop | MadeShot);
  take %= takesOf(sound);
  // Any seed works; the name's letters give each sound a different one.
  const rand = seeded([...sound].reduce((seed, c) => seed * 31 + c.charCodeAt(0), 7) + take);
  return sound in LOOPS
    ? finishLoop(LOOPS[sound as MadeLoop](rand, take))
    : finishShot(SHOTS[sound as MadeShot](rand, take, words));
}
