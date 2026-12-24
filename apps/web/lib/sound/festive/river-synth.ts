import { many, recite, speak, throats, type Syllable } from '../devotion';
import {
  between,
  bubble,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  swell,
} from '../dsp';
import { sing } from '../music';
import type { RIVER_LOOPS, RIVER_SHOTS } from './river';

/**
 * A slow hymn of our own in F, two verses of four bars that lead into each other, by part from the
 * top: `[note, beats, …]`, 0 rests.
 */
const HYMN: readonly (readonly (readonly number[])[])[] = [
  [
    [69, 1.5, 70, 0.5, 72, 2, 74, 1.5, 72, 0.5, 70, 2, 69, 1, 70, 1, 67, 2, 65, 3, 0, 1],
    [65, 2, 65, 2, 65, 2, 67, 2, 65, 1, 62, 1, 64, 2, 60, 3, 0, 1],
    [60, 2, 57, 2, 62, 2, 62, 2, 60, 1, 58, 1, 58, 2, 57, 3, 0, 1],
    [53, 2, 45, 2, 46, 2, 43, 2, 48, 1, 46, 1, 48, 2, 41, 3, 0, 1],
  ],
  [
    [72, 2, 74, 1, 76, 1, 77, 2, 74, 2, 72, 1, 69, 1, 70, 1, 67, 1, 69, 3, 0, 1],
    [65, 2, 65, 1, 67, 1, 65, 2, 67, 2, 65, 1, 65, 1, 62, 1, 64, 1, 65, 3, 0, 1],
    [57, 2, 58, 1, 60, 1, 62, 2, 58, 2, 57, 1, 60, 1, 58, 1, 58, 1, 60, 3, 0, 1],
    [41, 2, 46, 1, 48, 1, 50, 2, 43, 2, 48, 1, 45, 1, 43, 1, 48, 1, 41, 3, 0, 1],
  ],
];
/** Four bars of four beats, s a beat. */
const BEAT = 0.6;
/** What their mouths do, a bar at a time: all on vowels, no words. */
const VOWELS: readonly Syllable[] = (['a', 'o', 'e', 'o'] as const).flatMap(
  (vowel, bar): Syllable[] =>
  bar === 3 ? [[vowel, 0, 3 * BEAT], ['-', 0, BEAT]] : [[vowel, 0, 2 * BEAT], ['a', 0, 2 * BEAT]], // prettier-ignore
);

export const RIVER_LOOP_BUILDS: Record<keyof typeof RIVER_LOOPS, Build> = {
  // Eight or so of them in a boat, women over men, in four parts and hardly more than a hum; it
  // comes back off the other bank.
  boatHymn(rand, take) {
    const out = buffer(16 * BEAT);
    const [deep, high] = throats();
    nth(HYMN, take).forEach((line, part) => {
      const women = part < 2;
      const side = new Float32Array(out.length);
      for (let k = 0; k < 2; k++)
        sing(side, women ? high : deep, line, BEAT, between(rand, 0.75, 1), rand, {
          late: between(rand, 0.02, 0.1),
          down: 0,
          miss: 0.12,
          shake: between(rand, 0.12, 0.25),
          scoop: between(rand, 0.4, 1),
          breath: 0.05,
        });
      const voices = many(speak(side, VOWELS, women ? 1.16 : 1, 0.12), 2, 0.09, 1200, rand);
      mix(out, voices, [1, 0.6, 0.55, 0.7][part]);
    });
    echo(out, [[0.11, 0.3], [0.19, 0.22], [0.31, 0.14]], 900); // prettier-ignore
    return filter(filter(out, 'low', 1900, 0.6), 'high', 75);
  },

  // Small water slaps at planks in ones and twos, with a knock of wood and air that comes up.
  hulls(rand) {
    const seconds = 5.6;
    const out = buffer(seconds);
    const water = filter(filter(noise(16384, rand), 'band', 330, 0.7), 'low', 620, 0.6);
    const laps = 11;
    for (let k = 0; k < laps; k++) {
      const time = ((k + 0.7 * rand()) / laps) * seconds;
      const gain = between(rand, 0.3, 1);
      puff(out, water, time, 0.07, between(rand, 0.05, 0.12), 1.1 * gain, rand);
      for (let i = 0; i < 5; i++)
        bubble(out, time + 0.05 + 0.3 * rand(), between(rand, 240, 780), gain * between(rand, 0.1, 0.4)); // prettier-ignore
    }
    // So the end of the lap is never quite still.
    const calm = swell(out.length, 4, rand);
    const eddy = filter(noise(out.length, rand), 'band', 300, 0.6);
    for (let i = 0; i < out.length; i++) out[i]! += 0.06 * calm[i]! * eddy[i]!;
    return filter(out, 'high', 90);
  },
};

/** How each boat calls: the note its men are on, and how far up the first goes before the rest. */
const CREWS = [
  { pitch: 138, up: 3, late: 0.05 },
  { pitch: 117, up: 5, late: 0.08 },
  { pitch: 156, up: 2, late: 0.04 },
] as const;
export const RIVER_SHOT_BUILDS: Record<keyof typeof RIVER_SHOTS, Build> = {
  // "Hoy!": one of them, and at once all the others.
  hoy(rand, take) {
    const out = buffer(1.5);
    const { pitch, up, late } = nth(CREWS, take);
    const [deep] = throats();
    const cry = (note: number, wait: number): Syllable[] => [
      ['-', 0, wait],
      ['o', note, 0.24],
      ['i', note - 3, 0.13, 0.7],
      ['-', note - 5, 1.5 - wait - 0.37],
    ];
    const first = cry(up, 0.03);
    const lead = new Float32Array(out.length);
    recite(lead, deep, first, pitch * 1.12, 1, rand, { breath: 0.25, legato: 0.8 });
    mix(out, speak(lead, first, 1, 0.35, false), 0.9);
    const rest = cry(0, 0.34);
    const crew = new Float32Array(out.length);
    for (const own of [0.84, 0.94, 1, 1.09, 1.2])
      recite(crew, deep, rest, pitch * own, between(rand, 0.7, 1), rand, { late: late * rand(), loose: 0.03, breath: 0.4, legato: 0.8 }); // prettier-ignore
    mix(out, many(speak(crew, rest, 1, 0.2, false), 3, 0.07, 1300, rand, false), 0.55);
    return filter(echo(out, [[0.13, 0.12]], 1000, false), 'low', 2400, 0.6, false);
  },
};
