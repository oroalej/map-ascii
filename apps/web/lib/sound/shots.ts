import {
  at,
  between,
  bubble,
  buffer,
  type Build,
  type Curve,
  echo,
  filter,
  mix,
  noise,
  puff,
  type Rand,
  SOUND_RATE,
  strike,
  swell,
  tone,
  voice,
} from './dsp';
import type { ShotName } from './synth';

export const SHOTS: Record<ShotName, Build> = {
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
  rooster(rand) {
    const out = buffer(2.3);
    const part = (time: number, seconds: number, pitch: Curve, amp: Curve, rasp: number) =>
      voice(out, time, seconds, rand, {
        pitch,
        amp,
        formants: [
          [[0, 900, 0.5, 1400, 1, 1000], 3, 1],
          [2250, 3.5, 1.4],
          [3500, 4, 0.9],
        ],
        breath: 0.12,
        rasp,
      });
    part(0.02, 0.19, [0, 380, 0.4, 520, 1, 440], [0, 0, 0.2, 0.6, 0.7, 0.45, 1, 0], 0.5);
    part(0.26, 0.17, [0, 520, 0.5, 690, 1, 640], [0, 0, 0.2, 0.7, 0.7, 0.6, 1, 0], 0.35);
    part(0.45, 0.4, [0, 600, 0.6, 830, 1, 780], [0, 0, 0.12, 0.75, 0.8, 0.95, 1, 0], 0.3);
    part(
      0.87,
      1.3,
      [0, 700, 0.12, 890, 0.4, 850, 0.75, 700, 0.92, 540, 1, 420],
      [0, 0, 0.06, 1, 0.45, 0.9, 0.8, 0.5, 1, 0],
      0.38,
    );
    return out;
  },

  // A street dog, "arf-arf": the jaw snaps open, so it starts at full force and is over in a tenth of
  // a second. The folds are driven too hard to vibrate evenly: every other pulse is weaker (the
  // octave below) and much of it is noise.
  bark(rand) {
    const out = buffer(0.75);
    const rush = filter(noise(8192, rand), 'band', 1300, 0.8);
    for (const [time, seconds, f, level] of [
      [0.01, 0.15, 1, 1],
      [0.36, 0.17, 0.94, 0.85],
    ] as const) {
      const amp: Curve = [
        0,
        0,
        0.05,
        0.8 * level,
        0.25,
        level,
        0.5,
        0.5 * level,
        0.75,
        0.12 * level,
        1,
        0,
      ];
      const formants = [
        [[0, 620, 0.25, 980, 0.6, 820, 1, 520], 3, 1],
        [[0, 1500, 0.25, 1900, 1, 1350], 3.5, 0.75],
        [3100, 3, 0.35],
      ] as const;
      for (const [octave, share, rasp] of [
        [1, 1, 0.9],
        [0.5, 0.75, 1],
      ] as const)
        voice(out, time, seconds, rand, {
          pitch: [0, 390, 0.25, 455, 0.55, 430, 1, 330].map((v, k) => (k % 2 ? v * f * octave : v)),
          amp: amp.map((v, k) => (k % 2 ? v * share : v)),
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
  meow(rand) {
    const out = buffer(0.95);
    const pitch: number[] = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      pitch.push(t, at([0, 450, 0.3, 640, 0.55, 615, 1, 390], t) * between(rand, 0.975, 1.025));
    }
    const amp: Curve = [0, 0, 0.1, 0.22, 0.28, 0.9, 0.55, 1, 0.8, 0.45, 1, 0];
    const formants = [
      [[0, 420, 0.12, 450, 0.32, 950, 0.55, 1250, 1, 560], 3.5, 1],
      [[0, 1300, 0.12, 1500, 0.32, 2450, 0.55, 1800, 1, 950], 4, 1.3],
      [[0, 3000, 0.4, 3700, 1, 3000], 4, 0.8],
    ] as const;
    voice(out, 0.01, 0.9, rand, { pitch, amp, formants, breath: 0.16, rasp: 0.4 });
    // The fraying: a hoarse octave below that comes in with the "ow".
    voice(out, 0.45, 0.45, rand, {
      pitch: [0, 312, 0.4, 275, 1, 195],
      amp: [0, 0, 0.4, 0.3, 0.75, 0.22, 1, 0],
      formants: [
        [[0, 1200, 1, 560], 3, 1],
        [[0, 1900, 1, 950], 4, 0.8],
      ],
      breath: 0.5,
      rasp: 0.8,
    });
    return out;
  },

  // Tree sparrows (maya) on the wires: dry "chip" notes that shoot up and drop within 70 ms.
  chirp(rand) {
    const out = buffer(0.95);
    for (const [time, f, level] of [
      [0.01, 1, 0.9],
      [0.27, 1.07, 0.7],
      [0.44, 0.96, 1],
      [0.74, 1.03, 0.6],
    ] as const) {
      const seconds = between(rand, 0.06, 0.08);
      const top = 5100 * f;
      tone(
        out,
        time,
        seconds,
        [
          0,
          2900 * f,
          0.28,
          top,
          0.55,
          top * between(rand, 0.65, 0.85),
          0.72,
          top * between(rand, 0.7, 0.9),
          1,
          3000 * f,
        ],
        [0, 0, 0.18, level, 0.5, level * 0.55, 0.7, level * 0.8, 1, 0],
        [1, 0.14],
      );
    }
    return out;
  },

  // A pigeon: a soft "coo", a rolling "roo-coo-coo", and a falling last note, almost pure tones.
  coo(rand) {
    const out = buffer(2);
    const partials = [1, 0.22, 0.1, 0.03];
    tone(out, 0.02, 0.24, [0, 270, 0.5, 325, 1, 300], [0, 0, 0.4, 0.45, 1, 0], partials);
    // The throat flutters: short beats that run together.
    for (let k = 0; k < 13; k++) {
      const f = 315 + 95 * Math.sin((Math.PI * k) / 14);
      const g = 0.45 + 0.5 * Math.sin((Math.PI * (k + 1)) / 14);
      tone(
        out,
        0.33 + k * 0.045,
        0.062,
        [0, f, 0.5, f * 1.04, 1, f],
        [0, 0, 0.45, g, 1, 0],
        partials,
      );
    }
    tone(
      out,
      1.05,
      0.72,
      [0, 330, 0.25, 385, 0.6, 340, 1, 262],
      [0, 0, 0.2, 0.95, 0.6, 0.7, 1, 0],
      partials,
    );
    const air = filter(noise(out.length, rand), 'band', 700, 1, false);
    const loud = filter(out.map(Math.abs), 'low', 20, 0.6, false);
    return mix(
      out,
      air.map((v, i) => v * loud[i]!),
      0.35,
    );
  },

  // A duck: three falling quacks, a reedy buzz squeezed through a nasal bill.
  quack(rand) {
    const out = buffer(0.95);
    for (const [time, seconds, f, level] of [
      [0.01, 0.2, 265, 1],
      [0.3, 0.17, 250, 0.8],
      [0.56, 0.16, 236, 0.6],
    ] as const)
      voice(out, time, seconds, rand, {
        pitch: [0, f * 0.92, 0.3, f * 1.08, 1, f * 0.8],
        amp: [0, 0, 0.15, level, 0.6, level * 0.8, 1, 0],
        formants: [
          [[0, 900, 0.3, 1350, 1, 1050], 6, 1],
          [[0, 2100, 0.3, 2600, 1, 2300], 7, 0.8],
          [600, 3, 0.15],
        ],
        breath: 0.2,
        rasp: 0.45,
      });
    return out;
  },

  // A jeepney's paired horns, a third apart: a short toot, then a longer one a fourth higher.
  jeepHorn(rand) {
    const out = buffer(0.85);
    for (const [time, seconds, f] of [
      [0.01, 0.15, 370],
      [0.23, 0.55, 494],
    ] as const)
      for (const third of [1, 1.262]) horn(out, time, seconds, f * third, rand);
    return out;
  },

  // A tricycle's single small horn: a thin, buzzing "meep-meep".
  tricycleHorn(rand) {
    const out = buffer(0.55);
    horn(out, 0.01, 0.13, 455, rand, 3100);
    horn(out, 0.21, 0.28, 455, rand, 3100);
    return out;
  },

  // A thumb bell: the lever spins two loose washers against a small steel dome, twice.
  bikeBell(rand) {
    const out = buffer(1.9);
    for (const [start, hits] of [
      [0.01, 6],
      [0.42, 7],
    ] as const)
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
          strike(out, time, f, decay, g * level, false);
      }
    return out;
  },

  // The ice cream vendor's brass hand bell: the clapper hits one side, then the other.
  vendorBell(rand) {
    const out = buffer(1.8);
    for (let k = 0, time = 0.01; k < 12; k++) {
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
        strike(out, time, f, decay, g * level, false);
      time += (side ? 0.098 : 0.082) * between(rand, 0.9, 1.12);
    }
    return out;
  },

  // A cigarette vendor clacks the lid of a wooden box to be noticed: "takatak, takatak".
  takatak(rand) {
    const out = buffer(1.1);
    const knock = filter(noise(8192, rand), 'band', 1800, 0.7);
    for (const [time, level, tune] of [
      [0.01, 0.75, 1],
      [0.115, 0.5, 1.12],
      [0.215, 1, 0.94],
      [0.5, 0.7, 1],
      [0.602, 0.5, 1.12],
      [0.705, 0.95, 0.94],
    ] as const) {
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
  trainHorn(rand) {
    const out = buffer(2.6);
    for (const [f, level] of [
      [311, 1],
      [370, 0.85],
    ] as const)
      voice(out, 0.01, 1.95, rand, {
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
  moo(rand) {
    const out = buffer(1.75);
    const formants = [
      [[0, 240, 0.35, 470, 0.7, 430, 1, 280], 4, 1],
      [[0, 700, 0.35, 1020, 1, 780], 5, 0.7],
      [2100, 4, 0.22],
    ] as const;
    voice(out, 0.01, 0.24, rand, {
      pitch: [0, 74, 0.4, 92, 1, 70],
      amp: [0, 0, 0.2, 0.7, 0.6, 0.5, 1, 0],
      formants,
      breath: 0.3,
      rasp: 0.9,
    });
    voice(out, 0.3, 1.35, rand, {
      pitch: [0, 82, 0.3, 122, 0.65, 112, 1, 72],
      amp: [0, 0, 0.12, 0.6, 0.35, 1, 0.7, 0.75, 1, 0],
      formants,
      breath: 0.22,
      rasp: 0.55,
    });
    return out;
  },

  // A basketball on concrete: a thud, and the air inside ringing at the notes of a 24 cm sphere.
  bounce(rand) {
    const out = buffer(2);
    const slap = filter(noise(8192, rand), 'band', 1500, 0.5);
    for (const [time, level] of [
      [0.01, 1],
      [0.64, 0.75],
      [1.13, 0.55],
      [1.51, 0.4],
    ] as const) {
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
  burst(rand) {
    const out = buffer(2.6);
    const low = filter(noise(16384, rand), 'low', 420, 0.7);
    const crack = filter(noise(8192, rand), 'band', 900, 0.5);
    strike(out, 0.01, 66, 0.08, 0.5, false);
    strike(out, 0.01, 124, 0.05, 0.6, false);
    puff(out, low, 0.01, 0.002, 0.1, 2.6, rand);
    puff(out, crack, 0.01, 0.0008, 0.022, 2.2, rand);
    for (const [time, g] of [
      [0.12, 0.35],
      [0.21, 0.25],
      [0.36, 0.2],
    ] as const)
      puff(out, low, time, 0.02, 0.13, 3.2 * g, rand);
    const spark = filter(noise(8192, rand), 'band', 3200, 0.5);
    for (let i = 0; i < 130; i++) {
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
  thunder(rand) {
    const out = buffer(5.2);
    const n = out.length;
    const near = filter(
      filter(noise(n, rand), 'low', [0, 420, 0.3, 230, 1, 110], 0.6, false),
      'low',
      600,
    );
    const flutter = swell(n, 70, rand);
    const roll = new Float32Array(n);
    for (const [time, rise, fall, g] of [
      [0.02, 0.12, 0.35, 0.5],
      [0.45, 0.05, 0.4, 1],
      [0.95, 0.15, 0.4, 0.75],
      [1.55, 0.1, 0.5, 0.8],
      [2.3, 0.25, 0.6, 0.55],
      [3.1, 0.3, 0.55, 0.35],
    ] as const)
      puff(roll, new Float32Array([1]), time, rise, fall, g, rand);
    return near.map(
      (v, i) => v * roll[i]! * (0.45 + 0.9 * flutter[i]!) * Math.min(1, (n - i) / 22050),
    );
  },

  // A tokay gecko on the wall: a chuckle winding up, then its name, "tuko! tuko! tuko!".
  gecko(rand) {
    const out = buffer(3.5);
    const call = (time: number, seconds: number, pitch: Curve, amp: Curve, open: Curve) =>
      voice(out, time, seconds, rand, {
        pitch,
        amp,
        formants: [
          [open, 4, 1],
          [2350, 4, 0.6],
          [3600, 4, 0.25],
        ],
        breath: 0.25,
        rasp: 0.5,
      });
    for (let k = 0; k < 6; k++) {
      const g = 0.35 + 0.09 * k;
      call(0.01 + k * 0.115, 0.055, [0, 330, 1, 240], [0, 0, 0.15, g, 1, 0], [0, 900, 1, 700]);
    }
    for (const [time, g] of [
      [0.98, 0.9],
      [1.8, 1],
      [2.66, 0.85],
    ] as const) {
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
  airBrake(rand) {
    const out = buffer(0.85);
    const n = out.length;
    const jet = filter(noise(n, rand), 'band', [0, 5600, 0.3, 4300, 1, 2500], 0.55, false);
    const pipework = filter(noise(n, rand), 'band', 1150, 1.5, false);
    const amp: Curve = [0, 0, 0.012, 1, 0.12, 0.8, 0.55, 0.38, 0.78, 0.1, 1, 0];
    for (let i = 0; i < n; i++) out[i] = (jet[i]! + pipework[i]! * 0.45) * at(amp, i / n);
    strike(out, 0.004, 240, 0.012, 0.6, false);
    // The valve shuts with a last sneeze.
    puff(out, jet, 0.66, 0.003, 0.018, 0.5, rand);
    return out;
  },

  // A barn swallow on a wire: a hurried run of squeaks and slurs, a dry rattle, a last rising note.
  twitter(rand) {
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
    for (let k = 0; k < 13; k++) {
      const seconds = between(rand, 0.035, 0.085);
      const f = between(rand, 2700, 4300);
      const shape = rand();
      const g = between(rand, 0.45, 1);
      if (shape < 0.4) slur(seconds, f * 1.35, f * 1.15, f * 0.8, g);
      else if (shape < 0.7) slur(seconds, f * 0.85, f * 1.45, f, g);
      else slur(seconds, f * 1.2, f * 0.85, f * 1.3, g);
      time += seconds + between(rand, 0.012, 0.04);
    }
    time += 0.02;
    for (let k = 0; k < 11; k++) {
      slur(0.011, 4700 - 70 * k, 3900 - 60 * k, 2500, 0.55 + 0.03 * k);
      time += 0.027;
    }
    time += 0.03;
    slur(0.13, 3000, 4300, 5600, 0.8);
    return out;
  },

  // Something in the balete tree: a far, breathy "oooh" that wavers up and sinks away.
  ghost(rand) {
    const out = buffer(3.4);
    const waver = (f: number): Curve =>
      [0.8, 0.9, 1.06, 1.18, 1.22, 1.17, 1.2, 1.12, 1.14, 1.03, 0.98, 0.86, 0.74].flatMap(
        (v, i) => [i / 12, f * v],
      );
    const formants = [
      [[0, 330, 0.45, 520, 1, 320], 5, 1],
      [[0, 760, 0.45, 980, 1, 700], 6, 0.35],
    ] as const;
    for (const [f, level] of [
      [232, 1],
      [234.5, 0.6],
    ] as const)
      voice(out, 0.01, 2.5, rand, {
        pitch: waver(f),
        amp: [0, 0, 0.35, level, 0.6, level * 0.85, 1, 0],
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
  carHorn(rand) {
    const out = buffer(0.75);
    for (const [time, seconds] of [
      [0.01, 0.12],
      [0.2, 0.42],
    ] as const)
      for (const f of [415, 510]) horn(out, time, seconds, f, rand, 2700);
    return out;
  },

  // A bus or truck's air horn: two deep trumpets, one long push.
  truckHorn(rand) {
    const out = buffer(1.35);
    for (const [f, level] of [
      [196, 1],
      [247, 0.8],
    ] as const)
      voice(out, 0.01, 0.95, rand, {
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

  // One quick whoop of a siren: up, and a short fall.
  whoop() {
    const out = buffer(0.95);
    tone(
      out,
      0.01,
      0.75,
      [0, 560, 0.7, 1380, 1, 980],
      [0, 0, 0.06, 0.9, 0.75, 1, 1, 0],
      [1, 0, 0.4, 0, 0.22, 0, 0.12],
    );
    return echo(
      out,
      [
        [0.061, 0.2],
        [0.137, 0.12],
      ],
      1800,
      false,
    );
  },

  // Someone looks up and greets: a bright, wordless "uh-oy!", low and then up.
  greeting(rand) {
    const out = buffer(0.62);
    voice(out, 0.01, 0.15, rand, {
      pitch: [0, 165, 1, 178],
      amp: [0, 0, 0.3, 0.55, 0.75, 0.4, 1, 0],
      formants: [
        [560, 5, 1],
        [1180, 6, 0.6],
        [2500, 6, 0.3],
      ],
      breath: 0.1,
      rasp: 0.1,
    });
    voice(out, 0.17, 0.38, rand, {
      pitch: [0, 205, 0.35, 262, 1, 188],
      amp: [0, 0, 0.12, 1, 0.55, 0.75, 1, 0],
      formants: [
        [[0, 520, 0.45, 480, 1, 330], 5, 1],
        [[0, 900, 0.45, 1050, 1, 2150], 6, 0.75],
        [2650, 6, 0.35],
      ],
      breath: 0.08,
      rasp: 0.08,
    });
    return out;
  },

  // Change for a snack: a few coins drop into a palm and settle.
  coins(rand) {
    const out = buffer(0.8);
    for (const [time, level] of [
      [0.01, 0.8],
      [0.09, 1],
      [0.15, 0.55],
      [0.27, 0.7],
      [0.31, 0.35],
    ] as const) {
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
  cheer(rand) {
    const out = buffer(2.3);
    for (let k = 0; k < 14; k++) {
      const f = between(rand, 170, 400);
      const g = between(rand, 0.3, 0.75);
      const open = between(rand, 620, 880);
      voice(out, 0.02 + 0.3 * rand(), between(rand, 1.1, 1.8), rand, {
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
    const palm = filter(noise(8192, rand), 'band', 1500, 0.9);
    for (let k = 0; k < 70; k++) {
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

  // Birds burst out of a tree: many wings at once, each beat a soft clap, thinning as they go.
  flutter(rand) {
    const out = buffer(1.4);
    const feather = filter(noise(16384, rand), 'band', 1250, 0.6);
    for (let bird = 0; bird < 7; bird++) {
      const beat = between(rand, 0.055, 0.085);
      const level = between(rand, 0.4, 1);
      for (let t = 0.01 + 0.18 * rand(); t < 1.2; t += beat * between(rand, 0.93, 1.07))
        puff(out, feather, t, 0.008, 0.012, level * (1 - t / 1.3), rand);
    }
    return out;
  },

  // A firework goes up: the thump of the tube, then a thin whistle that climbs away.
  launch(rand) {
    const out = buffer(1.5);
    const low = filter(noise(8192, rand), 'low', 500, 0.7);
    strike(out, 0.01, 95, 0.05, 0.7, false);
    puff(out, low, 0.01, 0.002, 0.04, 1.6, rand);
    tone(
      out,
      0.07,
      1.3,
      [0, 1150, 0.6, 2300, 1, 2700],
      [0, 0, 0.1, 0.4, 0.5, 0.26, 1, 0],
      [1, 0.2],
    );
    const hiss = filter(noise(out.length, rand), 'band', 3600, 0.7, false);
    const amp: Curve = [0, 0, 0.06, 0.3, 0.5, 0.14, 1, 0];
    return mix(
      out,
      hiss.map((v, i) => v * at(amp, i / out.length)),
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
  screech(rand) {
    const out = buffer(1.5);
    for (const [f, level] of [
      [1, 1],
      [1.06, 0.6],
    ] as const)
      voice(out, 0.01, 1, rand, {
        pitch: [0, 620 * f, 0.2, 1180 * f, 0.55, 1020 * f, 1, 480 * f],
        amp: [0, 0, 0.08, level, 0.55, 0.8 * level, 1, 0],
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
  yawn(rand) {
    const out = buffer(0.95);
    voice(out, 0.01, 0.85, rand, {
      pitch: [0, 520, 0.3, 860, 0.55, 780, 1, 330],
      amp: [0, 0, 0.25, 0.7, 0.5, 1, 0.75, 0.4, 1, 0],
      formants: [
        [[0, 600, 0.45, 1150, 1, 620], 3, 1],
        [[0, 1700, 0.45, 2300, 1, 1500], 4, 0.6],
      ],
      breath: 0.45,
      rasp: 0.2,
    });
    return out;
  },

  // An oar slaps the water: a wide splash, then the drops and bubbles it leaves.
  splash(rand) {
    const out = buffer(1.1);
    const water = filter(noise(16384, rand), 'band', 1100, 0.45);
    puff(out, water, 0.01, 0.006, 0.07, 1.5, rand);
    puff(out, water, 0.11, 0.03, 0.12, 0.6, rand);
    for (let k = 0; k < 26; k++) {
      const t = 0.06 + 0.8 * rand() ** 1.5;
      bubble(out, t, between(rand, 500, 2400), between(rand, 0.08, 0.4) * (1 - t));
    }
    return out;
  },
};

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
      [bright, 2.5, 1],
    ],
    rasp: 0.03,
  });
}
