import { describe, expect, it } from 'vitest';
import { filter } from './dsp';
import { SHOT_GAIN } from './mix';
import { MARCH_TEMPO } from './parade';
import {
  LOOP_NAMES,
  SHOT_NAMES,
  SOUND_RATE,
  synthesize,
  type ShotName,
  type SoundName,
} from './synth';
import { takesOf } from './takes';

const NAMES: readonly SoundName[] = [...LOOP_NAMES, ...SHOT_NAMES];
const sounds = new Map(
  NAMES.map((name) => [
    name,
    Array.from({ length: takesOf(name) }, (_, take) => synthesize(name, take)),
  ]),
);
const sound = (name: SoundName, take = 0) => sounds.get(name)![take]!;
/** Every take of these, by name and number. */
const all = <T extends SoundName>(names: readonly T[]) =>
  names.flatMap((name) => sounds.get(name)!.map((_, take) => [name, take] as const));

/** The longest a sound may last in seconds, where it is more than the usual 6 (loops) or 2.5 (shots). */
const LONG: Partial<Record<SoundName, number>> = {
  carnival: 10,
  musicBox: 10,
  drums: 10,
  hymn: 10,
  videoke: 10,
  waves: 10,
  march: 10,
  bandHymn: 10,
  paradeCadence: 10,
  paradeFanfare: 5,
  corps: 10,
  tambol: 10,
  eveningShow: 10,
  throng: 10,
  rosary: 10,
  nightGuitar: 10,
  devotees: 10,
  paddles: 10,
  openMass: 10,
  caroling: 10,
  pastoras: 10,
  carolVerse: 7,
  leaves: 9,
  rice: 9,
  grass: 8,
  hedge: 7,
  flock: 8,
  bell: 6,
  truckBell: 5.5,
  compactor: 4,
  thunder: 6,
  trainHorn: 3.5,
  burst: 3.5,
  gecko: 3.5,
  ghost: 3.5,
};

const peak = (x: Float32Array) => x.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
const mean = (x: Float32Array) => x.reduce((sum, v) => sum + v, 0) / x.length;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** How loud each 50 ms of it is. */
function course(x: Float32Array): number[] {
  const n = Math.round(SOUND_RATE / 20);
  return Array.from({ length: Math.floor(x.length / n) }, (_, i) => rms(x.slice(i * n, i * n + n)));
}

/** The frequency that carries the average energy, from the size of sample-to-sample steps. */
function pitchOfEnergy(x: Float32Array): number {
  const steps = x.map((v, i) => (i === 0 ? 0 : v - x[i - 1]!));
  return (Math.asin(Math.min(1, rms(steps) / (2 * rms(x)))) * SOUND_RATE) / Math.PI;
}

/** The share (0-1) of a sound's energy that is over `f` Hz. */
function over(x: Float32Array, f: number): number {
  const top = filter(filter(x.slice(), 'high', f, 0.7, false), 'high', f, 0.7, false);
  return (rms(top) / rms(x)) ** 2;
}

/** The loudest tenth of a second of any take, as loud as it is played. */
function loudest(name: ShotName): number {
  const n = Math.round(SOUND_RATE / 10);
  const tenths = (x: Float32Array) =>
    Array.from({ length: Math.floor(x.length / n) }, (_, i) => rms(x.slice(i * n, i * n + n)));
  return SHOT_GAIN[name] * Math.max(...sounds.get(name)!.flatMap(tenths));
}

/** The level of one frequency over a stretch of a sound (a single DFT bin). */
function level(x: Float32Array, f: number, from: number, seconds: number): number {
  const start = Math.round(from * SOUND_RATE);
  const n = Math.round(seconds * SOUND_RATE);
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = x[start + i]! * (1 - Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos((2 * Math.PI * f * i) / SOUND_RATE);
    im += v * Math.sin((2 * Math.PI * f * i) / SOUND_RATE);
  }
  return Math.hypot(re, im) / n;
}

describe.each(all(NAMES))('%s, take %i', (name, take) => {
  it('is finite, centered and below full scale', () => {
    const x = sound(name, take);
    expect(x.every(Number.isFinite)).toBe(true);
    expect(peak(x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(mean(x))).toBeLessThan(0.002);
  });
});

describe.each(all(LOOP_NAMES))('loop %s, take %i', (name, take) => {
  it('lasts a few seconds at the common loudness', () => {
    const x = sound(name, take);
    expect(x.length / SOUND_RATE).toBeGreaterThanOrEqual(3);
    expect(x.length / SOUND_RATE).toBeLessThanOrEqual(LONG[name] ?? 6);
    expect(rms(x)).toBeGreaterThan(0.1);
    expect(rms(x)).toBeLessThan(0.13);
  });

  it('wraps without a click', () => {
    const x = sound(name, take);
    const steps = x.map((v, i) => Math.abs(v - x.at(i - 1)!));
    const wrap = steps[0]!;
    expect(wrap).toBeLessThanOrEqual(steps.slice(1).sort()[Math.floor(x.length * 0.99)]!);
  });
});

describe.each(all(SHOT_NAMES))('shot %s, take %i', (name, take) => {
  it('rises from silence and dies away', () => {
    const x = sound(name, take);
    expect(x.length / SOUND_RATE).toBeGreaterThanOrEqual(0.15);
    expect(x.length / SOUND_RATE).toBeLessThanOrEqual(LONG[name] ?? 2.5);
    expect(peak(x)).toBeCloseTo(0.8, 5);
    expect(Math.abs(x[0]!)).toBeLessThan(0.02);
    expect(peak(x.slice(-64))).toBeLessThan(0.005);
  });
});

describe('synthesize', () => {
  it('builds the same samples every time', () => {
    for (const name of ['tricycle', 'bark'] as const) expect(synthesize(name)).toEqual(sound(name));
  });

  it('gives each sound its own register', () => {
    const register = (name: SoundName) => pitchOfEnergy(sound(name));
    expect(register('crickets')).toBeGreaterThan(4 * register('crowd'));
    expect(register('crickets')).toBeGreaterThan(2.5 * register('diesel'));
    expect(register('rain')).toBeGreaterThan(3 * register('train'));
    expect(register('chirp')).toBeGreaterThan(4 * register('coo'));
  });

  it('tunes the bell with a minor third over the prime', () => {
    const ring = (ratio: number) => level(sound('bell'), 233 * ratio, 0.5, 0.8);
    for (const partial of [0.5, 1, 1.19, 2]) expect(ring(partial)).toBeGreaterThan(5 * ring(1.35));
  });

  it('sweeps the siren up to its top note and back down', () => {
    const siren = sound('siren');
    const top = 0.36 * 5.2;
    expect(level(siren, 1395, top - 0.05, 0.1)).toBeGreaterThan(10 * level(siren, 700, top, 0.1));
    expect(level(siren, 610, 5, 0.15)).toBeGreaterThan(10 * level(siren, 1395, 5, 0.15));
  });

  it('plays "Jingle Bells" on the music box', () => {
    const scale = { C: 1046.5, D: 1174.7, E: 1318.5, F: 1396.9, G: 1568 };
    const heard = (beat: number) => {
      const levels = Object.entries(scale).map(
        ([note, f]) => [level(sound('musicBox'), f, beat * 0.28 + 0.03, 0.2), note] as const,
      );
      return levels.sort(([a], [b]) => b - a)[0]![1];
    };
    // "Jingle bells, jingle all the way": the third bar on, where the tune moves.
    expect([4, 5, 6, 8, 9, 10, 12, 16, 17, 18].map(heard).join('')).toBe('EEEEGCEFFF');
  });

  it('keeps the parade in step: a whole number of beats in every loop', () => {
    for (const [name, take] of all(['march', 'marching', 'drums', 'paradeCadence'])) {
      const beats = ((sound(name, take).length / SOUND_RATE) * MARCH_TEMPO) / 60;
      expect(beats).toBeCloseTo(Math.round(beats), 3);
      // One part takes the place of another.
      expect(sound(name, take)).toHaveLength(sound(name).length);
    }
  });

  it('tells wind, water and rain apart', () => {
    const register = (name: SoundName) => pitchOfEnergy(sound(name));
    expect(register('water')).toBeGreaterThan(2 * register('wind'));
    expect(register('rain')).toBeGreaterThan(2 * register('water'));
  });

  it('gives trees a body that rain has not, and each of them its own', () => {
    const register = (name: SoundName, take = 0) => pitchOfEnergy(sound(name, take));
    const trees = Array.from({ length: takesOf('leaves') }, (_, take) => register('leaves', take));
    for (const tree of trees) expect(tree).toBeLessThan(0.8 * register('rain'));
    trees.sort((a, b) => a - b);
    trees.slice(1).forEach((tree, i) => expect(tree).toBeGreaterThan(1.02 * trees[i]!));
  });

  it('makes soft ground duller than a sidewalk, and dry leaves brighter', () => {
    const register = (name: SoundName) =>
      sounds.get(name)!.reduce((sum, x) => sum + pitchOfEnergy(x), 0) / takesOf(name);
    expect(register('stepEarth')).toBeLessThan(0.7 * register('stepConcrete'));
    expect(register('stepMud')).toBeLessThan(0.7 * register('stepWet'));
    expect(register('stepLeaves')).toBeGreaterThan(1.3 * register('stepConcrete'));
    expect(register('stepLeaves')).toBeGreaterThan(1.3 * register('stepGravel'));
  });

  it("keeps the visitor's gust to moving air, without a hiss", () => {
    for (const [name, take] of all(['whoosh']))
      expect(pitchOfEnergy(sound(name, take)), `take ${take}`).toBeLessThan(800);
  });

  it('beats wings one stroke at a time, the larger the bird the slower and lower', () => {
    /** Strokes a second as it sets off: the rhythm that the ups and downs of its level keep best. */
    const strokes = (x: Float32Array) => {
      const n = Math.round(SOUND_RATE / 200);
      const loud = Array.from({ length: 110 }, (_, i) => Math.sqrt(rms(x.slice(i * n, i * n + n))));
      const mean = loud.reduce((sum, v) => sum + v, 0) / loud.length;
      const kept = (lag: number) =>
        loud.reduce((sum, v, i) => sum + (i < lag ? 0 : (v - mean) * (loud[i - lag]! - mean)), 0) /
        (loud.length - lag);
      const lags = Array.from({ length: 52 }, (_, i) => i + 6);
      return 200 / lags.reduce((best, lag) => (kept(lag) > kept(best) ? lag : best));
    };
    const of = (name: SoundName, measure: (x: Float32Array) => number) =>
      sounds.get(name)!.reduce((sum, x) => sum + measure(x), 0) / takesOf(name);
    expect(of('wingsSmall', strokes)).toBeGreaterThan(1.3 * of('wingsPigeon', strokes));
    expect(of('wingsPigeon', strokes)).toBeGreaterThan(1.3 * of('wingsBroad', strokes));
    expect(of('wingsSmall', pitchOfEnergy)).toBeGreaterThan(1.2 * of('wingsPigeon', pitchOfEnergy));
    expect(of('wingsPigeon', pitchOfEnergy)).toBeGreaterThan(1.2 * of('wingsBroad', pitchOfEnergy));
    // Feathers, not hiss.
    for (const [name, take] of all(['wingsSmall', 'wingsPigeon', 'wingsBroad']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(2200);
  });

  it('croaks low and round, pips a little higher, and hisses at nobody', () => {
    const register = (name: SoundName) =>
      sounds.get(name)!.map((x) => pitchOfEnergy(x)) as readonly number[];
    expect(Math.max(...register('frogCroak'))).toBeLessThan(800);
    expect(Math.min(...register('frogPip'))).toBeGreaterThan(1.5 * register('frogCroak')[0]!);
    expect(Math.max(...register('frogPip'))).toBeLessThan(1700);
    // Whoever shoos a bat hears it at once.
    for (const [name, take] of all(['batFlurry', 'batScold']))
      expect(rms(sound(name, take).slice(0, 0.1 * SOUND_RATE)), `${name} ${take}`).toBeGreaterThan(
        0.05,
      );
    for (const name of ['frogHop', 'egretCroak', 'wingsBat'] as const)
      expect(Math.max(...register(name)), name).toBeLessThan(1000);
    // Every croak swells: none starts with a knock.
    for (const [name, take] of all(['frogCroak', 'frogPip']))
      expect(peak(sound(name, take).slice(0, 0.012 * SOUND_RATE))).toBeLessThan(0.3);
  });

  it('keeps bats under every other animal, until they are shooed', () => {
    const bats = Math.max(loudest('wingsBat'), loudest('batChirp'));
    for (const name of ['frogCroak', 'frogPip', 'wingsSmall', 'egretCroak', 'chirp'] as const)
      expect(loudest(name), name).toBeGreaterThan(bats);
    // Shooed they are heard, about as well as a sparrow.
    expect(loudest('batFlurry')).toBeGreaterThan(1.5 * bats);
    expect(loudest('batFlurry')).toBeLessThan(1.3 * loudest('wingsSmall'));
    expect(loudest('batScold')).toBeGreaterThan(2 * loudest('batChirp'));
    expect(loudest('batScold')).toBeLessThan(loudest('chirp'));
  });

  it('has a flock rustle and rush, softer than leaves, and never hiss', () => {
    for (const [name, take] of all(['flock', 'flockRush'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `${name} ${take}`).toBeGreaterThan(1.5 * pitchOfEnergy(sound('wind'))); // prettier-ignore
      expect(pitchOfEnergy(x), `${name} ${take}`).toBeLessThan(0.7 * pitchOfEnergy(sound('leaves'))); // prettier-ignore
    }
    for (const [name, take] of all(['flockRush'])) {
      const x = sound(name, take);
      // It answers at once, but swells: no clap.
      expect(rms(x.slice(0, 0.2 * SOUND_RATE)), `take ${take}`).toBeGreaterThan(0.05);
      expect(peak(x.slice(0, 0.01 * SOUND_RATE)), `take ${take}`).toBeLessThan(0.2);
      // And is soon over.
      expect(rms(x.slice(SOUND_RATE)), `take ${take}`).toBeLessThan(0.3 * rms(x));
    }
  });

  it('works the rice fields low and soft, without a hiss', () => {
    /** The highest that the energy of each may lie, Hz: mud and water under dry rice. */
    const highest = {
      gate: 500,
      squelch: 800,
      seedling: 1000,
      sweep: 1000,
      wingsFlock: 1000,
      gabble: 800,
      quacks: 1400,
      sickle: 1800,
    } as const;
    for (const [name, take] of all(Object.keys(highest) as (keyof typeof highest)[])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `${name} ${take}`).toBeLessThan(highest[name]);
      expect(over(x, 5000), `${name} ${take}`).toBeLessThan(0.005);
      expect(over(x, 3000), `${name} ${take}`).toBeLessThan(0.05);
    }
    // Cut straw is the driest of them, and still duller than what the old stand-in was.
    for (const [name, take] of all(['sickle']))
      expect(pitchOfEnergy(sound(name, take))).toBeGreaterThan(1.3 * pitchOfEnergy(sound('sweep')));
    expect(over(sound('grains'), 5000)).toBeGreaterThan(0.2);
    for (const name of ['gate', 'squelch', 'seedling', 'sickle', 'sweep'] as const) {
      expect(loudest(name), name).toBeLessThan(1.3 * loudest('quack'));
      expect(loudest(name), name).toBeGreaterThan(0.3 * loudest('quack'));
    }
    expect(loudest('seedling')).toBeLessThan(loudest('squelch'));
  });

  it('lets water into a paddy with a knock and a gurgle, and draws palay stroke by stroke', () => {
    const between = (x: Float32Array, from: number, to: number) =>
      rms(x.slice(from * SOUND_RATE, to * SOUND_RATE));
    for (const [name, take] of all(['gate'])) {
      const x = sound(name, take);
      // It gurgles on for a second or two, well under the knock, and then runs in silence.
      expect(Math.max(...course(x).slice(0, 8)), `take ${take}`).toBeGreaterThan(
        1.5 * between(x, 0.6, 1.4),
      );
      expect(between(x, 0.6, 1.4), `take ${take}`).toBeGreaterThan(0.04);
      expect(between(x, 1.9, 2.3), `take ${take}`).toBeLessThan(0.6 * between(x, 0.6, 1.4));
    }
    const strokes = sounds.get('sweep')!.map((x) => {
      const loud = course(x).map((level) => level > 0.03);
      return loud.filter((on, i) => on && !loud[i - 1]).length;
    });
    expect(strokes).toEqual([2, 3, 2]);
  });

  it('scatters a flock of ducks that thins out, each at its own pitch, and keeps the quack it had', () => {
    for (const [name, take] of all(['quacks'])) {
      const x = sound(name, take);
      const part = (from: number, to: number) => rms(x.slice(from * SOUND_RATE, to * SOUND_RATE));
      expect(part(0, 0.4), `take ${take}`).toBeGreaterThan(1.7 * part(0.4, 0.8));
      expect(part(0.4, 0.8), `take ${take}`).toBeGreaterThan(2 * part(0.8, 1.2));
    }
    // A flock that feeds mutters lower than one duck that has something to say.
    for (const [name, take] of all(['gabble']))
      expect(pitchOfEnergy(sound(name, take))).toBeLessThan(0.6 * pitchOfEnergy(sound('quack')));
  });

  it('blurs the wings of a flock into one whirr that swells and is carried off', () => {
    for (const [name, take] of all(['wingsFlock'])) {
      const x = sound(name, take);
      const part = (from: number, to: number) => rms(x.slice(from * SOUND_RATE, to * SOUND_RATE));
      expect(part(0, 0.06), `take ${take}`).toBeLessThan(0.5 * part(0.3, 0.6));
      expect(part(1, 1.3), `take ${take}`).toBeLessThan(0.5 * part(0.3, 0.6));
      // Lower than one bird that passes close by.
      expect(pitchOfEnergy(x)).toBeLessThan(0.8 * pitchOfEnergy(sound('wingsSmall')));
    }
  });

  it('backs up with two or three round beeps, swelling and ever softer, and never a hiss', () => {
    const beeps = sounds.get('backBeep')!.map((x) => {
      const n = Math.round(SOUND_RATE / 50);
      const loud = Array.from({ length: Math.floor(x.length / n) }, (_, i) =>
        rms(x.slice(i * n, i * n + n)),
      );
      const on = loud.map((level) => level > 0.05);
      // Each as loud as it gets.
      return on.flatMap((is, i) => (is && !on[i - 1] ? [Math.max(...loud.slice(i, i + 12))] : []));
    });
    expect(beeps.map(({ length }) => length)).toEqual([3, 2, 3]);
    for (const levels of beeps)
      levels.slice(1).forEach((level, i) => expect(level).toBeLessThan(0.9 * levels[i]!));
    for (const [name, take] of all(['backBeep'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `take ${take}`).toBeGreaterThan(800);
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(1000);
      expect(over(x, 2500), `take ${take}`).toBeLessThan(0.001);
      // It isn't switched on, it comes up.
      expect(peak(x.slice(0, 0.015 * SOUND_RATE)), `take ${take}`).toBeLessThan(0.1);
    }
    // No louder than a horn down the street is, by half.
    expect(loudest('backBeep')).toBeLessThan(0.7 * loudest('carHorn'));
  });

  it('shuts two padded doors, one after the other, low and without a rattle', () => {
    for (const [name, take] of all(['carDoor'])) {
      const x = sound(name, take);
      const part = (from: number, to: number) => peak(x.slice(from * SOUND_RATE, to * SOUND_RATE));
      const second = [0.31, 0.46, 0.24][take]!;
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(250);
      expect(over(x, 1000), `take ${take}`).toBeLessThan(0.002);
      expect(part(second, second + 0.1), `take ${take}`).toBeGreaterThan(
        2 * part(second - 0.05, second),
      );
      expect(part(second, second + 0.1), `take ${take}`).toBeLessThan(0.75 * part(0, 0.1));
    }
    expect(loudest('carDoor')).toBeLessThan(0.6 * loudest('thump'));
  });

  it('lets engines hum, without the hiss and clatter that make traffic a noise', () => {
    const engines = [
      'tricycle',
      'motorcycle',
      'car',
      'diesel',
      'bus',
      'truck',
      'motorboat',
      'roller',
      'mixer',
    ] as const;
    for (const [name, take] of all(engines))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(400);
  });

  it('keeps a jackhammer dull, short and under every voice on the street', () => {
    for (const [name, take] of all(['jackhammer'])) {
      expect(pitchOfEnergy(sound(name, take)), `take ${take}`).toBeLessThan(500);
      expect(sound(name, take).length / SOUND_RATE).toBeLessThan(2.3);
    }
    for (const voice of ['greeting', 'vendorCall', 'kids'] as const)
      for (const work of ['jackhammer', 'compactor', 'shovel', 'hammering', 'clank'] as const)
        expect(loudest(work), `${work} under ${voice}`).toBeLessThan(0.9 * loudest(voice));
    // It hammers, and doesn't hum.
    const blows = sound('jackhammer').map((v) => v * v);
    expect(level(blows, 19, 0.4, 0.7)).toBeGreaterThan(3 * level(blows, 13, 0.4, 0.7));
  });

  it('drives a nail blow by blow, unevenly, harder at the end than at the start', () => {
    const rhythms = sounds.get('hammering')!.map((x, take) => {
      expect(pitchOfEnergy(x), `take ${take}`).toBeGreaterThan(300);
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(600);
      expect(over(x, 3000), `take ${take}`).toBeLessThan(0.005);
      const loud = course(x);
      const rises = loud.map((v, i) => v > 0.045 && v > 1.8 * (loud[i - 1] ?? 0));
      const blows = rises.flatMap((is, i) => (is && !rises[i - 1] ? [i] : []));
      expect(blows.length, `take ${take}`).toBeGreaterThanOrEqual(3);
      expect(blows.length, `take ${take}`).toBeLessThanOrEqual(5);
      const gaps = blows.slice(1).map((at, i) => at - blows[i]!);
      // No machine: at a hand's pace, two to five a second.
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(4);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(16);
      expect(new Set(gaps).size, `take ${take}`).toBeGreaterThan(1);
      return gaps.join();
    });
    expect(new Set(rhythms).size).toBe(takesOf('hammering'));
    // The taps that set it, and the blows that drive it home.
    for (const take of [0, 2]) {
      const x = sound('hammering', take);
      expect(peak(x.slice(0.7 * SOUND_RATE))).toBeGreaterThan(1.8 * peak(x.slice(0, 0.7 * SOUND_RATE))); // prettier-ignore
    }
  });

  it('has wheels splash, thump and scatter leaves without a hiss, and all of it at once', () => {
    for (const [name, take] of all(['puddle', 'jolt', 'scatter'])) {
      const loud = course(sound(name, take));
      const first = Math.max(...loud.slice(0, name === 'scatter' ? 9 : 5));
      expect(first, `${name} ${take}`).toBeGreaterThan(0.7 * Math.max(...loud));
      expect(over(sound(name, take), 5000), `${name} ${take}`).toBeLessThan(0.05);
    }
    for (const [name, take] of all(['jolt'])) {
      expect(pitchOfEnergy(sound(name, take)), `take ${take}`).toBeLessThan(300);
      // Duller than the water, which is duller than dry leaves.
      expect(pitchOfEnergy(sound('puddle', take)), `take ${take}`).toBeLessThan(1500);
      expect(pitchOfEnergy(sound('scatter', take)), `take ${take}`).toBeGreaterThan(
        1.3 * pitchOfEnergy(sound('puddle', take)),
      );
    }
    for (const name of ['puddle', 'jolt', 'scatter'] as const)
      expect(loudest(name), name).toBeLessThan(loudest('splash'));
  });

  it('clanks brighter than boards and duller than a crossing’s bell, and soon lies still', () => {
    for (const [name, take] of all(['clank'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `take ${take}`).toBeGreaterThan(1.2 * pitchOfEnergy(sound('hammering', 2))); // prettier-ignore
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(0.8 * pitchOfEnergy(sound('crossingBell'))); // prettier-ignore
      expect(over(x, 3000), `take ${take}`).toBeLessThan(0.005);
      expect(rms(x.slice(-0.4 * SOUND_RATE)), `take ${take}`).toBeLessThan(0.02);
    }
  });

  it('screeches without a whistle or a hiss, for less than a second', () => {
    for (const [name, take] of all(['skid'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `take ${take}`).toBeGreaterThan(900);
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(1700);
      expect(over(x, 4000), `take ${take}`).toBeLessThan(0.01);
      expect(course(x).filter((v) => v > 0.05).length / 20, `take ${take}`).toBeLessThan(1);
    }
  });

  it('bumps dully, and then a little glass falls', () => {
    for (const [name, take] of all(['bump'])) {
      const x = sound(name, take);
      const [hit, after] = [x.slice(0, 0.2 * SOUND_RATE), x.slice(0.5 * SOUND_RATE)];
      expect(pitchOfEnergy(hit), `take ${take}`).toBeLessThan(700);
      expect(pitchOfEnergy(after), `take ${take}`).toBeGreaterThan(1500);
      expect(peak(after), `take ${take}`).toBeLessThan(0.15);
    }
    expect(loudest('bump')).toBeLessThan(loudest('bang'));
    for (const x of sounds.get('carDoor')!) expect(pitchOfEnergy(x)).toBeLessThan(500);
  });

  it('beeps once a second as a truck backs, and rests longer than it beeps', () => {
    const loud = course(sound('beeper')).map((v) => v > 0.03);
    expect(loud.filter((is, i) => is && !loud.at(i - 1))).toHaveLength(sound('beeper').length / SOUND_RATE); // prettier-ignore
    expect(loud.filter(Boolean).length).toBeLessThanOrEqual(loud.length / 2);
  });

  it('tumbles gravel in the mixer, slump after slump', () => {
    // It stands there for as long as it is heard, so it is always the same one.
    expect(takesOf('mixer')).toBe(1);
    sounds.get('mixer')!.forEach((x, take) => {
      const loud = course(x);
      // Two turns of two blades: a quarter of the loop later it does the same, but not an eighth.
      const mean = loud.reduce((sum, v) => sum + v, 0) / loud.length;
      const again = (share: number) => {
        const lag = Math.round(share * loud.length);
        return loud.reduce((sum, v, i) => sum + (v - mean) * (loud[(i + lag) % loud.length]! - mean), 0); // prettier-ignore
      };
      expect(again(1 / 4), `take ${take}`).toBeGreaterThan(0.35 * again(0));
      expect(again(1 / 8), `take ${take}`).toBeLessThan(0);
      expect(x.length / SOUND_RATE / 2, `take ${take}`).toBeGreaterThan(60 / 30);
    });
  });

  it('has a flagger blow once, briefly', () => {
    const x = sound('flagWhistle');
    expect(x.length / SOUND_RATE).toBeLessThan(0.8);
    expect(rms(x.slice(0.45 * SOUND_RATE))).toBeLessThan(0.1 * rms(x.slice(0, 0.35 * SOUND_RATE)));
    // Lower than a referee's and a coach's: it is right beside whoever stands there.
    for (const take of [0, 1]) expect(pitchOfEnergy(x)).toBeLessThan(pitchOfEnergy(sound('whistle', take))); // prettier-ignore
  });

  it('swings the bell of the garbage truck, unlike a vendor’s and a crossing’s', () => {
    /** When it is struck, s: the clapper's own noise is over the notes of the bell. */
    const strokes = (x: Float32Array) => {
      const n = Math.round(0.02 * SOUND_RATE);
      const loud = Array.from({ length: Math.floor(x.length / n) }, (_, i) =>
        rms(x.slice(i * n, i * n + n)),
      );
      const rises = loud.map((v, i) => v > 0.03 && v > 1.7 * (loud[i - 1] ?? 0));
      return rises.flatMap((is, i) => (is && !rises[i - 1] ? [i * 0.02] : []));
    };
    for (const [name, take] of all(['truckBell'])) {
      const at = strokes(sound(name, take));
      expect(at, `take ${take}`).toHaveLength(6);
      const gaps = at.slice(1).map((time, i) => time - at[i]!);
      // The crossing's hammer falls every 0.4 s, and the vendor shakes theirs ten times a second.
      expect(Math.min(...gaps)).toBeGreaterThan(0.48);
      // Out, and a little slower back.
      expect(gaps[1]!).toBeGreaterThan(gaps[0]! + 0.05);
    }
    // Whoever backs up beeps twice, on a note that is no bell's and no horn's.
    for (const [name, take] of all(['reverseBeep'])) {
      const pitch = pitchOfEnergy(sound(name, take));
      expect(pitch, `take ${take}`).toBeGreaterThan(900);
      expect(pitch, `take ${take}`).toBeLessThan(1250);
    }
    const register = pitchOfEnergy(sound('truckBell'));
    expect(register).toBeLessThan(0.6 * pitchOfEnergy(sound('crossingBell')));
    expect(register).toBeLessThan(0.4 * pitchOfEnergy(sound('vendorBell')));
  });

  it('works in earth and garbage without a hiss', () => {
    for (const [name, take] of all(['bagThud', 'compactor']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(500);
    for (const [name, take] of all(['shovel'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(1100);
      // What it threw lands lower than the blade scraped.
      const [push, fall] = [x.slice(0, 0.35 * SOUND_RATE), x.slice(-0.56 * SOUND_RATE)];
      expect(pitchOfEnergy(fall), `take ${take}`).toBeLessThan(0.8 * pitchOfEnergy(push));
    }
  });

  it('wades and laps softly: water that is pushed, without a hiss over the engine', () => {
    for (const [name, take] of all(['wade', 'whirl']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(500);
    for (const [name, take] of all(['stepWade', 'flood']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(900);
    // The leg pushes before the water closes behind it: nothing knocks at once.
    for (const x of sounds.get('stepWade')!)
      expect(peak(x.slice(0, 0.01 * SOUND_RATE))).toBeLessThan(0.3);
  });

  it('coughs, cranks and catches low and dull, and the last one ends in a hum', () => {
    for (const [name, take] of all(['sputter', 'crank', 'restart'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `${name} ${take}`).toBeLessThan(400);
      expect(over(x, 1500), `${name} ${take}`).toBeLessThan(0.005);
      // They stand out from the engines that go by, and nobody has to shout over them.
      expect(loudest(name)).toBeGreaterThan(0.03);
      expect(loudest(name)).toBeLessThan(loudest('greeting'));
    }
    const part = (x: Float32Array, from: number, to: number) =>
      rms(x.slice(from * SOUND_RATE, to * SOUND_RATE));
    // It is all but dead at the end, and runs on once it has caught.
    for (const x of sounds.get('sputter')!)
      expect(part(x, 1.8, 2.2)).toBeLessThan(0.4 * part(x, 0, 0.4));
    for (const x of sounds.get('restart')!)
      expect(part(x, 1, 1.4)).toBeGreaterThan(1.2 * part(x, 0, 0.4));
  });

  it('heaves in one short, soft breath, under whoever calls', () => {
    for (const [name, take] of all(['hup'])) {
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `take ${take}`).toBeLessThan(700);
      expect(over(x, 2500), `take ${take}`).toBeLessThan(0.005);
      expect(rms(x.slice(0.45 * SOUND_RATE)), `take ${take}`).toBeLessThan(0.3 * rms(x));
    }
    for (const voice of ['greeting', 'shout'] as const)
      expect(loudest('hup')).toBeLessThan(0.9 * loudest(voice));
  });

  it('keeps a generator to a low hum, without a hiss or a rattle', () => {
    for (const [name, take] of all(['generator']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(300);
  });

  it('has a line that is down buzz low, and snap without a hiss, no two alike', () => {
    expect(pitchOfEnergy(sound('buzz'))).toBeLessThan(400);
    const snaps = sounds.get('snap')!;
    expect(snaps).toHaveLength(4);
    for (const snap of snaps) {
      expect(pitchOfEnergy(snap)).toBeLessThan(1100);
      // Much shorter than when all of it crackles.
      expect(snap.length).toBeLessThan(0.7 * sound('arc').length);
    }
  });

  it('purrs low and soft, 25 times a second', () => {
    const purr = sound('purr');
    expect(pitchOfEnergy(purr)).toBeLessThan(400);
    const loud = purr.map((v) => v * v);
    expect(level(loud, 25, 0, 4)).toBeGreaterThan(5 * level(loud, 18, 0, 4));
  });

  it('runs the hum of a block down as it goes dark, and up again, without a hiss', () => {
    const lower = (name: SoundName, from: number) =>
      level(sound(name), 60, from, 0.15) > level(sound(name), 118, from, 0.15);
    expect([lower('clunk', 0.35), lower('clunk', 0.75)]).toEqual([false, true]);
    expect([lower('hum', 0.05), lower('hum', 0.6)]).toEqual([true, false]);
    for (const [name, take] of all([
      'ballast',
      'clunk',
      'bang',
      'arc',
      'hum',
      'aww',
      'shout',
      'scoop',
      'mm',
      'crack',
    ]))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(900);
  });

  it('keeps relays, a flasher, a flashlight, a kite and a surprised cat soft and low', () => {
    /** The share of its energy over 2.5 kHz, where hiss and rattle are. */
    const top = (x: Float32Array) => {
      const over = (y: Float32Array) => filter(y, 'high', 2500, 0.7, false);
      const high = over(over(x.slice()));
      return (rms(high) / rms(x)) ** 2;
    };
    for (const [name, take] of all([
      'relay',
      'falter',
      'flasher',
      'torch',
      'kite',
      'kiteLoop',
      'mrr',
    ])) {
      // prettier-ignore
      const x = sound(name, take);
      expect(pitchOfEnergy(x), `${name} ${take}`).toBeLessThan(900);
      expect(top(x), `${name} ${take}`).toBeLessThan(0.005);
    }
    for (const [name, take] of all(['kite']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(400);
  });

  it('swoops once as a kite flies its loop, loudest in the dive', () => {
    for (const [name, take] of all(['kiteLoop'])) {
      const x = sound(name, take);
      const part = (from: number, to: number) => rms(x.slice(from * x.length, to * x.length));
      expect(part(0.25, 0.55), `take ${take}`).toBeGreaterThan(1.7 * part(0, 0.15));
      expect(part(0.25, 0.55), `take ${take}`).toBeGreaterThan(1.7 * part(0.75, 1));
    }
  });

  it('has a relay give up after two or three tries, and the hum run down', () => {
    /** How many times it lands: a sudden rise over the 20 ms before. */
    const lands = (x: Float32Array) => {
      const n = Math.round(0.01 * SOUND_RATE);
      const loud = Array.from({ length: 40 }, (_, i) => rms(x.slice(i * n, (i + 1) * n)));
      const over = loud.map((v, i) => v > 0.12 && v > 2 * (loud[i - 1] ?? 0));
      return over.filter((is, i) => is && !over[i - 1]).length;
    };
    expect([lands(sound('falter')), lands(sound('falter', 1))]).toEqual([3, 2]);
    for (const x of sounds.get('falter')!) {
      expect(level(x, 116, 0.4, 0.15)).toBeGreaterThan(2 * level(x, 60, 0.4, 0.15));
      expect(level(x, 60, 0.95, 0.15)).toBeGreaterThan(level(x, 116, 0.95, 0.15));
    }
  });

  it('tocks lower than it ticks, and turns the mrr up at its end', () => {
    expect(pitchOfEnergy(sound('flasher', 1))).toBeLessThan(0.9 * pitchOfEnergy(sound('flasher')));
    const [first, last] = [
      level(sound('mrr'), 320, 0.1, 0.12),
      level(sound('mrr'), 320, 0.3, 0.12),
    ];
    expect(first).toBeGreaterThan(3 * last);
  });

  it('keeps hens and chicks to round notes, without a hiss', () => {
    for (const [name, take] of all(['cluck', 'cackle']))
      expect(pitchOfEnergy(sound(name, take)), `${name} ${take}`).toBeLessThan(900);
    // Most of a chick's note is the note itself, as it falls.
    expect(pitchOfEnergy(sound('peep'))).toBeLessThan(2600);
    const note = (f: number) => level(sound('peep'), f, 0.14, 0.07);
    expect(note(2200)).toBeGreaterThan(5 * note(4400));
  });

  it('rings the basketball at the note of the air inside it', () => {
    const ring = (f: number) => level(sound('bounce'), f, 0.03, 0.08);
    expect(ring(950)).toBeGreaterThan(4 * ring(1230));
  });
});
