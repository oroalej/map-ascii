/**
 * City sounds synthesized from small physical models: no audio files, no dependencies. Each sound is
 * one mono buffer, built once and then played by the sound engine. Loops are circular by
 * construction: events wrap past the end, slow movements span whole periods, and filters start in
 * the state the previous lap would have left them in.
 */

import { filter, seeded, SOUND_RATE } from './dsp';
import { LOOPS } from './loops';
import { SHOTS } from './shots';

export { SOUND_RATE };

export const LOOP_NAMES = [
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
  'flock',
  'gabble',
] as const;
export const SHOT_NAMES = [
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
  'viva',
  'amen',
  'handbells',
  'creak',
  'rattle',
  'plop',
  'shake',
  'swish',
  'whoosh',
  'knock',
  'grumble',
  'alarm',
  'hiss',
  'skitter',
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
  'lift',
  'thump',
  'lampSwitch',
  'ballast',
  'clunk',
  'aww',
  'hum',
  'frogCroak',
  'frogPip',
  'frogHop',
  'egretCroak',
  'wingsBat',
  'batChirp',
  'batFlurry',
  'batScold',
  'flockRush',
  'wallow',
  'snort',
  'castNet',
  'haul',
  'wingsFlock',
  'gate',
  'squelch',
  'seedling',
  'sickle',
  'quacks',
  'sweep',
] as const;

export type LoopName = (typeof LOOP_NAMES)[number];
export type ShotName = (typeof SHOT_NAMES)[number];
export type SoundName = LoopName | ShotName;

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

/** Builds one take of a sound: mono samples at `SOUND_RATE`, the same on every call. */
export function synthesize(name: SoundName, take = 0): Float32Array {
  // Any seed works; the name's letters give each sound a different one.
  const rand = seeded([...name].reduce((seed, c) => seed * 31 + c.charCodeAt(0), 7) + take);
  return name in LOOPS
    ? finishLoop(LOOPS[name as LoopName](rand, take))
    : finishShot(SHOTS[name as ShotName](rand, take));
}
