/** What is heard around a street vendor: the call that a city's pack spells out, and what is served. */
import {
  between,
  buffer,
  type Build,
  echo,
  filter,
  noise,
  nth,
  puff,
  type Rand,
  strike,
  tone,
  voice,
} from './dsp';
import { tremble, VOWELS } from './places';

/** Three vendors' voices, Hz, and how much smaller their mouths are than a grown man's. */
const VOICES = [
  [158, 1],
  [236, 1.17],
  [186, 1.05],
] as const;
/** What is called by whoever has no words of their own. */
const ANY = 'a-o';
/** How long a syllable lasts, s, and the last one, which is drawn out; and how long all may take. */
const BEAT = 0.25;
const LONG = 1.4;
const MOST = 2.05;

type Vowel = keyof typeof VOWELS;
/** Where each consonant brings the second resonance of the mouth, Hz. */
const LOCUS: Record<string, number> = {
  ...{ t: 1700, d: 1700, n: 1500, l: 1250 },
  ...{ k: 1850, g: 1850, p: 900, b: 900, m: 950 },
};
const isStop = (letter: string) => 'ptk'.includes(letter);
const isHum = (letter: string) => 'lmn'.includes(letter);

/** One long call sung in the street: short syllables, and a last one that rises and falls. */
function shout(rand: Rand, words: string, [pitch, mouth]: readonly [number, number]): Float32Array {
  const syllables = [...words.matchAll(/([bdghklmnpt]?)([aeiou])([klmnpt]?)/g)];
  const lead = BEAT * (syllables.length - 1);
  const seconds = lead + Math.min(LONG * between(rand, 0.94, 1.04), MOST - lead);
  const out = buffer(seconds + 0.4);
  const amp = [0, 0];
  const melody: number[] = [];
  const f1: number[] = [];
  const f2: number[] = [];
  const add = (curve: number[], t: number, value: number) => curve.push(t / seconds, value);
  const air = noise(4096, rand);
  /** A little of the air that a consonant lets go. */
  const breathe = (time: number, f: number, rise: number, fall: number, gain: number) =>
    puff(out, filter(air.slice(), 'band', f, 1, false), time, rise, fall, gain, rand);
  syllables.forEach(([, onset = '', vowel, coda = ''], i) => {
    const last = i === syllables.length - 1;
    const t = i * BEAT;
    const end = last ? seconds : t + BEAT;
    const [low, high] = VOWELS[vowel as Vowel].map((f) => f * mouth) as [number, number];
    const from = (LOCUS[onset] ?? high / mouth) * mouth;
    // The lips and the tongue open: at once, or out of a hum, or in an "h" while the voice waits.
    const opens = t + (isStop(onset) ? 0.05 : onset ? 0.07 : 0.03);
    if (isStop(onset)) breathe(t + 0.025, from, 0.004, 0.012, 0.16);
    if (onset === 'h') breathe(t, low, 0.035, 0.03, 0.3);
    if (onset) add(amp, t + 0.02, isHum(onset) ? 0.35 : isStop(onset) ? 0 : 0.12);
    add(f1, t, onset && onset !== 'h' ? 300 : low);
    add(f1, opens + 0.03, low);
    add(f2, t, from);
    add(f2, opens + 0.05, high);
    if (last) {
      for (const [share, level] of [
        [0.1, 0.8],
        [0.4, 1],
        [0.72, 0.7],
      ] as const)
        add(amp, opens + share * (end - opens), level);
      for (const [share, note] of [
        [0.02, 1.1],
        [0.3, 1.36],
        [0.52, 1.34],
        [1, 0.94],
      ] as const)
        add(melody, opens + share * (end - opens), pitch * note);
    } else {
      add(amp, opens + 0.03, 0.7);
      add(melody, t, pitch * 0.98);
      add(melody, end - 0.05, pitch * 1.04);
    }
    // They shut again, on a hum or without a sound.
    const shuts = end - (last ? 0.16 : 0.07);
    if (!coda) {
      if (!last) add(amp, end - 0.03, 0.6);
      return;
    }
    add(amp, shuts, last ? 0.45 : 0.6);
    add(amp, shuts + 0.05, isHum(coda) ? 0.25 : 0);
    add(f1, shuts, low);
    add(f1, shuts + 0.05, 300);
    add(f2, shuts, high);
    add(f2, shuts + 0.05, LOCUS[coda]! * mouth);
    if (isStop(coda)) breathe(shuts + 0.08, LOCUS[coda]! * mouth, 0.004, 0.012, 0.06);
  });
  amp.push(1, 0);
  voice(out, 0, seconds, rand, {
    pitch: tremble(rand, seconds, melody),
    amp,
    formants: [
      [f1, 4, 1],
      [f2, 6, 0.75],
      [2700 * mouth, 5, 0.25],
    ],
    breath: 0.08,
    rasp: 0.06,
  });
  // It comes down the street, off the walls.
  return echo(
    filter(out, 'low', 2600, 0.6, false),
    [
      [0.09, 0.2],
      [0.21, 0.12],
    ],
    1400,
    false,
  );
}

export const HAWKER_SHOTS = {
  shout: (rand, take, words = ANY) => shout(rand, words, nth(VOICES, take)),

  // One portion: a ladle dips in, and taps the rim once.
  scoop(rand) {
    const out = buffer(0.5);
    const f = between(rand, 0.94, 1.06);
    tone(out, 0.01, 0.16, [0, 190 * f, 1, 330 * f], [0, 0, 0.3, 0.8, 1, 0], [1, 0.2]);
    puff(out, filter(noise(4096, rand), 'low', 420, 0.7, false), 0.02, 0.03, 0.03, 0.5, rand);
    const tap = between(rand, 0.2, 0.26);
    strike(out, tap, 1180 * f, 0.03, 0.22, false);
    strike(out, tap, 1960 * f, 0.018, 0.08, false);
    return out;
  },

  // The first taste: "mm!", with the mouth shut.
  mm(rand, take) {
    const out = buffer(0.62);
    const pitch = nth([215, 285], take);
    const melody = [0, 0.98, 0.35, 1.28, 0.55, 1.24, 1, 0.92].map((v, i) =>
      i % 2 ? v * pitch : v,
    );
    voice(out, 0.01, 0.56, rand, {
      pitch: melody,
      amp: [0, 0, 0.18, 0.9, 0.5, 1, 1, 0],
      formants: [
        [290, 3, 1],
        [1050, 6, 0.12],
        [2300, 6, 0.04],
      ],
      breath: 0.03,
      rasp: 0.05,
    });
    return filter(out, 'low', 1500, 0.6, false);
  },
} satisfies Record<string, Build>;
