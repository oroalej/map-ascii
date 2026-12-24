import { recite, speak, prayer, throats } from '../devotion';
import { between, buffer, type Build, echo, filter, hertz, mix, noise, nth, puff, type Rand, SOUND_RATE, strike, swell } from '../dsp'; // prettier-ignore
import type { UNDAS_LOOPS, UNDAS_SHOTS } from './undas';

/** One string of a guitar, plucked with a finger: its higher notes are gone first. */
function pluck(out: Float32Array, time: number, note: number, gain: number) {
  const f = hertz(note);
  for (let h = 1; h <= 7 && f * h < 3600; h++)
    // Plucked over the hole, a string has little of each fourth of its notes.
    strike(out, time, f * h * (1 + 0.00012 * h * h), (1.5 - (note - 40) * 0.016) / h ** 0.85, (gain * (h % 4 ? 1 : 0.25)) / h ** 1.35); // prettier-ignore
}

/**
 * Tunes of our own for a guitar by night, four slow bars each: the strings of a chord from the lowest,
 * and over them `[beat, note]`, MIDI.
 */
const TUNES = [
  {
    chords: [[43, 55, 59, 62], [40, 55, 59, 64], [48, 55, 60, 64], [50, 57, 62, 66]], // prettier-ignore
    air: [[0, 71], [2, 74], [3, 71], [4, 67], [6.5, 66], [7, 64], [8, 67], [10, 72], [11, 71], [12, 69], [14.5, 71]], // prettier-ignore
  },
  {
    chords: [[40, 55, 59, 64], [48, 55, 60, 64], [43, 55, 59, 62], [50, 57, 60, 66]], // prettier-ignore
    air: [[0, 67], [1.5, 66], [2, 67], [3, 71], [4, 72], [6, 71], [7, 67], [8, 71], [10, 69], [11, 67], [12, 66], [14, 69]], // prettier-ignore
  },
] as const;
const FINGERS = [0, 1, 2, 3, 2, 1, 2, 1] as const;

/** What a family says over a grave, squeezed into `seconds`, everyone in their own time. */
function murmur(out: Float32Array, line: string, seconds: number, rand: Rand, loop: boolean) {
  const [deep, high] = throats();
  const words = [...prayer(line, seconds), ['-', 0, out.length / SOUND_RATE - seconds] as const];
  for (const [throat, size, pitch, gain, late] of [
    [high, 1.16, 192, 1, 0.02],
    [deep, 1, 112, 0.8, 0.12],
    [high, 1.3, 268, 0.32, 0.2],
  ] as const) {
    const side = new Float32Array(out.length);
    recite(side, throat, words, pitch, 1, rand, { late, loose: 0.06, breath: 0.35, legato: 0.35 });
    mix(out, speak(side, words, size, 0.1, loop), gain);
  }
  // Said to the grave, not to whoever passes by.
  return filter(filter(out, 'low', 950, 0.6, loop), 'high', 90, 0.7, loop);
}

/** A small bell from far off, or one tapped with a fingertip: only its round notes. */
function ding(out: Float32Array, f: number, gain: number) {
  for (const [ratio, decay, loud] of [
    [0.5, 0.55, 0.3],
    [1, 0.5, 1],
    [1.19, 0.34, 0.32],
    [1.5, 0.22, 0.14],
    [2, 0.24, 0.4],
    [3.01, 0.1, 0.12],
  ] as const)
    strike(out, 0.012, f * ratio, decay, gain * loud, false);
}
/** Lets a clip begin and end in silence. */
function faded(x: Float32Array) {
  const [rise, fall] = [0.006 * SOUND_RATE, 0.35 * SOUND_RATE];
  for (let i = 0; i < x.length; i++) x[i]! *= Math.min(1, i / rise, (x.length - 1 - i) / fall);
  return x;
}

export const UNDAS_LOOP_BUILDS: Record<keyof typeof UNDAS_LOOPS, Build> = {
  // A family at prayer, close by: a mother and a father half aloud, and a child after them.
  familyPrayer(rand, take) {
    return murmur(buffer(6), nth(['aoAia,eoiaAoa,uaAio:', 'iaAoaia,oaEiao,aAia:'], take), 5.2, rand, true); // prettier-ignore
  },

  // Hundreds of candles that burn: air that flutters low over the wicks, and a tick of wax now and then.
  wicks(rand) {
    const out = noise(Math.round(5 * SOUND_RATE), rand);
    filter(filter(out, 'low', 190, 0.6), 'high', 60);
    const flutter = swell(out.length, 34, rand),
      sway = swell(out.length, 5, rand);
    for (let i = 0; i < out.length; i++) out[i]! *= (0.7 + 0.3 * flutter[i]!) * (0.75 + 0.25 * sway[i]!); // prettier-ignore
    const wax = filter(noise(8192, rand), 'band', 1150, 0.8);
    const wick = filter(noise(8192, rand), 'band', 620, 0.8);
    for (let k = 0; k < 46; k++) {
      const loud = between(rand, 0.15, 1) ** 2;
      puff(out, k & 1 ? wax : wick, (5 * (k + rand())) / 46, 0.0016, between(rand, 0.003, 0.009), 0.42 * loud, rand); // prettier-ignore
    }
    return filter(out, 'low', 2100, 0.6);
  },

  // A guitar for those who stay the night, plucked softly.
  nightGuitar(rand, take) {
    const beat = 0.6;
    const out = buffer(16 * beat);
    const { chords, air } = nth(TUNES, take);
    chords.forEach((chord, bar) =>
      FINGERS.forEach((string, k) => {
        const time = (bar * 4 + k / 2) * beat + between(rand, 0, 0.022);
        pluck(out, time, chord[string], (k ? 0.3 : 0.62) * between(rand, 0.8, 1));
      }),
    );
    for (const [when, note] of air)
      pluck(out, when * beat + between(rand, 0.004, 0.03), note, between(rand, 0.55, 0.7));
    // The wood it is made of, and fingertips on the strings.
    const skin = filter(noise(4096, rand), 'band', 900, 0.8);
    for (let k = 0; k < 32; k++) puff(out, skin, k * 0.5 * beat, 0.003, 0.012, 0.05, rand);
    mix(out, filter(out.slice(), 'band', 118, 1.4), 0.5);
    return filter(echo(filter(out, 'low', 2600, 0.6), [[0.061, 0.12]], 1200), 'high', 70);
  },
};

export const UNDAS_SHOT_BUILDS: Record<keyof typeof UNDAS_SHOTS, Build> = {
  // A match drawn along its box, and how it catches.
  matchStrike(rand) {
    const out = buffer(0.95);
    const box = filter(noise(8192, rand), 'band', 1500, 0.8);
    const fire = filter(noise(8192, rand), 'band', 520, 0.6);
    puff(out, box, 0.01, 0.045, 0.02, 0.5, rand);
    puff(out, box, 0.075, 0.012, 0.035, 0.75, rand);
    puff(out, fire, 0.1, 0.07, 0.14, 1.3, rand);
    for (let k = 0; k < 6; k++) puff(out, box, between(rand, 0.18, 0.6), 0.001, 0.005, between(rand, 0.1, 0.35), rand); // prettier-ignore
    return faded(filter(out, 'low', 2300, 0.6, false));
  },

  // The bell of the chapel, far off.
  graveBell(rand) {
    const out = buffer(2.4);
    ding(out, 587 * between(rand, 0.995, 1.005), 0.5);
    return faded(filter(echo(out, [[0.09, 0.2]], 900, false), 'low', 1900, 0.6, false));
  },

  // What the family ends with.
  prayerEnd(rand, take) {
    const out = buffer(2.3);
    return faded(murmur(out, nth(['aoaiA,aE:e', 'iaoaA,aE:e'], take), 1.9, rand, false));
  },
};
