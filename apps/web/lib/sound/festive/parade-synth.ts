import {
  at,
  between,
  buffer,
  type Build,
  echo,
  filter,
  mix,
  noise,
  nth,
  puff,
  radiate,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
  tone,
  voice,
} from '../dsp';
import { BEAT, blow, brass, each, snare } from '../parade';
import type { PARADE_LOOPS, PARADE_SHOTS } from './parade';

/** Four bars in sixteenths: X accent, x tap, r roll, c a stick across the rim. */
const CADENCES = [
  'X...x...X.x.x...X...x...X.X.x...X...x...X.x.x.x.X.xxX.xxX...rrrr',
  'c...c...c.c.c...c...c...c.c.X...c...c...c.c.c...c.c.c.c.X...rrrr',
  'X..xx.x.c...c...X..xx.x.c...c...X..xx.x.X..xx.x.rrrrX.x.X...c...',
];
/** The one large drum that goes with them, on the left foot. */
const STRIDES = 'X.......x.......X.......x.......X.......x.......X.......x...x...';

/** Off the houses on both sides of the street. */
const WALLS = [
  [0.037, 0.16],
  [0.071, 0.12],
  [0.127, 0.08],
  [0.211, 0.05],
] as const;

export const PARADE_LOOP_BUILDS: Record<keyof typeof PARADE_LOOPS, Build> = {
  // Two drummers who walk beside a contingent: bare strokes, many of them on the rim.
  paradeCadence(rand, take) {
    const out = buffer(16 * BEAT);
    const wires = filter(filter(noise(16384, rand), 'high', 1100), 'low', 4200);
    const hits = [1, 1, 0.45, 0.5, 0.4].map((accent) => snare(accent, wires, rand));
    const beat = (time: number, n: number, gain: number) =>
      mix(out, hits[n]!, gain * between(rand, 0.88, 1.08), (time + 0.005 * rand()) * SOUND_RATE);
    each(nth(CADENCES, take), (time, mark, i) => {
      if (mark === 'c') {
        const wood = between(rand, 0.97, 1.03);
        strike(out, time, 820 * wood, 0.012, 0.85);
        strike(out, time, 1460 * wood, 0.008, 0.5);
        strike(out, time, 330 * wood, 0.02, 0.35);
      } else if (mark === 'r')
        for (let k = 0; k < 3; k++) beat(time + (k * BEAT) / 12, 2 + k, 0.24 + 0.1 * (i % 4));
      else beat(time, mark === 'X' ? (i >> 2) % 2 : 2 + (i % 3), mark === 'X' ? 0.85 : 0.6);
    });
    each(STRIDES, (time, mark) => {
      const g = mark === 'X' ? 0.8 : 0.5;
      strike(out, time, 66, 0.09, 0.6 * g);
      strike(out, time, 112, 0.06, 0.5 * g);
    });
    return radiate(echo(out, WALLS, 1500), 4200, 50);
  },

  // Cloth that is carried flat over people's hands: long slow waves run under it, and its edge flaps.
  paradeFlags(rand) {
    const seconds = 5;
    const out = buffer(seconds);
    const cloth = filter(filter(noise(32768, rand), 'band', 260, 0.6), 'low', 700);
    const edge = filter(filter(noise(16384, rand), 'band', 520, 0.8), 'low', 1100);
    for (let t = 0; t < seconds; t += between(rand, 0.32, 0.6))
      puff(out, cloth, t, between(rand, 0.09, 0.16), 0.11, between(rand, 0.5, 1), rand);
    for (let t = 0.1; t < seconds; t += between(rand, 0.09, 0.2))
      puff(out, edge, t, 0.014, 0.022, between(rand, 0.15, 0.6), rand);
    const wind = swell(out.length, 2, rand);
    for (let i = 0; i < out.length; i++) out[i]! *= 0.6 + 0.4 * wind[i]!;
    return out;
  },
};

/** Our own, of the notes that a bugle has: the lead, two under it and the low brass. `[note, beats, …]`. */
const FANFARES = [
  [
    [65, 0.33, 65, 0.33, 65, 0.34, 70, 1, 70, 0.33, 70, 0.33, 70, 0.34, 74, 1, 74, 0.5, 77, 0.5, 74, 0.5, 77, 0.5, 82, 2.2],
    [62, 0.33, 62, 0.33, 62, 0.34, 65, 1, 65, 0.33, 65, 0.33, 65, 0.34, 70, 1, 70, 0.5, 74, 0.5, 70, 0.5, 74, 0.5, 77, 2.2],
    [58, 0.33, 58, 0.33, 58, 0.34, 62, 1, 62, 0.33, 62, 0.33, 62, 0.34, 65, 1, 65, 1, 65, 1, 74, 2.2],
    [46, 1, 46, 1, 46, 1, 46, 1, 53, 1, 53, 1, 46, 2.2],
  ],
  [
    [70, 0.75, 70, 0.25, 74, 0.5, 77, 0.5, 77, 0.75, 74, 0.25, 77, 1, 82, 0.5, 77, 0.25, 77, 0.25, 74, 0.5, 77, 0.5, 82, 2.2],
    [65, 0.75, 65, 0.25, 70, 0.5, 74, 0.5, 74, 0.75, 70, 0.25, 74, 1, 77, 0.5, 74, 0.25, 74, 0.25, 70, 0.5, 74, 0.5, 77, 2.2],
    [62, 0.75, 62, 0.25, 65, 1, 70, 1, 70, 1, 74, 1, 65, 1, 74, 2.2],
    [46, 1, 46, 1, 53, 1, 46, 1, 53, 1, 53, 1, 46, 2.2],
  ],
] as const; // prettier-ignore

/** An officer's two calls: the words that warn, drawn out, and the one they all wait for. */
const COMMANDS = [
  { seconds: 1.25, warns: 0.55, cuts: 0.68, long: 0.3 },
  { seconds: 0.95, warns: 0.26, cuts: 0.4, long: 0.26 },
] as const;
function command(rand: Rand, take: number): Float32Array {
  const { seconds, warns, cuts, long } = nth(COMMANDS, take);
  const out = buffer(seconds);
  const pitch = 142;
  // "Eyes …": on one note that climbs a little at its end.
  voice(out, 0.01, warns, rand, {
    pitch: [0, pitch * 0.94, 0.25, pitch, 0.8, pitch * 1.04, 1, pitch * 1.12],
    amp: [0, 0, 0.12, 0.6, 0.75, 0.55, 1, 0],
    formants: [
      [[0, 700, 0.35, 660, 0.8, 420, 1, 380], 4, 1],
      [[0, 1250, 0.35, 1350, 0.8, 1950, 1, 2000], 6, 0.7],
      [2650, 5, 0.22],
    ],
    ...{ breath: 0.1, rasp: 0.12 },
  });
  // "… right!": higher, hard, and cut short.
  voice(out, cuts, long, rand, {
    pitch: [0, pitch * 1.35, 0.2, pitch * 1.6, 0.7, pitch * 1.45, 1, pitch * 1.1],
    amp: [0, 0, 0.08, 1, 0.6, 0.85, 0.85, 0.3, 1, 0],
    formants: [
      [[0, 500, 0.25, 760, 0.7, 640, 1, 420], 4, 1],
      [[0, 1050, 0.25, 1320, 0.8, 1900, 1, 1950], 6, 0.75],
      [2700, 5, 0.28],
    ],
    ...{ breath: 0.14, rasp: 0.2 },
  });
  return echo(filter(out, 'low', 2600, 0.6, false), WALLS, 1500, false);
}

/** A drum major's signals: how long each blast is and when. */
const BLASTS = [
  [[0.02, 0.62], [0.78, 0.16], [1.02, 0.16]],
  [[0.02, 0.18], [0.3, 0.18], [0.58, 0.18], [0.86, 0.5]],
] as const; // prettier-ignore

export const PARADE_SHOT_BUILDS: Record<keyof typeof PARADE_SHOTS, Build> = {
  // The whole band at once: cornets in three parts over the low brass, a roll and a crash at the end.
  paradeFanfare(rand, take) {
    const parts = nth(FANFARES, take);
    const out = buffer(4.6);
    const cornet = brass([1, 0.5, 0.22, 0.1, 0.04], [1, 0.95, 0.7, 0.42, 0.24, 0.14, 0.08, 0.04]);
    const low = brass([1, 0.5, 0.2, 0.08], [1, 0.9, 0.55, 0.34, 0.2, 0.11, 0.06]);
    parts.forEach((line, k) => {
      const horn = k === 3 ? low : cornet;
      for (const off of [0.05, -0.07])
        blow(out, horn, line, rand, {
          ...{ gain: [0.26, 0.17, 0.15, 0.24][k]!, off, late: 0.012 * rand() },
          hold: k === 3 ? 0.7 : 0.86,
        });
    });
    const wires = filter(filter(noise(16384, rand), 'high', 1200), 'low', 4600);
    const tap = snare(0.5, wires, rand);
    // The side drums roll up to the last chord.
    for (let k = 0; k < 24; k++) mix(out, tap, 0.1 + 0.012 * k, (2 + k / 24) * SOUND_RATE);
    for (const time of [0.5, 1.5, 3.0]) {
      strike(out, time, 60, 0.1, 0.7, false);
      strike(out, time, 101, 0.07, 0.6, false);
    }
    const plates = filter(filter(noise(32768, rand), 'high', 2400, 0.6), 'low', 5600);
    puff(out, plates, 3.0, 0.004, 0.22, 0.22, rand);
    // `blow` goes round at the end: there is nothing left there but the last chord's fall.
    return radiate(echo(out, WALLS, 1700, false), 4600, 60);
  },

  // A pea whistle: the drum major tells the band what comes next.
  paradeWhistle(rand, take) {
    const out = buffer(nth([1.35, 1.55], take));
    for (const [time, seconds] of nth(BLASTS, take)) {
      const turns = Math.round(seconds * 34);
      const pitch: number[] = [];
      const amp: number[] = [];
      for (let k = 0; k <= 2 * turns; k++) {
        const t = k / (2 * turns);
        const breath = at([0, 0, 0.04 / seconds, 1, 1 - 0.06 / seconds, 0.8, 1, 0], t);
        pitch.push(t, (1900 + 220 * breath + 70 * (k % 2)) * between(rand, 0.995, 1.005));
        amp.push(t, breath * (k % 2 ? 1 : 0.5));
      }
      tone(out, time, seconds, pitch, amp, [1, 0.08]);
    }
    return echo(out, WALLS, 2000, false);
  },

  paradeCommand: command,

  // A block of men brings the left foot down as one: heels on asphalt, and the street answers.
  paradeStamp(rand) {
    const out = buffer(0.95);
    const heel = filter(noise(8192, rand), 'band', 380, 0.8);
    const sole = filter(noise(8192, rand), 'band', 900, 0.6);
    for (let man = 0; man < 48; man++) {
      const time = 0.012 + 0.016 * (rand() + rand());
      const [size, near] = [between(rand, 0.88, 1.12), between(rand, 0.4, 1)];
      strike(out, time, 88 * size, 0.035, 0.12 * near, false);
      strike(out, time, 150 * size, 0.02, 0.1 * near, false);
      puff(out, heel, time, 0.003, 0.018, 0.5 * near, rand);
      puff(out, sole, time, 0.001, 0.008, 0.25 * near, rand);
    }
    return echo(out, WALLS, 1300, false);
  },

  // A long roll on the side drums that swells and falls: what the colors are lowered to.
  paradeRuffle(rand) {
    const out = buffer(2.4);
    const wires = filter(filter(noise(16384, rand), 'high', 900), 'low', 3600);
    const taps = [0.5, 0.45, 0.55].map((accent) => snare(accent, wires, rand));
    const swells = [0, 0.15, 0.4, 0.8, 0.62, 1, 0.9, 0.35, 1, 0.1];
    for (let k = 0; k < 52; k++) {
      const share = k / 51;
      mix(out, taps[k % 3]!, 0.6 * at(swells, share) * between(rand, 0.85, 1.1), (0.01 + 2 * share) * SOUND_RATE); // prettier-ignore
    }
    return radiate(echo(out, WALLS, 1500, false), 3600, 70);
  },

  // A large flag goes down and up again: cloth that fills, and claps once or twice as it turns.
  paradeUnfurl(rand) {
    const out = buffer(1.9);
    const cloth = filter(filter(noise(32768, rand), 'band', 300, 0.7), 'low', 900);
    for (const [time, gain] of [
      [0.02, 0.8],
      [0.34, 1],
      [0.8, 0.7],
      [1.15, 0.5],
    ] as const)
      // prettier-ignore
      puff(out, cloth, time, 0.07, 0.09, gain, rand);
    for (let t = 0.3; t < 1.5; t += between(rand, 0.09, 0.15))
      puff(out, cloth, t, 0.008, 0.018, 0.5 * (1.6 - t), rand);
    return out;
  },
};
