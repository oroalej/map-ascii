import {
  between,
  type Build,
  buffer,
  filter,
  hertz,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  resonate,
  strike,
} from '../dsp';
import { cycle, sing } from '../music';
import type { CHRISTMAS_LOOPS, CHRISTMAS_SHOTS } from './christmas';

/** Old Christmas tunes that belong to nobody any more: 32 beats that lead back round, `[note, beats, …]`. */
const TUNES: readonly { beat: number; line: readonly number[] }[] = [
  // "Jingle Bells", the chorus (J. Pierpont, 1857), up to the half close.
  {
    beat: 0.25,
    line: [
      [71, 1, 71, 1, 71, 2, 71, 1, 71, 1, 71, 2],
      [71, 1, 74, 1, 67, 1.5, 69, 0.5, 71, 4],
      [72, 1, 72, 1, 72, 1.5, 72, 0.5, 72, 1, 71, 1, 71, 1, 71, 1],
      [71, 1, 69, 1, 69, 1, 71, 1, 69, 2, 74, 2],
    ].flat(),
  },
  // "Deck the Halls" (Welsh, "Nos Galan", 16th century): its first line, twice.
  {
    beat: 0.27,
    line: [0, 1].flatMap(() => [
      ...[74, 1.5, 72, 0.5, 71, 1, 69, 1, 67, 1, 69, 1, 71, 1, 67, 1],
      ...[69, 0.5, 71, 0.5, 72, 0.5, 69, 0.5, 71, 1.5, 69, 0.5, 67, 1, 66, 1, 67, 2],
    ]),
  },
  // "Adeste Fideles" (J. F. Wade, 1751), the first two lines.
  {
    beat: 0.3,
    line: [
      [67, 1, 67, 2, 62, 1, 67, 1, 69, 2, 62, 2],
      [71, 1, 69, 1, 71, 1, 72, 1, 71, 2, 69, 1, 67, 1],
      [67, 2, 66, 1, 64, 1, 66, 1, 67, 1, 69, 1, 71, 1],
      [66, 2, 64, 1.5, 62, 0.5, 62, 3],
    ].flat(),
  },
];
/** What each take of a verse has of its tune, in notes, and the call for coins that ends it. */
const VERSES = [8, 14, 11];
const CALL = [0, 0.5, 74, 0.5, 74, 0.5, 74, 0.5, 71, 1, 74, 1.5];

/** Our own tune for the pastoras, a waltz of eight bars, and the chord under each: its bass and two above. */
const PASTORAS = {
  beat: 0.36,
  line: [
    [74, 1, 71, 0.5, 74, 0.5, 79, 1, 78, 1, 76, 0.5, 74, 0.5, 76, 1],
    [72, 1, 69, 0.5, 72, 0.5, 76, 1, 74, 1.5, 72, 0.5, 71, 1],
    [71, 1, 74, 0.5, 71, 0.5, 67, 1, 72, 1, 76, 0.5, 72, 0.5, 69, 1],
    [71, 1, 69, 0.5, 67, 0.5, 66, 1, 67, 2, 74, 1],
  ].flat(),
  chords: [[43, 59, 62], [48, 60, 64], [45, 60, 64], [50, 62, 66], [43, 59, 62], [48, 60, 64], [50, 60, 66], [43, 59, 62]], // prettier-ignore
};
const STRINGS = cycle([1, 0.62, 0.46, 0.3, 0.2, 0.16, 0.1, 0.06]);
/** The throat of a child, and how its small mouth shapes that. */
const CHILD = cycle([1, 0.55, 0.4, 0.22, 0.14, 0.08]);
const MOUTH = [
  [860, 5, 1],
  [1500, 6, 0.6],
  [3300, 5, 0.3],
] as const;
/** Six of them, never quite together or in tune. */
function children(
  out: Float32Array,
  line: readonly number[],
  beat: number,
  rand: Rand,
  loop: boolean,
) {
  // prettier-ignore
  const throats = new Float32Array(out.length);
  for (let i = 0; i < 6; i++)
    sing(throats, CHILD, line, beat, 0.2, rand, {
      late: loop ? between(rand, 0, 0.05) : between(rand, 0.01, 0.05),
      ...{ down: between(rand, -0.12, 0.3), miss: 0.25, shake: 0.1, scoop: 1.2, breath: 0.12 },
    });
  mix(out, resonate(throats, MOUTH, 0.12, loop));
}

const beatsOf = (line: readonly number[]) =>
  line.reduce((all, value, i) => (i & 1 ? all + value : all), 0);
/** Bottle caps on every other half beat, a milk can on the beat, and a triangle at each bar. */
function rhythm(out: Float32Array, beats: number, beat: number, rand: Rand, loop: boolean) {
  const air = filter(noise(8192, rand), 'high', 5200);
  for (let i = 0; i < beats * 2; i++) {
    const at = i * beat * 0.5 + 0.012 + 0.012 * rand();
    const loud = i % 2 ? 0.55 : 0.28;
    puff(out, air, at, 0.002, 0.028, 0.32 * loud, rand);
    for (let cap = 0; cap < 4; cap++)
      strike(out, at + 0.012 * rand(), between(rand, 4600, 9200), 0.025, 0.09 * loud, loop);
    if (i % 2 === 0) {
      const down = i % 8 === 0 ? 1 : 0.55;
      strike(out, at, 196, 0.06, 0.34 * down, loop);
      strike(out, at, 431, 0.03, 0.2 * down, loop);
    }
    if (i % 8 === 0) {
      strike(out, at, 3950, 0.35, 0.05, loop);
      strike(out, at, 6480, 0.25, 0.03, loop);
    }
  }
}

/** A disc of shell or a small bell: a clear note that rings, and the tick of what touched it. */
function chime(out: Float32Array, at: number, note: number, gain: number, loop: boolean) {
  const f = hertz(note);
  strike(out, at, f, 0.32, gain, loop);
  strike(out, at, f * 2.76, 0.1, gain * 0.3, loop);
  if (f * 5.4 < 10000) strike(out, at, f * 5.4, 0.03, gain * 0.2, loop);
}

export const CHRISTMAS_LOOP_BUILDS: Record<keyof typeof CHRISTMAS_LOOPS, Build> = {
  caroling(rand, take) {
    const { beat, line } = nth(TUNES, take);
    const beats = beatsOf(line);
    const out = buffer(beats * beat);
    children(out, line, beat, rand, true);
    rhythm(out, beats, beat, rand, true);
    return out;
  },
  pastoras(rand) {
    const { beat, line, chords } = PASTORAS;
    const out = buffer(chords.length * 3 * beat);
    const violin = new Float32Array(out.length);
    sing(violin, STRINGS, line, beat, 0.3, rand, { late: 0.01, down: 0, miss: 0, shake: 0.16, scoop: 0.3, breath: 0.03 }); // prettier-ignore
    mix(out, filter(violin, 'low', 3200, 0.7));
    const clap = filter(noise(8192, rand), 'band', 1500, 1.2);
    chords.forEach(([bass, ...above], bar) => {
      const at = bar * 3 * beat + 0.01;
      strike(out, at, hertz(bass!), 0.35, 0.34);
      for (const beats of [1, 2])
        above.forEach((note, i) => {
          strike(out, at + beats * beat + 0.012 * i, hertz(note), 0.16, 0.15);
          strike(out, at + beats * beat + 0.012 * i, 2 * hertz(note), 0.07, 0.06);
        });
      puff(out, clap, at + beat, 0.002, 0.03, 0.08, rand);
      puff(out, clap, at + 2 * beat, 0.002, 0.03, 0.06, rand);
    });
    return out;
  },
  sleighBells(rand) {
    const shakes = 16;
    const out = buffer(4.8);
    for (let i = 0; i < shakes; i++)
      for (let bell = 0; bell < 9; bell++) {
        const at = (i * 4.8) / shakes + 0.05 * rand();
        strike(out, at, between(rand, 2300, 5400), between(rand, 0.04, 0.1), i % 2 ? 0.1 : 0.2);
      }
    return out;
  },
  capiz(rand) {
    const out = buffer(5.6);
    // Few enough that each is heard, of a chord that never closes.
    for (let i = 0; i < 17; i++)
      chime(out, 5.6 * ((i + 0.8 * rand()) / 17), nth([84, 88, 91, 95, 98], Math.floor(rand() * 5)), between(rand, 0.12, 0.5), true); // prettier-ignore
    return out;
  },
};

export const CHRISTMAS_SHOT_BUILDS: Record<keyof typeof CHRISTMAS_SHOTS, Build> = {
  carolVerse(rand, take) {
    const { beat, line } = nth(TUNES, take);
    const verse = [...line.slice(0, 2 * nth(VERSES, take)), ...CALL];
    const beats = beatsOf(verse);
    const out = buffer(beats * beat + 0.5);
    children(out, verse, beat, rand, false);
    rhythm(out, beats - 1, beat, rand, false);
    return out;
  },
  // A lantern's lights come on one after the other, from its middle outward.
  parolChime(rand, take) {
    const out = buffer(1.9);
    const notes = nth([[79, 83, 86, 91, 95], [76, 79, 83, 88, 91], [79, 84, 88, 91, 96]], take); // prettier-ignore
    notes.forEach((note, i) => chime(out, 0.005 + i * 0.085, note, between(rand, 0.4, 0.5), false));
    return filter(out, 'low', 8000, 0.7, false);
  },
};
