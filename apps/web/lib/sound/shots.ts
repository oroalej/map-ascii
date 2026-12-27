import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  echo,
  filter,
  hertz,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
  tone,
  voice,
} from './dsp';
import { BREEZE_SHOTS } from './breeze';
import { BOUGH_SHOTS } from './boughs';
import { ROOFING_SHOTS } from './roofing';
import { CRITTER_SHOTS } from './critters';
import { STEP_SHOTS } from './footsteps';
import { WADING_SHOTS } from './wading';
import { DEVOTION_SHOTS } from './devotion';
import { CHICKEN_SHOTS } from './chickens';
import { DUCK_SHOTS } from './ducks';
import { FESTIVE_SHOT_BUILDS } from './festive/synth';
import { FIELD_SHOTS } from './fields';
import { HAND_SHOTS } from './hands';
import { HAWKER_SHOTS } from './hawkers';
import { LOT_SHOTS } from './lot-shots';
import { PLACE_SHOTS } from './places';
import { GOLF_SHOTS } from './golf';
import { POWER_SHOTS } from './power';
import { PUSHING_SHOTS } from './pushing';
import { RIVER_SHOTS } from './river';
import { ROAD_SHOTS } from './roads';
import { SWITCH_SHOTS } from './switches';
import type { MadeShot } from './synth';
import { TARP_SHOTS } from './tarps';
import { TOUCH_SHOTS } from './touch';
import { VEHICLE_SHOTS } from './vehicles';
import { WING_SHOTS } from './wings';
import { WORK_SHOTS } from './works';
import { WRECK_SHOTS } from './wrecks';

export const SHOTS: Record<MadeShot, Build> = {
  // A large church bell. A bell is tuned so its partials form hum, prime, tierce (a minor third),
  // quint and nominal; each comes as a close pair that beats, and high ones die first.
  bell(rand) {
    const out = buffer(6);
    const prime = 233;
    for (const [ratio, decay, level, split] of [
      [0.5, 2.6, 0.55, 0.35],
      [1, 1.8, 0.6, 0.5],
      [1.19, 1.9, 0.75, 0.8],
      [1.5, 0.7, 0.3, 0.9],
      [2, 1.3, 0.9, 1.1],
      [2.51, 0.45, 0.35, 1.6],
      [2.66, 0.4, 0.3, 1.9],
      [3.01, 0.75, 0.5, 1.7],
      [4.17, 0.32, 0.35, 2.3],
      [5.43, 0.2, 0.25, 3],
      [6.8, 0.12, 0.2, 4],
      [8.2, 0.08, 0.15, 5],
    ] as const)
      for (const side of [-0.5, 0.5])
        strike(out, 0, prime * ratio + side * split, decay, level * (0.65 + 0.7 * side), false);
    // The clapper's blow.
    const clap = filter(noise(700, rand), 'band', 1900, 0.8, false);
    return mix(
      out,
      clap.map((v, i) => v * Math.min(1, i / 20) * Math.exp(-i / 110)),
      0.9,
    );
  },

  // A rooster's four-part crow, "tik-ti-la-ok": two short notes, a climbing third, and a long last
  // one that peaks and sags. The windpipe adds formants; the loud parts are raspy.
  rooster(rand, take) {
    const { seconds, size, breath, parts } = nth(
      [
        {
          seconds: 2.3,
          size: 1,
          breath: 0.12,
          parts: [
            [0.02, 0.19, [0, 380, 0.4, 520, 1, 440], [0, 0, 0.2, 0.6, 0.7, 0.45, 1, 0], 0.5],
            [0.26, 0.17, [0, 520, 0.5, 690, 1, 640], [0, 0, 0.2, 0.7, 0.7, 0.6, 1, 0], 0.35],
            [0.45, 0.4, [0, 600, 0.6, 830, 1, 780], [0, 0, 0.12, 0.75, 0.8, 0.95, 1, 0], 0.3],
            [
              0.87,
              1.3,
              [0, 700, 0.12, 890, 0.4, 850, 0.75, 700, 0.92, 540, 1, 420],
              [0, 0, 0.06, 1, 0.45, 0.9, 0.8, 0.5, 1, 0],
              0.38,
            ],
          ],
        },
        // A big old bird: deeper, in no hurry, and he holds the last note until it drops.
        {
          seconds: 2.5,
          size: 0.84,
          breath: 0.1,
          parts: [
            [0.02, 0.26, [0, 290, 0.4, 390, 1, 340], [0, 0, 0.2, 0.55, 0.7, 0.4, 1, 0], 0.55],
            [0.36, 0.15, [0, 400, 0.5, 500, 1, 470], [0, 0, 0.2, 0.6, 0.7, 0.5, 1, 0], 0.4],
            [0.55, 0.32, [0, 450, 0.6, 610, 1, 590], [0, 0, 0.12, 0.7, 0.8, 0.85, 1, 0], 0.3],
            [
              0.88,
              1.56,
              [0, 540, 0.08, 670, 0.35, 690, 0.72, 660, 0.88, 520, 1, 300],
              [0, 0, 0.05, 0.9, 0.4, 1, 0.75, 0.8, 0.9, 0.4, 1, 0],
              0.42,
            ],
          ],
        },
        // A young one still learning: hoarse, a note short, and his voice breaks on the last.
        {
          seconds: 1.55,
          size: 1.12,
          breath: 0.4,
          parts: [
            [0.02, 0.13, [0, 560, 0.5, 700, 1, 610], [0, 0, 0.2, 0.7, 0.7, 0.5, 1, 0], 0.9],
            [0.2, 0.34, [0, 640, 0.7, 960, 1, 930], [0, 0, 0.12, 0.6, 0.8, 0.9, 1, 0], 0.7],
            [
              0.6,
              0.82,
              [0, 880, 0.15, 1120, 0.4, 1080, 0.46, 660, 0.8, 610, 1, 430],
              [0, 0, 0.07, 1, 0.38, 0.85, 0.47, 0.35, 0.65, 0.55, 1, 0],
              0.85,
            ],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const formants = sized(
      [
        [[0, 900, 0.5, 1400, 1, 1000], 3, 1],
        [2250, 3.5, 1.4],
        [3500, 4, 0.9],
      ],
      size,
    );
    for (const [time, length, pitch, amp, rasp] of parts)
      voice(out, time, length, rand, { pitch, amp, formants, breath, rasp });
    return out;
  },

  // A street dog, "arf-arf": the jaw snaps open, so it starts at full force and is over in a tenth of
  // a second. The folds are driven too hard to vibrate evenly: every other pulse is weaker (the
  // octave below) and much of it is noise.
  bark(rand, take) {
    const { seconds, size, growl, barks } = nth(
      [
        {
          seconds: 0.75,
          size: 1,
          growl: 0,
          barks: [
            [0.01, 0.15, 1, 1],
            [0.36, 0.17, 0.94, 0.85],
          ],
        },
        // A big one behind a gate: a low "woof", and after a while another.
        {
          seconds: 1.15,
          size: 0.62,
          growl: 0,
          barks: [
            [0.01, 0.24, 0.42, 1],
            [0.7, 0.27, 0.38, 0.85],
          ],
        },
        // A lap dog's yaps.
        {
          seconds: 0.85,
          size: 1.4,
          growl: 0,
          barks: [
            [0.01, 0.09, 1.9, 0.8],
            [0.17, 0.085, 1.98, 1],
            [0.31, 0.085, 1.84, 0.8],
            [0.6, 0.1, 2.05, 0.95],
          ],
        },
        // One that growls before it speaks up.
        { seconds: 1, size: 0.84, growl: 0.45, barks: [[0.5, 0.2, 0.72, 1]] },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const rush = filter(noise(8192, rand), 'band', 1300 * size, 0.8);
    if (growl)
      voice(out, 0.01, growl, rand, {
        pitch: [0, 84, 0.6, 104, 1, 92],
        amp: [0, 0, 0.35, 0.35, 0.8, 0.6, 1, 0],
        formants: [
          [430, 3, 1],
          [1150, 4, 0.5],
        ],
        breath: 0.4,
        rasp: 1,
      });
    const formants = sized(
      [
        [[0, 620, 0.25, 980, 0.6, 820, 1, 520], 3, 1],
        [[0, 1500, 0.25, 1900, 1, 1350], 3.5, 0.75],
        [3100, 3, 0.35],
      ],
      size,
    );
    for (const [time, length, f, level] of barks) {
      const amp = [0, 0, 0.05, 0.8, 0.25, 1, 0.5, 0.5, 0.75, 0.12, 1, 0];
      for (const [octave, share, rasp] of [
        [1, 1, 0.9],
        [0.5, 0.75, 1],
      ] as const)
        voice(out, time, length, rand, {
          pitch: scaled([0, 390, 0.25, 455, 0.55, 430, 1, 330], f * octave),
          amp: scaled(amp, level * share),
          formants,
          breath: 0.55,
          rasp,
        });
      puff(out, rush, time, 0.003, 0.018, 0.5 * level, rand);
    }
    return echo(out, [[0.045, 0.12]], 1600, false);
  },

  // A cat, "m-ee-ow": closed lips hum, the mouth opens on a bright vowel, then rounds shut. The pitch
  // trembles, and the voice frays as the breath runs out.
  meow(rand, take) {
    const { seconds, size, tune, fray } = nth(
      [
        {
          seconds: 0.9,
          size: 1,
          tune: [0, 450, 0.3, 640, 0.55, 615, 1, 390],
          fray: [0.45, 0.45, 1],
        },
        // A kitten's "mew".
        {
          seconds: 0.36,
          size: 1.35,
          tune: [0, 740, 0.35, 1040, 0.6, 980, 1, 720],
          fray: [0.2, 0.17, 2],
        },
        // A tom who wants to be let in: "meeeee-ow".
        {
          seconds: 1.65,
          size: 0.9,
          tune: [0, 360, 0.18, 505, 0.4, 480, 0.62, 560, 0.8, 440, 1, 270],
          fray: [0.95, 0.7, 0.8],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds + 0.05);
    const pitch: number[] = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      pitch.push(t, at(tune, t) * between(rand, 0.975, 1.025));
    }
    const amp: Curve = [0, 0, 0.1, 0.22, 0.28, 0.9, 0.55, 1, 0.8, 0.45, 1, 0];
    const formants = sized(
      [
        [[0, 420, 0.12, 450, 0.32, 950, 0.55, 1250, 1, 560], 3.5, 1],
        [[0, 1300, 0.12, 1500, 0.32, 2450, 0.55, 1800, 1, 950], 4, 1.3],
        [[0, 3000, 0.4, 3700, 1, 3000], 4, 0.8],
      ],
      size,
    );
    voice(out, 0.01, seconds, rand, { pitch, amp, formants, breath: 0.16, rasp: 0.4 });
    // The fraying: a hoarse octave below that comes in with the "ow".
    const [time, length, f] = fray;
    voice(out, time, length, rand, {
      pitch: scaled([0, 312, 0.4, 275, 1, 195], f),
      amp: [0, 0, 0.4, 0.3, 0.75, 0.22, 1, 0],
      formants: sized(
        [
          [[0, 1200, 1, 560], 3, 1],
          [[0, 1900, 1, 950], 4, 0.8],
        ],
        size,
      ),
      breath: 0.5,
      rasp: 0.8,
    });
    return out;
  },

  // A cat taken by surprise: "mrr?", rolled softly behind closed lips and turning up at the end.
  mrr(rand, take) {
    const { seconds, pitch, rolls } = nth(
      [
        { seconds: 0.42, pitch: [0, 295, 0.35, 330, 0.7, 390, 1, 520], rolls: 27 },
        // Shorter, and it wonders twice.
        { seconds: 0.36, pitch: [0, 340, 0.3, 390, 0.5, 350, 1, 540], rolls: 24 },
      ],
      take,
    );
    const out = buffer(seconds + 0.06);
    voice(out, 0.01, seconds, rand, {
      pitch,
      amp: [0, 0, 0.18, 0.7, 0.6, 1, 0.82, 0.6, 1, 0],
      formants: [
        [[0, 360, 1, 620], 3, 1],
        [[0, 1050, 1, 1500], 4, 0.3],
      ],
      breath: 0.05,
      rasp: 0.15,
    });
    // The roll lets go as the voice climbs.
    for (let i = 0; i < out.length; i++) {
      const t = i / out.length;
      out[i]! *= 1 - 0.4 * (1 - t) * (1 + Math.sin((2 * Math.PI * rolls * i) / SOUND_RATE));
    }
    return filter(out, 'low', 1700, 0.6, false);
  },

  // Tree sparrows (maya) on the wires: dry "chip" notes that shoot up and drop within 70 ms.
  chirp(rand, take) {
    const { seconds, stretch, note, chips } = nth(
      [
        {
          seconds: 0.95,
          stretch: 1,
          note: [2900, 5100, 3000],
          chips: [
            [0.01, 1, 0.9],
            [0.27, 1.07, 0.7],
            [0.44, 0.96, 1],
            [0.74, 1.03, 0.6],
          ],
        },
        // A squabble: a run of short, low notes and a last sharp one.
        {
          seconds: 0.8,
          stretch: 0.65,
          note: [2500, 4100, 2300],
          chips: [
            [0.01, 0.95, 0.7],
            [0.085, 1.02, 0.9],
            [0.16, 0.98, 1],
            [0.23, 1.06, 0.95],
            [0.305, 0.97, 0.85],
            [0.375, 1.03, 0.75],
            [0.45, 0.94, 0.6],
            [0.64, 1.3, 0.9],
          ],
        },
        // "Chee-lip, chee-lip, chee-lip": pairs, high and then low.
        {
          seconds: 1.2,
          stretch: 1.3,
          note: [3700, 4700, 2700],
          chips: [
            [0.01, 1.14, 0.65],
            [0.105, 0.78, 1],
            [0.45, 1.11, 0.6],
            [0.545, 0.76, 0.9],
            [0.93, 1.16, 0.6],
            [1.025, 0.79, 0.95],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const [from, peak, to] = note;
    for (const [time, f, level] of chips) {
      const length = between(rand, 0.06, 0.08) * stretch;
      const top = peak * f;
      tone(
        out,
        time,
        length,
        [
          0,
          from * f,
          0.28,
          top,
          0.55,
          top * between(rand, 0.65, 0.85),
          0.72,
          top * between(rand, 0.7, 0.9),
          1,
          to * f,
        ],
        [0, 0, 0.18, level, 0.5, level * 0.55, 0.7, level * 0.8, 1, 0],
        [1, 0.14],
      );
    }
    return out;
  },

  // A pigeon: a soft "coo", a rolling "roo-coo-coo", and a falling last note, almost pure tones.
  coo(rand, take) {
    const { seconds, notes, rolls } = nth(
      [
        {
          seconds: 2,
          notes: [
            [0.02, 0.24, [0, 270, 0.5, 325, 1, 300], [0, 0, 0.4, 0.45, 1, 0]],
            [1.05, 0.72, [0, 330, 0.25, 385, 0.6, 340, 1, 262], [0, 0, 0.2, 0.95, 0.6, 0.7, 1, 0]],
          ],
          rolls: [[0.33, 13, 315, 95]],
        },
        // A deeper one, puffed up and turning on the spot: "rrroo-coo … rrroo-coo".
        {
          seconds: 1.9,
          notes: [
            [0.41, 0.3, [0, 262, 0.3, 300, 1, 214], [0, 0, 0.25, 0.9, 0.6, 0.6, 1, 0]],
            [1.33, 0.42, [0, 270, 0.25, 318, 1, 205], [0, 0, 0.2, 1, 0.6, 0.7, 1, 0]],
          ],
          rolls: [
            [0.02, 8, 222, 45],
            [0.89, 9, 226, 58],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const partials = [1, 0.22, 0.1, 0.03];
    for (const [time, length, pitch, amp] of notes) tone(out, time, length, pitch, amp, partials);
    // The throat flutters: short beats that run together.
    for (const [time, beats, low, rise] of rolls)
      for (let k = 0; k < beats; k++) {
        const f = low + rise * Math.sin((Math.PI * k) / (beats + 1));
        const g = 0.45 + 0.5 * Math.sin((Math.PI * (k + 1)) / (beats + 1));
        tone(
          out,
          time + k * 0.045,
          0.062,
          [0, f, 0.5, f * 1.04, 1, f],
          [0, 0, 0.45, g, 1, 0],
          partials,
        );
      }
    const air = filter(noise(out.length, rand), 'band', 700, 1, false);
    const loud = filter(out.map(Math.abs), 'low', 20, 0.6, false);
    return mix(
      out,
      air.map((v, i) => v * loud[i]!),
      0.35,
    );
  },

  // A jeepney's paired horns, a third apart: a short toot, then a longer one a fourth higher.
  jeepHorn(rand, take) {
    const { seconds, pair, toots } = nth(
      [
        {
          seconds: 0.85,
          pair: 1.262,
          toots: [
            [0.01, 0.15, 370],
            [0.23, 0.55, 494],
          ],
        },
        // Someone is in the way: one long lean on a deeper pair.
        { seconds: 1.25, pair: 1.19, toots: [[0.01, 1.15, 330]] },
        // Any passengers? Three fast peeps.
        {
          seconds: 0.55,
          pair: 1.335,
          toots: [
            [0.01, 0.085, 440],
            [0.165, 0.085, 440],
            [0.32, 0.13, 440],
          ],
        },
        // The owner's pride: a row of trumpets on an air tank that play a little flourish.
        {
          seconds: 1.45,
          pair: 0.5,
          toots: [
            [0.01, 0.1, hertz(69)],
            [0.12, 0.1, hertz(73)],
            [0.23, 0.1, hertz(71)],
            [0.34, 0.2, hertz(76)],
            [0.56, 0.1, hertz(74)],
            [0.67, 0.1, hertz(71)],
            [0.78, 0.55, hertz(73)],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length, f] of toots)
      for (const ratio of [1, pair]) horn(out, time, length, f * ratio, rand);
    return out;
  },

  // A tricycle's single small horn: a thin, buzzing "meep-meep".
  tricycleHorn(rand, take) {
    const { seconds, f, bright, beeps } = nth(
      [
        {
          seconds: 0.55,
          f: 455,
          bright: 3100,
          beeps: [
            [0.01, 0.13],
            [0.21, 0.28],
          ],
        },
        // One tap, to say "passing".
        { seconds: 0.24, f: 520, bright: 3500, beeps: [[0.01, 0.13]] },
        // Three quick ones for a fare.
        {
          seconds: 0.5,
          f: 415,
          bright: 2900,
          beeps: [
            [0.01, 0.075],
            [0.145, 0.075],
            [0.28, 0.13],
          ],
        },
        // A long one at a blind corner, on a tired battery.
        { seconds: 0.95, f: 350, bright: 2600, beeps: [[0.01, 0.85]] },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length] of beeps) horn(out, time, length, f, rand, bright);
    return out;
  },

  // A thumb bell: the lever spins two loose washers against a small steel dome, twice.
  bikeBell(rand, take) {
    const { tune, spins } = nth(
      [
        {
          tune: 1,
          spins: [
            [0.01, 6],
            [0.42, 7],
          ],
        },
        // A smaller dome and an impatient thumb: two flicks and a full push.
        {
          tune: 1.19,
          spins: [
            [0.01, 2],
            [0.19, 2],
            [0.37, 9],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(1.9);
    for (const [start, hits] of spins)
      for (let k = 0; k < hits; k++) {
        const time = start + k * between(rand, 0.036, 0.042);
        const g = between(rand, 0.6, 1);
        for (const [f, decay, level] of [
          [2310, 0.3, 1],
          [2322, 0.28, 0.8],
          [5480, 0.12, 0.5],
          [5515, 0.11, 0.4],
          [8900, 0.04, 0.25],
        ] as const)
          strike(out, time, f * tune, decay, g * level, false);
      }
    return out;
  },

  // The ice cream vendor's brass hand bell: the clapper hits one side, then the other.
  vendorBell(rand, take) {
    const { tune, shakes } = nth(
      [
        { tune: 1, shakes: [12] },
        // Another cart, another bell: three short shakes.
        { tune: 0.86, shakes: [3, 3, 5] },
        // Asked for: two swings, there and back, or three.
        { tune: 0.95, shakes: [2, 2] },
        { tune: 0.9, shakes: [2, 2, 2] },
      ],
      take,
    );
    const out = buffer(1.8);
    let time = 0.01;
    for (const strokes of shakes) {
      for (let k = 0; k < strokes; k++) {
        const side = k % 2;
        const g = between(rand, 0.6, 1) * (side ? 0.8 : 1);
        for (const [f, decay, level] of [
          [1586, 0.26, 0.8],
          [1597, 0.24, 0.7 - 0.4 * side],
          [3905, 0.12, 0.55 + 0.35 * side],
          [3948, 0.11, 0.5],
          [6980, 0.045, 0.45],
          [9100, 0.02, 0.2],
        ] as const)
          strike(out, time, f * tune, decay, g * level, false);
        time += (side ? 0.098 : 0.082) * between(rand, 0.9, 1.12);
      }
      time += 0.2;
    }
    return out;
  },

  // A cigarette vendor clacks the lid of a wooden box to be noticed: "takatak, takatak".
  takatak(rand, take) {
    const clacks = nth(
      [
        [
          [0.01, 0.75, 1],
          [0.115, 0.5, 1.12],
          [0.215, 1, 0.94],
          [0.5, 0.7, 1],
          [0.602, 0.5, 1.12],
          [0.705, 0.95, 0.94],
        ],
        // "Tak … tak … takatakatak", on a smaller box.
        [
          [0.01, 1, 1.16],
          [0.27, 0.9, 1.16],
          [0.53, 0.75, 1.22],
          [0.605, 0.5, 1.36],
          [0.68, 0.75, 1.22],
          [0.755, 0.5, 1.36],
          [0.83, 1, 1.14],
        ],
      ] as const,
      take,
    );
    const out = buffer(1.1);
    const knock = filter(noise(8192, rand), 'band', 1800, 0.7);
    for (const [time, level, tune] of clacks) {
      for (const [f, decay, gain] of [
        [390, 0.013, 0.5],
        [870, 0.012, 1],
        [1420, 0.008, 0.8],
        [2350, 0.005, 0.6],
        [3700, 0.003, 0.4],
      ] as const)
        strike(out, time, f * tune * between(rand, 0.98, 1.02), decay, gain * level, false);
      puff(out, knock, time, 0.0005, 0.005, 1.4 * level, rand);
      // The lid chatters as it settles.
      puff(out, knock, time + 0.019, 0.0005, 0.003, 0.4 * level, rand);
    }
    return out;
  },

  // A diesel locomotive's horn: two air chimes a minor third apart, swelling as the valve opens.
  trainHorn(rand, take) {
    const { seconds, tune, blasts } = nth(
      [
        { seconds: 2.6, tune: 1, blasts: [[0.01, 1.95]] },
        // The next engine, a tone lower, for a crossing: long, short, long.
        {
          seconds: 3.1,
          tune: 0.89,
          blasts: [
            [0.01, 0.8],
            [0.98, 0.26],
            [1.4, 1.1],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length] of blasts)
      for (const [note, level] of [
        [311, 1],
        [370, 0.85],
      ] as const) {
        const f = note * tune;
        voice(out, time, length, rand, {
          pitch: [0, f * 0.93, 0.09, f, 0.93, f * 0.998, 1, f * 0.95],
          amp: [0, 0, 0.05, 0.6 * level, 0.14, level, 0.92, level * 0.95, 1, 0],
          formants: [
            [f * 1.6, 0.8, 1],
            [1250, 1.2, 1.3],
            [2500, 1.4, 1.3],
          ],
          breath: 0.1,
          rasp: 0.06,
        });
      }
    return echo(
      out,
      [
        [0.13, 0.2],
        [0.31, 0.14],
        [0.52, 0.08],
      ],
      1300,
      false,
    );
  },

  // A carabao: a grunt that opens into a low, hoarse, nasal groan.
  moo(rand, take) {
    const { seconds, size, calls } = nth(
      [
        {
          seconds: 1.75,
          size: 1,
          calls: [
            [0.01, 0.24, [0, 74, 0.4, 92, 1, 70], [0, 0, 0.2, 0.7, 0.6, 0.5, 1, 0], 0.3, 0.9],
            [
              0.3,
              1.35,
              [0, 82, 0.3, 122, 0.65, 112, 1, 72],
              [0, 0, 0.12, 0.6, 0.35, 1, 0.7, 0.75, 1, 0],
              0.22,
              0.55,
            ],
          ],
        },
        // A calf calls for her: higher, thinner, and it quavers; then a snort.
        {
          seconds: 1.5,
          size: 1.45,
          calls: [
            [
              0.01,
              0.95,
              [0, 168, 0.2, 232, 0.4, 214, 0.55, 238, 0.7, 210, 1, 150],
              [0, 0, 0.1, 0.8, 0.4, 1, 0.75, 0.7, 1, 0],
              0.15,
              0.4,
            ],
            [1.12, 0.26, [0, 120, 1, 88], [0, 0, 0.15, 0.4, 0.5, 0.25, 1, 0], 0.9, 0.9],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const formants = sized(
      [
        [[0, 240, 0.35, 470, 0.7, 430, 1, 280], 4, 1],
        [[0, 700, 0.35, 1020, 1, 780], 5, 0.7],
        [2100, 4, 0.22],
      ],
      size,
    );
    for (const [time, length, pitch, amp, breath, rasp] of calls)
      voice(out, time, length, rand, { pitch, amp, formants, breath, rasp });
    return out;
  },

  // A basketball on concrete: a thud, and the air inside ringing at the notes of a 24 cm sphere.
  bounce(rand, take) {
    const { seconds, bounces } = nth(
      [
        {
          seconds: 2,
          bounces: [
            [0.01, 1],
            [0.64, 0.75],
            [1.13, 0.55],
            [1.51, 0.4],
          ],
        },
        // Someone brings it up the court: an even dribble, then two quick low ones.
        {
          seconds: 1.75,
          bounces: [
            [0.01, 0.85],
            [0.39, 1],
            [0.77, 0.9],
            [1.15, 1],
            [1.36, 0.6],
            [1.55, 0.65],
          ],
        },
        // Nobody caught it: the bounces crowd together until it rolls.
        {
          seconds: 1.8,
          bounces: [
            [0.01, 1],
            [0.45, 0.72],
            [0.78, 0.53],
            [1.03, 0.39],
            [1.21, 0.29],
            [1.34, 0.21],
            [1.44, 0.16],
            [1.51, 0.12],
            [1.565, 0.09],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const slap = filter(noise(8192, rand), 'band', 1500, 0.5);
    for (const [time, level] of bounces) {
      for (const [f, decay, gain] of [
        [92, 0.02, 0.7],
        [178, 0.018, 1],
        [340, 0.013, 0.8],
        [946, 0.034, 0.5],
        [1519, 0.02, 0.28],
        [2043, 0.016, 0.18],
      ] as const)
        strike(out, time, f * between(rand, 0.985, 1.015), decay, gain * level, false);
      puff(out, slap, time, 0.001, 0.005, 0.9 * level * level, rand);
    }
    return out;
  },

  // An aerial shell heard from the street: the boom, its roll off the houses, then the crackle.
  burst(rand, take) {
    const { tune, booms, stars } = nth(
      [
        { tune: 1, booms: [[0.01, 1]], stars: 130 },
        // A bigger one higher up: a deep thud, and only a few stars that crackle.
        { tune: 0.7, booms: [[0.01, 1]], stars: 28 },
        // A shell of small shells: four more reports, one after the other.
        {
          tune: 1.25,
          booms: [
            [0.01, 1],
            [0.55, 0.5],
            [0.74, 0.62],
            [0.86, 0.45],
            [1.12, 0.55],
          ],
          stars: 60,
        },
      ] as const,
      take,
    );
    const out = buffer(2.6);
    const low = filter(noise(16384, rand), 'low', 420 * tune, 0.7);
    const crack = filter(noise(8192, rand), 'band', 900 * tune, 0.5);
    for (const [time, g] of booms) {
      strike(out, time, 66 * tune, 0.08, 0.5 * g, false);
      strike(out, time, 124 * tune, 0.05, 0.6 * g, false);
      puff(out, low, time, 0.002, 0.1, 2.6 * g, rand);
      puff(out, crack, time, 0.0008, 0.022, 2.2 * g, rand);
    }
    for (const [time, g] of [
      [0.12, 0.35],
      [0.21, 0.25],
      [0.36, 0.2],
    ] as const)
      puff(out, low, time, 0.02, 0.13, 3.2 * g, rand);
    const spark = filter(noise(8192, rand), 'band', 3200, 0.5);
    for (let i = 0; i < stars; i++) {
      // Stars start popping together and the last ones straggle.
      const t = 0.3 + 0.35 * rand() + 1.5 * rand() ** 2.2;
      const g = (0.15 + 0.85 * rand() ** 3) * Math.min(1, (2.6 - t) / 1.4);
      puff(out, spark, t, 0.0003, between(rand, 0.0015, 0.006), 1.4 * g, rand);
    }
    // The ear, like the air, flattens so loud a peak.
    return echo(out.map(Math.tanh), [[0.16, 0.18]], 1500, false);
  },

  // Thunder a few kilometres off: each bend of the channel arrives in its own time, and the later
  // peals come from farther away, so duller.
  thunder(rand, take) {
    const { seconds, dull, peals } = nth(
      [
        {
          seconds: 5.2,
          dull: [0, 420, 0.3, 230, 1, 110],
          peals: [
            [0.02, 0.12, 0.35, 0.5],
            [0.45, 0.05, 0.4, 1],
            [0.95, 0.15, 0.4, 0.75],
            [1.55, 0.1, 0.5, 0.8],
            [2.3, 0.25, 0.6, 0.55],
            [3.1, 0.3, 0.55, 0.35],
          ],
        },
        // Closer: it cracks first, then rolls away.
        {
          seconds: 4.4,
          dull: [0, 1100, 0.1, 520, 0.4, 220, 1, 95],
          peals: [
            [0.02, 0.012, 0.09, 1],
            [0.17, 0.02, 0.2, 0.95],
            [0.5, 0.1, 0.4, 0.8],
            [1.3, 0.2, 0.5, 0.6],
            [2.2, 0.3, 0.5, 0.35],
          ],
        },
        // Beyond the mountain: a long, low mutter that swells and sinks.
        {
          seconds: 5.8,
          dull: [0, 130, 0.45, 190, 1, 90],
          peals: [
            [0.02, 1, 0.5, 0.45],
            [1.35, 0.7, 0.4, 1],
            [2.6, 0.3, 0.35, 0.6],
            [3.3, 0.5, 0.45, 0.8],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const n = out.length;
    const near = filter(filter(noise(n, rand), 'low', dull, 0.6, false), 'low', 600);
    const flutter = swell(n, 70, rand);
    const roll = new Float32Array(n);
    for (const [time, rise, fall, g] of peals)
      puff(roll, new Float32Array([1]), time, rise, fall, g, rand);
    return near.map(
      (v, i) => v * roll[i]! * (0.45 + 0.9 * flutter[i]!) * Math.min(1, (n - i) / 22050),
    );
  },

  // A tokay gecko on the wall: a chuckle winding up, then its name, "tuko! tuko! tuko!".
  gecko(rand, take) {
    const { tune, chuckles, gap, names } = nth(
      [
        {
          tune: 1,
          chuckles: 6,
          gap: 0.115,
          names: [
            [0.98, 0.9],
            [1.8, 1],
            [2.66, 0.85],
          ],
        },
        // A bigger one that skips the warm-up and calls four times, slower and weaker each time.
        {
          tune: 0.8,
          chuckles: 2,
          gap: 0.16,
          names: [
            [0.42, 1],
            [1.08, 0.92],
            [1.83, 0.75],
            [2.72, 0.5],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(3.5);
    const call = (time: number, seconds: number, pitch: Curve, amp: Curve, open: Curve) =>
      voice(out, time, seconds, rand, {
        pitch: scaled(pitch, tune),
        amp,
        formants: sized(
          [
            [open, 4, 1],
            [2350, 4, 0.6],
            [3600, 4, 0.25],
          ],
          tune,
        ),
        breath: 0.25,
        rasp: 0.5,
      });
    for (let k = 0; k < chuckles; k++) {
      const g = 0.35 + 0.09 * k;
      call(0.01 + k * gap, 0.055, [0, 330, 1, 240], [0, 0, 0.15, g, 1, 0], [0, 900, 1, 700]);
    }
    for (const [time, g] of names) {
      call(
        time,
        0.13,
        [0, 420, 0.7, 560, 1, 520],
        [0, 0, 0.12, 0.8 * g, 0.6, 0.6 * g, 1, 0],
        [0, 850, 1, 1000],
      );
      call(
        time + 0.19,
        0.29,
        [0, 500, 0.2, 470, 1, 290],
        [0, 0, 0.05, g, 0.4, 0.8 * g, 1, 0],
        [0, 1250, 0.4, 1500, 1, 900],
      );
    }
    return out;
  },

  // An electric school bell: the hammer drums on a steel gong 24 times a second.
  schoolBell(rand) {
    const out = buffer(2.2);
    const gong = buffer(1.2);
    for (const [f, decay, level] of [
      [1035, 0.13, 0.55],
      [2480, 0.12, 1],
      [2497, 0.11, 0.7],
      [4390, 0.07, 0.7],
      [4432, 0.06, 0.5],
      [6610, 0.03, 0.4],
      [8900, 0.015, 0.25],
    ] as const)
      strike(gong, 0, f, decay, level, false);
    const tap = filter(noise(8192, rand), 'band', 3000, 0.7);
    for (let k = 0; k < 38; k++) {
      const time = 0.01 + (k + 0.12 * rand()) / 24;
      const start = Math.floor(time * SOUND_RATE);
      const g = between(rand, 0.75, 1.1);
      mix(out, gong.subarray(0, out.length - start), g, start);
      puff(out, tap, time, 0.0003, 0.002, 1.1 * g, rand);
    }
    return out;
  },

  // A bus's air brakes: the valve pops open, and the hiss drops as the pressure does.
  airBrake(rand, take) {
    const { seconds, amp, pops, shut } = nth(
      [
        {
          seconds: 0.85,
          amp: [0, 0, 0.012, 1, 0.12, 0.8, 0.55, 0.38, 0.78, 0.1, 1, 0],
          pops: [0.004],
          shut: 0.66,
        },
        // Two dabs at the pedal: "tss-tssh".
        {
          seconds: 0.7,
          amp: [
            0, 0, 0.012, 0.9, 0.1, 0.55, 0.24, 0.03, 0.36, 0.01, 0.372, 1, 0.5, 0.6, 0.78, 0.05, 1,
            0,
          ],
          pops: [0.004, 0.253],
          shut: 0.56,
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    const n = out.length;
    const jet = filter(noise(n, rand), 'band', [0, 5600, 0.3, 4300, 1, 2500], 0.55, false);
    const pipework = filter(noise(n, rand), 'band', 1150, 1.5, false);
    for (let i = 0; i < n; i++) out[i] = (jet[i]! + pipework[i]! * 0.45) * at(amp, i / n);
    for (const time of pops) strike(out, time, 240, 0.012, 0.6, false);
    // The valve shuts with a last sneeze.
    puff(out, jet, shut, 0.003, 0.018, 0.5, rand);
    return out;
  },

  // A barn swallow on a wire: a hurried run of squeaks and slurs, a dry rattle, a last rising note.
  twitter(rand, take) {
    const { notes, pace, rattle, last } = nth(
      [
        { notes: 13, pace: 1, rattle: 11, last: [3000, 4300, 5600] },
        // Another, less hurried: half the notes, a long rattle, and it ends falling.
        { notes: 6, pace: 1.75, rattle: 22, last: [5200, 4400, 2600] },
      ] as const,
      take,
    );
    const out = buffer(2);
    let time = 0.01;
    const slur = (seconds: number, from: number, by: number, to: number, g: number) => {
      tone(
        out,
        time,
        seconds,
        [0, from, 0.45, by, 1, to],
        [0, 0, 0.25, g, 0.7, g * 0.7, 1, 0],
        [1, 0.16],
      );
    };
    for (let k = 0; k < notes; k++) {
      const seconds = between(rand, 0.035, 0.085) * pace;
      const f = between(rand, 2700, 4300);
      const shape = rand();
      const g = between(rand, 0.45, 1);
      if (shape < 0.4) slur(seconds, f * 1.35, f * 1.15, f * 0.8, g);
      else if (shape < 0.7) slur(seconds, f * 0.85, f * 1.45, f, g);
      else slur(seconds, f * 1.2, f * 0.85, f * 1.3, g);
      time += seconds + between(rand, 0.012, 0.04) * pace;
    }
    time += 0.02;
    for (let k = 0; k < rattle; k++) {
      slur(0.011, 4700 - 70 * k, 3900 - 60 * k, 2500, 0.55 + 0.03 * k);
      time += 0.027;
    }
    time += 0.03;
    slur(0.13, last[0], last[1], last[2], 0.8);
    return out;
  },

  // Something in the balete tree: a far, breathy "oooh" that wavers up and sinks away.
  ghost(rand, take) {
    const { waver, amp } = nth(
      [
        {
          waver: [0.8, 0.9, 1.06, 1.18, 1.22, 1.17, 1.2, 1.12, 1.14, 1.03, 0.98, 0.86, 0.74],
          amp: [0, 0, 0.35, 1, 0.6, 0.85, 1, 0],
        },
        // Or a woman who weeps: two sobs, higher, each sliding down.
        {
          waver: [1.5, 1.86, 1.78, 1.6, 1.42, 1.3, 1.62, 1.98, 1.84, 1.66, 1.46, 1.24, 1.02],
          amp: [0, 0, 0.12, 0.9, 0.3, 0.5, 0.42, 0.06, 0.58, 1, 0.78, 0.5, 1, 0],
        },
      ],
      take,
    );
    const out = buffer(3.4);
    const formants = [
      [[0, 330, 0.45, 520, 1, 320], 5, 1],
      [[0, 760, 0.45, 980, 1, 700], 6, 0.35],
    ] as const;
    for (const [f, level] of [
      [232, 1],
      [234.5, 0.6],
    ] as const)
      voice(out, 0.01, 2.5, rand, {
        pitch: waver.flatMap((v, i) => [i / 12, f * v]),
        amp: scaled(amp, level),
        formants,
        breath: 0.55,
        rasp: 0.08,
      });
    return echo(
      out,
      [
        [0.19, 0.4],
        [0.33, 0.33],
        [0.51, 0.25],
        [0.74, 0.17],
      ],
      900,
      false,
    );
  },

  // A car's twin disc horns, a third apart: a friendly double tap.
  carHorn(rand, take) {
    const { seconds, notes, taps } = nth(
      [
        {
          seconds: 0.75,
          notes: [415, 510],
          taps: [
            [0.01, 0.12],
            [0.2, 0.42],
          ],
        },
        // One polite tap on a small car's higher pair.
        { seconds: 0.3, notes: [494, 587], taps: [[0.01, 0.17]] },
        // Stuck behind something: a long lean, and again.
        {
          seconds: 1.6,
          notes: [349, 440],
          taps: [
            [0.01, 0.85],
            [0.98, 0.5],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length] of taps)
      for (const f of notes) horn(out, time, length, f, rand, 2700);
    return out;
  },

  // A bus or truck's air horn: two deep trumpets, one long push.
  truckHorn(rand, take) {
    const { seconds, notes, pushes } = nth(
      [
        {
          seconds: 1.35,
          notes: [
            [196, 1],
            [247, 0.8],
          ],
          pushes: [[0.01, 0.95]],
        },
        // A provincial bus: three trumpets, short and then long.
        {
          seconds: 1.4,
          notes: [
            [233, 0.9],
            [294, 0.8],
            [349, 0.6],
          ],
          pushes: [
            [0.01, 0.2],
            [0.3, 0.7],
          ],
        },
        // The biggest of them: two even shoves on trumpets a fourth apart.
        {
          seconds: 1.45,
          notes: [
            [147, 1],
            [196, 0.8],
          ],
          pushes: [
            [0.01, 0.42],
            [0.58, 0.46],
          ],
        },
      ] as const,
      take,
    );
    const out = buffer(seconds);
    for (const [time, length] of pushes)
      for (const [f, level] of notes)
        voice(out, time, length, rand, {
          pitch: [0, f * 0.94, 0.08, f, 0.92, f, 1, f * 0.96],
          amp: [0, 0, 0.05, level, 0.9, 0.9 * level, 1, 0],
          formants: [
            [f * 2, 0.9, 1],
            [980, 1.2, 1.2],
            [2100, 1.5, 0.9],
          ],
          breath: 0.08,
          rasp: 0.05,
        });
    return echo(
      out,
      [
        [0.09, 0.16],
        [0.21, 0.1],
      ],
      1400,
      false,
    );
  },

  // Someone looks up and greets: a bright, wordless "uh-oy!", low and then up.
  greeting(rand, take) {
    const { seconds, syllables } = nth<{ seconds: number; syllables: Syllable[] }>(
      [
        {
          seconds: 0.62,
          syllables: [
            {
              time: 0.01,
              length: 0.15,
              pitch: [0, 165, 1, 178],
              amp: [0, 0, 0.3, 0.55, 0.75, 0.4, 1, 0],
              formants: [
                [560, 5, 1],
                [1180, 6, 0.6],
                [2500, 6, 0.3],
              ],
              breath: 0.1,
              rasp: 0.1,
            },
            {
              time: 0.17,
              length: 0.38,
              pitch: [0, 205, 0.35, 262, 1, 188],
              amp: [0, 0, 0.12, 1, 0.55, 0.75, 1, 0],
              formants: [
                [[0, 520, 0.45, 480, 1, 330], 5, 1],
                [[0, 900, 0.45, 1050, 1, 2150], 6, 0.75],
                [2650, 6, 0.35],
              ],
              breath: 0.08,
              rasp: 0.08,
            },
          ],
        },
        // A woman across the street, "ha-ee-ya": up, and down again.
        {
          seconds: 0.68,
          syllables: [
            {
              time: 0.01,
              length: 0.27,
              pitch: [0, 265, 0.6, 372, 1, 350],
              amp: [0, 0, 0.25, 0.8, 0.8, 0.7, 1, 0],
              formants: [
                [[0, 880, 0.35, 820, 1, 400], 5, 1],
                [[0, 1500, 0.35, 1700, 1, 2650], 6, 0.7],
                [3150, 6, 0.35],
              ],
              breath: 0.16,
              rasp: 0.05,
            },
            {
              time: 0.26,
              length: 0.36,
              pitch: [0, 352, 0.3, 318, 1, 218],
              amp: [0, 0, 0.18, 1, 0.55, 0.7, 1, 0],
              formants: [
                [[0, 400, 0.3, 900, 1, 760], 5, 1],
                [[0, 2650, 0.3, 1650, 1, 1450], 6, 0.7],
                [3050, 6, 0.3],
              ],
              breath: 0.14,
              rasp: 0.05,
            },
          ],
        },
        // A friend, short: "oy!"
        {
          seconds: 0.34,
          syllables: [
            {
              time: 0.01,
              length: 0.27,
              pitch: [0, 150, 0.2, 214, 1, 122],
              amp: [0, 0, 0.08, 1, 0.5, 0.8, 1, 0],
              formants: [
                [[0, 600, 0.4, 540, 1, 340], 5, 1],
                [[0, 880, 0.4, 960, 1, 2000], 6, 0.8],
                [2450, 6, 0.35],
              ],
              breath: 0.12,
              rasp: 0.2,
            },
          ],
        },
        // An old man on a bench, lips closed: "mm-hmm".
        {
          seconds: 0.78,
          syllables: [
            {
              time: 0.01,
              length: 0.24,
              pitch: [0, 112, 0.5, 106, 1, 98],
              amp: [0, 0, 0.25, 0.8, 0.7, 0.6, 1, 0],
              formants: [
                [260, 3, 1],
                [980, 6, 0.14],
                [2150, 6, 0.06],
              ],
              breath: 0.05,
              rasp: 0.25,
            },
            {
              time: 0.31,
              length: 0.41,
              pitch: [0, 104, 0.4, 141, 0.7, 134, 1, 116],
              amp: [0, 0, 0.3, 1, 0.65, 0.7, 1, 0],
              formants: [
                [280, 3, 1],
                [1020, 6, 0.14],
                [2150, 6, 0.06],
              ],
              breath: 0.12,
              rasp: 0.2,
            },
          ],
        },
      ],
      take,
    );
    const out = buffer(seconds);
    for (const { time, length, ...rest } of syllables) voice(out, time, length, rand, rest);
    return out;
  },

  // Change for a snack: a few coins drop into a palm and settle.
  coins(rand, take) {
    const drops = nth(
      [
        [
          [0.01, 0.8],
          [0.09, 1],
          [0.15, 0.55],
          [0.27, 0.7],
          [0.31, 0.35],
        ],
        // Exact change: two, one on the other.
        [
          [0.01, 1],
          [0.2, 0.8],
          [0.245, 0.3],
        ],
        // A handful poured out.
        [
          [0.01, 0.6],
          [0.05, 0.9],
          [0.08, 0.5],
          [0.125, 1],
          [0.16, 0.7],
          [0.215, 0.85],
          [0.24, 0.4],
          [0.31, 0.6],
          [0.4, 0.35],
          [0.44, 0.25],
        ],
      ] as const,
      take,
    );
    const out = buffer(0.8);
    for (const [time, level] of drops) {
      const f = between(rand, 3300, 4300);
      for (const [ratio, decay, gain] of [
        [1, 0.07, 1],
        [1.48, 0.05, 0.7],
        [2.07, 0.03, 0.5],
      ] as const)
        strike(out, time, f * ratio, decay * between(rand, 0.7, 1.2), gain * level, false);
    }
    return out;
  },

  // A small crowd cheers: a dozen voices that start and stop apart, over clapping.
  cheer(rand, take) {
    const { voices, pitch, vowel, hold, claps, whistles } = nth(
      [
        {
          voices: 14,
          pitch: [170, 400],
          vowel: [620, 880],
          hold: [1.1, 1.8],
          claps: 70,
          whistles: [],
        },
        // Mostly girls, "woo!", and someone whistles through two fingers.
        {
          voices: 10,
          pitch: [380, 640],
          vowel: [400, 520],
          hold: [0.7, 1.3],
          claps: 25,
          whistles: [
            [0.35, 0.3],
            [0.72, 0.62],
          ],
        },
        // The men from the bench: a short, low "hey!" and hard clapping.
        {
          voices: 9,
          pitch: [105, 190],
          vowel: [480, 640],
          hold: [0.45, 0.8],
          claps: 130,
          whistles: [],
        },
      ] as const,
      take,
    );
    const out = buffer(2.3);
    for (let k = 0; k < voices; k++) {
      const f = between(rand, pitch[0], pitch[1]);
      const g = between(rand, 0.3, 0.75);
      const open = between(rand, vowel[0], vowel[1]);
      voice(out, 0.02 + 0.3 * rand(), between(rand, hold[0], hold[1]), rand, {
        pitch: [0, f * 0.85, 0.25, f * 1.15, 0.6, f * 1.08, 1, f * 0.8],
        amp: [0, 0, 0.2, g, 0.6, g * 0.8, 1, 0],
        formants: [
          [open, 4, 1],
          [open * 1.75, 5, 0.7],
          [2800, 5, 0.3],
        ],
        breath: 0.25,
        rasp: 0.25,
      });
    }
    for (const [time, length] of whistles)
      tone(
        out,
        time,
        length,
        [0, 1500, 0.3, 2650, 0.65, 2500, 1, 1350],
        [0, 0, 0.15, 0.8, 0.7, 0.7, 1, 0],
        [1, 0.12],
      );
    const palm = filter(noise(8192, rand), 'band', 1500, 0.9);
    for (let k = 0; k < claps; k++) {
      const t = 0.1 + 2 * rand();
      puff(out, palm, t, 0.0005, 0.006, 1.1 * rand() * Math.min(1, (2.3 - t) * 1.2), rand);
    }
    return out;
  },

  // The ride man's bell before the wheel speeds up: "ding-ding!".
  rideBell() {
    const out = buffer(1.5);
    for (const time of [0.01, 0.2])
      for (const [f, decay, level] of [
        [1245, 0.32, 1],
        [1251, 0.3, 0.6],
        [3110, 0.14, 0.6],
        [5610, 0.05, 0.35],
      ] as const)
        strike(out, time, f, decay, level, false);
    return out;
  },

  // A candle flares: a soft puff of flame and a few ticks of the wick.
  flame(rand) {
    const out = buffer(0.9);
    const air = filter(noise(out.length, rand), 'low', [0, 300, 0.2, 1100, 1, 260], 0.7, false);
    const amp: Curve = [0, 0, 0.14, 1, 0.4, 0.4, 1, 0];
    const flicker = swell(out.length, 14, rand);
    for (let i = 0; i < out.length; i++)
      out[i] = air[i]! * at(amp, i / out.length) * (0.6 + 0.6 * flicker[i]!);
    const tick = filter(noise(8192, rand), 'band', 3400, 1);
    for (let k = 0; k < 6; k++)
      puff(out, tick, between(rand, 0.12, 0.7), 0.0003, 0.002, between(rand, 0.2, 0.6), rand);
    return out;
  },

  // Something takes fire: a breath of air drawn in, a deep whump as it catches, and it crackles.
  ignite(rand) {
    const out = buffer(1.7);
    const air = filter(noise(out.length, rand), 'low', [0, 200, 0.12, 900, 0.3, 420, 1, 240], 0.8, false); // prettier-ignore
    const amp: Curve = [0, 0, 0.08, 0.3, 0.14, 1, 0.34, 0.42, 1, 0];
    const flicker = swell(out.length, 11, rand);
    for (let i = 0; i < out.length; i++)
      out[i] = air[i]! * at(amp, i / out.length) * (0.7 + 0.5 * flicker[i]!);
    const tick = filter(noise(8192, rand), 'band', 2600, 1);
    for (let k = 0; k < 16; k++)
      puff(out, tick, between(rand, 0.28, 1.4), 0.0003, between(rand, 0.002, 0.006), between(rand, 0.2, 0.7), rand); // prettier-ignore
    return out;
  },

  // A firework goes up: the thump of the tube, then a thin whistle that climbs away.
  launch(rand, take) {
    const { seconds, whistle, amp, rush } = nth(
      [
        {
          seconds: 1.3,
          whistle: [0, 1150, 0.6, 2300, 1, 2700],
          amp: [0, 0, 0.1, 0.4, 0.5, 0.26, 1, 0],
          rush: 1,
        },
        // A rocket on a stick (kwitis): mostly rushing gas, and a scream that warbles as it spins.
        {
          seconds: 0.95,
          whistle: [
            0, 2100, 0.13, 3000, 0.25, 2450, 0.38, 3150, 0.5, 2600, 0.64, 3300, 0.78, 2800, 1, 3400,
          ],
          amp: [0, 0, 0.06, 0.3, 0.6, 0.2, 1, 0],
          rush: 2.4,
        },
      ] as const,
      take,
    );
    const out = buffer(seconds + 0.2);
    const low = filter(noise(8192, rand), 'low', 500, 0.7);
    strike(out, 0.01, 95, 0.05, 0.7, false);
    puff(out, low, 0.01, 0.002, 0.04, 1.6, rand);
    tone(out, 0.07, seconds, whistle, amp, [1, 0.2]);
    const hiss = filter(noise(out.length, rand), 'band', 3600, 0.7, false);
    const gas: Curve = [0, 0, 0.06, 0.3, 0.5, 0.14, 1, 0];
    return mix(
      out,
      hiss.map((v, i) => v * at(gas, i / out.length)),
      rush,
    );
  },

  // A handful of rice thrown on the ground: a shower of tiny ticks.
  grains(rand) {
    const out = buffer(0.7);
    const tick = filter(noise(8192, rand), 'band', 4600, 0.8);
    for (let k = 0; k < 190; k++) {
      const t = 0.01 + 0.6 * rand() ** 1.7;
      puff(out, tick, t, 0.0003, between(rand, 0.0008, 0.003), between(rand, 0.15, 1), rand);
    }
    return out;
  },

  // The push button at a crossing: a click, and the box's short beep.
  button(rand) {
    const out = buffer(0.42);
    const click = filter(noise(8192, rand), 'band', 2200, 1);
    puff(out, click, 0.01, 0.0004, 0.004, 1.5, rand);
    puff(out, click, 0.09, 0.0004, 0.003, 0.8, rand);
    tone(out, 0.14, 0.2, 1480, [0, 0, 0.06, 0.45, 0.9, 0.4, 1, 0], [1, 0, 0.18]);
    return out;
  },

  // Something with wings that is no bird: a hoarse shriek that tears upward and falls.
  screech(rand, take) {
    const cries = nth(
      [
        [[0.01, 1, [0, 620, 0.2, 1180, 0.55, 1020, 1, 480], [0, 0, 0.08, 1, 0.55, 0.8, 1, 0]]],
        // Two hacking cries, then one drawn out and sinking.
        [
          [0.01, 0.13, [0, 900, 0.3, 1350, 1, 700], [0, 0, 0.12, 0.8, 0.5, 0.6, 1, 0]],
          [0.21, 0.13, [0, 940, 0.3, 1420, 1, 720], [0, 0, 0.12, 0.85, 0.5, 0.6, 1, 0]],
          [0.42, 0.75, [0, 980, 0.1, 1560, 0.4, 1240, 1, 560], [0, 0, 0.06, 1, 0.4, 0.7, 1, 0]],
        ],
      ] as const,
      take,
    );
    const out = buffer(1.5);
    for (const [time, length, pitch, amp] of cries)
      for (const [f, level] of [
        [1, 1],
        [1.06, 0.6],
      ] as const)
        voice(out, time, length, rand, {
          pitch: scaled(pitch, f),
          amp: scaled(amp, level),
          formants: [
            [1500, 2.5, 1],
            [2900, 3, 0.9],
            [4200, 3, 0.4],
          ],
          breath: 0.6,
          rasp: 0.9,
        });
    return echo(
      out,
      [
        [0.13, 0.25],
        [0.29, 0.16],
      ],
      1600,
      false,
    );
  },

  // A dog wakes and yawns: a thin squeak that slides up, opens wide and sinks into a sigh.
  yawn(rand, take) {
    const { seconds, size, pitch } = nth(
      [
        { seconds: 0.85, size: 1, pitch: [0, 520, 0.3, 860, 0.55, 780, 1, 330] },
        // A big old one: it starts as a groan, and only the top of it squeaks.
        { seconds: 1.3, size: 0.75, pitch: [0, 210, 0.3, 330, 0.48, 640, 0.62, 560, 1, 170] },
      ],
      take,
    );
    const out = buffer(seconds + 0.1);
    voice(out, 0.01, seconds, rand, {
      pitch,
      amp: [0, 0, 0.25, 0.7, 0.5, 1, 0.75, 0.4, 1, 0],
      formants: sized(
        [
          [[0, 600, 0.45, 1150, 1, 620], 3, 1],
          [[0, 1700, 0.45, 2300, 1, 1500], 4, 0.6],
        ],
        size,
      ),
      breath: 0.45,
      rasp: 0.2,
    });
    return out;
  },

  // An oar slaps the water: a wide splash, then the drops and bubbles it leaves.
  splash(rand, take) {
    const { body, slaps, drops } = nth(
      [
        {
          body: 1100,
          slaps: [
            [0.01, 0.006, 0.07, 1.5],
            [0.11, 0.03, 0.12, 0.6],
          ],
          drops: 26,
        },
        // The blade dips in cleanly: a soft gulp and many bubbles.
        {
          body: 620,
          slaps: [
            [0.01, 0.05, 0.05, 0.6],
            [0.2, 0.06, 0.08, 0.35],
          ],
          drops: 40,
        },
        // It skips on the surface: two sharp slaps and spray.
        {
          body: 1700,
          slaps: [
            [0.01, 0.003, 0.035, 1.2],
            [0.19, 0.004, 0.05, 1.6],
            [0.27, 0.03, 0.16, 0.45],
          ],
          drops: 14,
        },
      ] as const,
      take,
    );
    const out = buffer(1.1);
    const water = filter(noise(16384, rand), 'band', body, 0.45);
    for (const [time, rise, fall, g] of slaps) puff(out, water, time, rise, fall, g, rand);
    for (let k = 0; k < drops; k++) {
      const t = 0.06 + 0.8 * rand() ** 1.5;
      bubble(out, t, between(rand, 500, 2400), between(rand, 0.08, 0.4) * (1 - t));
    }
    return out;
  },

  ...PLACE_SHOTS,
  ...DEVOTION_SHOTS,
  ...BREEZE_SHOTS,
  ...STEP_SHOTS,
  ...WADING_SHOTS,
  ...VEHICLE_SHOTS,
  ...TOUCH_SHOTS,
  ...BOUGH_SHOTS,
  ...ROOFING_SHOTS,
  ...HAND_SHOTS,
  ...HAWKER_SHOTS,
  ...TARP_SHOTS,
  ...POWER_SHOTS,
  ...GOLF_SHOTS,
  ...PUSHING_SHOTS,
  ...SWITCH_SHOTS,
  ...CHICKEN_SHOTS,
  ...WING_SHOTS,
  ...CRITTER_SHOTS,
  ...WORK_SHOTS,
  ...WRECK_SHOTS,
  ...RIVER_SHOTS,
  ...ROAD_SHOTS,
  ...DUCK_SHOTS,
  ...FIELD_SHOTS,
  ...FESTIVE_SHOT_BUILDS,
  ...LOT_SHOTS,
};

/** One sound of a word: when, how long, and the voice that makes it. */
type Syllable = { time: number; length: number } & Voice;
type Voice = Parameters<typeof voice>[4];

/** A curve with its values multiplied `by`. */
function scaled(curve: Curve, by: number): Curve {
  return curve.map((v, k) => (k % 2 ? v * by : v));
}

/** The resonances of a throat of another `size`: over 1 is a smaller animal, so higher. */
function sized(formants: Voice['formants'], size: number): Voice['formants'] {
  return formants.map(([f, q, gain]) => [
    typeof f === 'number' ? f * size : scaled(f, size),
    q,
    gain,
  ]);
}

/** An electric horn: a steel diaphragm buzzing at `f`, sharpest where its trumpet resonates. */
function horn(
  out: Float32Array,
  time: number,
  seconds: number,
  f: number,
  rand: Rand,
  bright = 2300,
): void {
  const edge = 0.012 / seconds;
  voice(out, time, seconds, rand, {
    pitch: [0, f * 0.96, edge * 2, f, 1, f * 0.995],
    amp: [0, 0, edge, 1, 1 - edge * 2, 0.9, 1, 0],
    formants: [
      [f * 2.2, 1.2, 0.6],
      [bright, 1.6, 0.5],
    ],
    rasp: 0.03,
  });
}
