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
  nth,
  puff,
  pulses,
  radiate,
  type Rand,
  resonate,
  SOUND_RATE,
  STEP,
  strike,
  swell,
  tone,
  voice,
} from './dsp';
import { MUSIC } from './music';
import { BREEZE_LOOPS } from './breeze';
import { DEVOTION_LOOPS } from './devotion';
import { PARADE_LOOPS } from './parade';
import { PLACE_LOOPS } from './places';
import { VEHICLE_LOOPS } from './vehicles';
import { WATER } from './water';
import type { LoopName } from './synth';

const TAU = 2 * Math.PI;

/**
 * An electronic siren: a rounded square wave sweeping `lo` to `hi` Hz, `sweeps` times a loop, through
 * a horn speaker and off the house fronts. `rise` is the share of a sweep spent climbing.
 */
function wail(
  seconds: number,
  sweeps: number,
  lo: number,
  hi: number,
  rise: number,
  rand: Rand,
): Float32Array {
  const out = buffer(seconds);
  const n = out.length;
  // The sweep is a capacitor charging and draining, quick at first and then ever slower.
  const full = 1 - Math.exp(-2);
  const charge = (u: number) => (1 - Math.exp(-2 * u)) / full;
  let cycles = 0;
  let f = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) {
      const u = ((i / n) * sweeps) % 1;
      const c = u < rise ? charge(u / rise) : 1 - charge((u - rise) / (1 - rise));
      f = (lo + (hi - lo) * c) / SOUND_RATE;
    }
    out[i] = cycles;
    cycles += f;
  }
  // Whole cycles, so that the wave meets itself at the wrap.
  const fit = (TAU * Math.round(cycles)) / cycles;
  const drift = swell(n, 5, rand);
  for (let i = 0; i < n; i++)
    out[i] = Math.tanh(2.6 * Math.sin(out[i]! * fit) + 0.5) * (0.8 + 0.2 * drift[i]!);
  const horn = resonate(out, [
    [820, 1.1, 0.6],
    [1700, 1.4, 1],
    [3100, 2.2, 0.6],
  ]);
  return echo(
    horn,
    [
      [0.061, 0.22],
      [0.137, 0.16],
      [0.243, 0.1],
    ],
    1800,
  );
}

export const LOOPS: Record<LoopName, Build> = {
  // A whole city from far off: hundreds of engines run together into a low, slowly heaving roar.
  cityHum(rand) {
    const n = buffer(6).length;
    const near = swell(n, 4, rand);
    const far = swell(n, 6, rand);
    const roar = filter(filter(noise(n, rand), 'low', 210, 0.6), 'high', 60, 0.6);
    const tires = filter(noise(n, rand), 'band', 620, 0.6);
    return roar.map((v, i) => v * (0.7 + 0.5 * near[i]!) + tires[i]! * (0.05 + 0.06 * far[i]!));
  },

  // Tires on a wet street: they throw the film of water up in a wide hiss, wave after wave.
  wetRoad(rand) {
    const n = buffer(5).length;
    const pass = swell(n, 5, rand);
    const spray = filter(filter(noise(n, rand), 'high', 1100, 0.6), 'low', 6500, 0.6);
    const film = filter(noise(n, rand), 'band', 750, 0.8);
    const flicker = swell(n, 60, rand);
    return spray.map(
      (v, i) => (v * (0.8 + 0.3 * flicker[i]!) + film[i]! * 0.5) * (0.35 + 0.65 * pass[i]! ** 2),
    );
  },

  // Steady rain: far drops merge into a hiss; near ones tick on leaves and roofs or plink in puddles.
  rain(rand) {
    const out = filter(noise(buffer(5).length, rand), 'high', 500, 0.5);
    filter(out, 'low', 5200, 0.5);
    const body = swell(out.length, 7, rand);
    for (let i = 0; i < out.length; i++) out[i]! *= 0.42 + 0.06 * body[i]!;
    for (let i = 0; i < 900; i++) {
      const near = rand() ** 6;
      strike(out, 5 * rand(), between(rand, 900, 7000), between(rand, 0.0006, 0.003), 0.15 + near);
    }
    for (let i = 0; i < 40; i++)
      bubble(out, 5 * rand(), between(rand, 1400, 3800), 0.05 + 0.3 * rand() ** 3);
    return out;
  },

  // A river bank: soft laps of low noise, each trailing a run of bubbles.
  water(rand) {
    const n = buffer(6).length;
    const out = filter(noise(n, rand), 'band', 420, 0.6);
    const slosh = swell(n, 9, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.05 + 0.3 * slosh[i]! ** 2;
    for (let i = 0; i < 260; i++) {
      const time = 6 * rand();
      const s = slosh[Math.floor((time / 6) * n)]!;
      const f = 350 * 2 ** (2.6 * rand());
      bubble(out, time, f, (0.05 + 0.3 * rand() ** 3) * (0.25 + s) * (500 / f) ** 0.4);
    }
    return out;
  },

  // Field crickets chirp in groups of wing strokes near 4.7 kHz; ground crickets trill higher.
  crickets(rand) {
    const out = buffer(5);
    const singers = [
      [4650, 13, 4, 0.031, 1],
      [4980, 11, 3, 0.034, 0.55],
      [4420, 9, 5, 0.029, 0.35],
      [5300, 14, 3, 0.03, 0.2],
    ] as const;
    for (const [f, chirps, strokes, gap, level] of singers) {
      const offset = rand();
      for (let c = 0; c < chirps; c++) {
        if (rand() < 0.08) continue;
        const start = ((c + offset + 0.12 * rand()) / chirps) * 5;
        for (let s = 0; s < strokes; s++) {
          // A stroke starts soft and slides down a little as the wings close.
          const g = level * (0.55 + (0.45 * s) / (strokes - 1)) * between(rand, 0.85, 1);
          tone(out, start + s * gap, 0.019, [0, f * 1.015, 1, f * 0.985], [0, 0, 0.45, g, 1, 0]);
        }
      }
    }
    for (const [f, strokes, level] of [
      [6350, 212, 0.09],
      [7100, 281, 0.04],
    ] as const) {
      const breath = swell(out.length, 4, rand);
      for (let s = 0; s < strokes; s++) {
        const g = level * (0.15 + breath[Math.floor((s / strokes) * out.length)]!);
        tone(out, (s / strokes) * 5, 0.013, f, [0, 0, 0.4, g, 1, 0]);
      }
    }
    return mix(out, filter(noise(out.length, rand), 'band', 5000, 1.5), 0.012);
  },

  // Rice-paddy frogs: small ones answer each other in runs of pulsed "krek" notes; two painted
  // bullfrogs groan low underneath.
  frogs(rand) {
    const out = buffer(6);
    const callers: (readonly [
      f: number,
      start: number,
      notes: number,
      gap: number,
      level: number,
    ])[] = [
      [1750, 0.0, 9, 0.125, 1],
      [2050, 1.45, 8, 0.135, 0.6],
      [1600, 2.7, 10, 0.12, 0.75],
      [2250, 4.25, 9, 0.115, 0.35],
      [1900, 3.6, 7, 0.14, 0.28],
      [2150, 0.6, 9, 0.13, 0.22],
    ];
    // The far side of the paddy: many more, faint and overlapping.
    for (let i = 0; i < 26; i++)
      callers.push([
        between(rand, 1500, 2500),
        6 * rand(),
        5 + Math.floor(rand() * 8),
        between(rand, 0.1, 0.16),
        between(rand, 0.03, 0.13),
      ]);
    for (const [f, start, notes, gap, level] of callers)
      for (let k = 0; k < notes; k++) {
        const g = level * Math.min(1, 0.45 + k * 0.2) * between(rand, 0.75, 1);
        const time = start + k * gap * between(rand, 0.97, 1.03);
        const beats = 5 + Math.floor(rand() * 2);
        for (let p = 0; p < beats; p++) {
          const swing = g * Math.sin((Math.PI * (p + 0.7)) / (beats + 0.4));
          strike(out, time + p * 0.0085, f * between(rand, 0.98, 1.02), 0.0032, swing);
          strike(out, time + p * 0.0085, f * 1.72, 0.0022, swing * 0.4);
          strike(out, time + p * 0.0085, f * 0.5, 0.004, swing * 0.3);
        }
      }
    for (const [time, f, level] of [
      [0.35, 118, 1],
      [1.75, 104, 0.6],
      [3.3, 118, 0.95],
      [4.95, 104, 0.6],
    ] as const)
      voice(out, time, 0.55, rand, {
        pitch: [0, f * 0.85, 0.3, f, 1, f * 0.95],
        amp: [0, 0, 0.2, level, 0.7, level * 0.8, 1, 0],
        formants: [
          [[0, 260, 0.4, 420, 1, 380], 5, 0.8],
          [950, 5, 0.25],
        ],
        rasp: 0.2,
      });
    return out;
  },

  // A tricycle: a small single-cylinder motorcycle straining under its sidecar. Each explosion pops
  // through a thin short exhaust, and the sidecar's sheet metal rattles along. Another is an old
  // two-stroke, twice as quick and buzzing; the third a newer, heavier one that hardly rattles.
  tricycle(rand, take) {
    const n = buffer(4).length;
    const { fires, puffs, size, loose, treble } = nth(
      [
        {
          fires: 188,
          puffs: { jitter: 0.07, hiss: 0.9, wobble: 0.4 },
          size: 1,
          loose: 0.16,
          treble: 5000,
        },
        {
          fires: 316,
          puffs: { jitter: 0.1, hiss: 0.6, wobble: 0.7 },
          size: 1.3,
          loose: 0.22,
          treble: 6000,
        },
        {
          fires: 152,
          puffs: { jitter: 0.04, hiss: 0.7, wobble: 0.3 },
          size: 0.76,
          loose: 0.06,
          treble: 3600,
        },
      ],
      take,
    );
    const out = resonate(
      pulses(n, fires, 0.0028 / size, rand, puffs),
      [
        [150 * size, 2.5, 1],
        [430 * size, 3.5, 1],
        [820 * size, 4, 0.8],
        [1450 * size, 4, 0.5],
        [2500 * size, 3, 0.25],
      ],
      0.25,
    );
    const bumps = swell(n, 11, rand);
    for (let k = 0; k < fires; k++) {
      // Loose panels hit after some of the explosions, harder over bumps.
      if (rand() < 0.35) continue;
      const time = ((k + 0.5 * rand()) / fires) * 4;
      const g = loose * rand() * (0.15 + bumps[Math.floor((k / fires) * n)]! ** 2);
      for (const f of [1870, 3130, 4270])
        strike(out, time, f * between(rand, 0.97, 1.03), 0.004, g * between(rand, 0.3, 1));
    }
    return radiate(out, treble, 230 * size);
  },

  // A lone motorcycle: the same engine revving freely through a proper muffler, so smoother. A
  // scooter hums evenly under the whirr of its belt; a big single thumps through an open pipe.
  motorcycle(rand, take) {
    const n = buffer(4).length;
    const { fires, puffs, size, whirr, treble } = nth(
      [
        {
          fires: 372,
          puffs: { jitter: 0.02, hiss: 0.45, wobble: 0.9 },
          size: 1,
          whirr: 0.035,
          treble: 3600,
        },
        {
          fires: 296,
          puffs: { jitter: 0.01, hiss: 0.3, wobble: 0.3 },
          size: 1.2,
          whirr: 0.11,
          treble: 3000,
        },
        {
          fires: 196,
          puffs: { jitter: 0.035, hiss: 0.8, wobble: 1.1 },
          size: 0.7,
          whirr: 0.02,
          treble: 4600,
        },
      ],
      take,
    );
    const out = resonate(
      pulses(n, fires, 0.0022 / size, rand, { ...puffs, pattern: [1, 0.8] }),
      [
        [190 * size, 2, 1],
        [380 * size, 3, 0.7],
        [700 * size, 3, 0.7],
        [1250 * size, 3, 0.45],
      ],
      0.25,
    );
    // Chain and cooling-fin whirr.
    mix(out, filter(noise(n, rand), 'band', 2600, 0.8), whirr);
    return radiate(out, treble, 260 * size);
  },

  // A passing car: mostly tyre hush around 900 Hz over a faint four-cylinder hum. An older van has
  // a gruffer engine that is heard over its tyres.
  car(rand, take) {
    const n = buffer(5).length;
    const { hush, fires, size, engine } = nth(
      [
        { hush: 850, fires: 380, size: 1, engine: 0.22 },
        { hush: 620, fires: 270, size: 1.5, engine: 0.62 },
      ],
      take,
    );
    const tyres = filter(filter(noise(n, rand), 'band', hush, 0.6), 'low', 2200);
    const road = filter(noise(n, rand), 'band', 160, 0.7);
    const texture = swell(n, 30, rand);
    const hum = resonate(
      pulses(n, fires, 0.004, rand, { jitter: 0.012, hiss: 0.1, pattern: [1, 0.85, 0.95, 0.88] }),
      [
        [76 * size, 2, 1],
        [160 * size, 2, 0.5],
      ],
    );
    const out = tyres.map((v, i) => v * (0.85 + 0.3 * texture[i]!) + road[i]! * 0.9);
    return filter(mix(out, hum, engine), 'high', 45);
  },

  // A jeepney or bus diesel: slow uneven firing, and on every injection the block rings like a
  // hammered pot (the clatter). An old one lopes along on one weak cylinder and clatters most; a
  // third pulls harder, so faster and more even, with its fan roaring.
  diesel(rand, take) {
    const n = buffer(4).length;
    const { fires, pattern, jitter, size, clatter, fan } = nth(
      [
        {
          fires: 124,
          pattern: [1, 0.78, 0.94, 0.7],
          jitter: 0.03,
          size: 1,
          clatter: 0.24,
          fan: 0.07,
        },
        {
          fires: 96,
          pattern: [1, 0.4, 0.95, 0.75],
          jitter: 0.06,
          size: 0.85,
          clatter: 0.36,
          fan: 0.04,
        },
        {
          fires: 176,
          pattern: [1, 0.9, 0.96, 0.86],
          jitter: 0.015,
          size: 1.25,
          clatter: 0.13,
          fan: 0.13,
        },
      ],
      take,
    );
    const out = resonate(
      pulses(n, fires, 0.006, rand, { jitter, hiss: 0.5, pattern }),
      [
        [62 * size, 2, 1.2],
        [125 * size, 2.5, 1],
        [270 * size, 3, 0.7],
        [520 * size, 3, 0.4],
      ],
      0.1,
    );
    for (let k = 0; k < fires; k++) {
      const time = ((k + 0.93 + 0.05 * rand()) / fires) * 4;
      const g = clatter * pattern[k % 4]! * between(rand, 0.5, 1.1);
      for (const f of [1180, 1730, 2480, 3350])
        strike(out, time, f * between(rand, 0.96, 1.04), 0.0035, g * between(rand, 0.35, 1));
    }
    // Radiator fan and intake.
    mix(out, filter(noise(n, rand), 'band', 700, 0.5), fan);
    return radiate(out, 4200, 130);
  },

  // A pump boat: a single-cylinder engine with an open pipe, putt-putting over its own wash.
  // A smaller one runs lighter and faster.
  motorboat(rand, take) {
    const n = buffer(4).length;
    const { fires, size } = nth(
      [
        { fires: 84, size: 1 },
        { fires: 132, size: 1.35 },
      ],
      take,
    );
    const out = resonate(
      pulses(n, fires, 0.005 / size, rand, { jitter: 0.05, hiss: 0.9, wobble: 0.2 }),
      [
        [105 * size, 2.5, 1.2],
        [310 * size, 3.5, 1],
        [560 * size, 4, 0.7],
        [1050 * size, 4, 0.35],
      ],
      0.25,
    );
    const wash = filter(noise(n, rand), 'band', 900, 0.5);
    const surge = swell(n, 8, rand);
    for (let i = 0; i < n; i++) out[i]! += wash[i]! * (0.03 + 0.06 * surge[i]!);
    return radiate(out, 3500, 190);
  },

  // Paddling: the blade dips with a soft plop, pulls a swirl of water, and lifts out dripping.
  paddle(rand) {
    const n = buffer(5.2).length;
    const out = filter(noise(n, rand), 'band', 380, 0.6);
    const calm = swell(n, 6, rand);
    const pull = filter(noise(n, rand), 'band', 520, 0.9);
    const eddy = swell(n, 60, rand);
    for (let i = 0; i < n; i++) out[i]! *= 0.02 + 0.025 * calm[i]!;
    for (const [dip, level] of [
      [0.35, 1],
      [2.98, 0.8],
    ] as const) {
      const length = Math.floor(1.1 * SOUND_RATE);
      const start = Math.floor(dip * SOUND_RATE);
      const push: Curve = [0, 0, 0.06, 0.5, 0.2, 0.16, 0.5, 0.3, 1, 0];
      for (let i = 0; i < length; i++)
        out[start + i]! += pull[start + i]! * level * at(push, i / length) * (0.3 + eddy[i]!);
      for (let i = 0; i < 24; i++)
        bubble(out, dip + 0.03 + 0.8 * rand() ** 2, between(rand, 240, 1000), 0.3 * level * rand());
      for (let i = 0; i < 16; i++) {
        // Drips from the lifted blade, thinning out.
        const time = dip + 1.05 + 1.2 * (i / 16) ** 1.6 + 0.05 * rand();
        bubble(out, time, between(rand, 900, 2600), 0.2 * level * (1 - i / 20) * rand());
      }
    }
    return out;
  },

  // A train: wheels rumbling on steel, a diesel locomotive's drone, and at each rail joint the two
  // axles of every bogie going "clack-clack".
  train(rand) {
    const n = buffer(4.8).length;
    const out = filter(filter(noise(n, rand), 'low', 170, 0.8), 'high', 35);
    const sway = swell(n, 6, rand);
    const steel = filter(noise(n, rand), 'band', 620, 0.8);
    for (let i = 0; i < n; i++)
      out[i] = out[i]! * (1.1 + 0.5 * sway[i]!) + steel[i]! * (0.22 + 0.14 * sway[i]!);
    mix(out, resonate(pulses(n, 216, 0.006, rand), [[90, 2, 1]]), 0.25);
    const wheel = filter(noise(1600, rand), 'band', 1300, 0.8, false);
    for (let joint = 0; joint < 4; joint++)
      for (const [offset, level] of [
        [0.1, 1],
        [0.29, 0.85],
        [0.62, 0.45],
        [0.81, 0.4],
      ] as const) {
        const time = joint * 1.2 + offset + 0.012 * rand();
        const g = level * between(rand, 0.75, 1);
        strike(out, time, 72, 0.035, 0.7 * g);
        strike(out, time, 185, 0.022, 0.5 * g);
        strike(out, time, 640 * between(rand, 0.97, 1.03), 0.012, 0.65 * g);
        strike(out, time, 1480 * between(rand, 0.97, 1.03), 0.008, 0.45 * g);
        mix(
          out,
          wheel.map((v, i) => v * Math.exp(-i / 180)),
          0.9 * g,
          time * SOUND_RATE,
        );
      }
    return out;
  },

  // A plaza murmur: people talking over each other in phrases of random vowels, a few steps away:
  // mostly men, or mostly women and a child.
  crowd(rand, take) {
    const seconds = 4.4;
    const near = buffer(seconds);
    const vowels = [
      [730, 1150],
      [420, 2000],
      [330, 2250],
      [500, 950],
      [380, 850],
      [600, 1600],
    ] as const;
    const voices = [
      [108, 126, 142, 196, 228],
      [118, 188, 206, 238, 292],
    ];
    for (const base of nth(voices, take)) {
      let time = seconds * rand();
      const end = time + seconds - 0.7;
      while (time < end) {
        const syllables = 4 + Math.floor(rand() * 6);
        const length = syllables * between(rand, 0.15, 0.21);
        const pitch: number[] = [];
        const amp: number[] = [0, 0];
        const f1: number[] = [];
        const f2: number[] = [];
        for (let s = 0; s < syllables; s++) {
          const t = (s + 0.5 + 0.25 * rand()) / syllables;
          const [a, b] = vowels[Math.floor(rand() * vowels.length)]!;
          const size = base > 160 ? 1.15 : 1;
          pitch.push(t, base * between(rand, 0.88, 1.2) * (1.08 - 0.2 * t));
          amp.push(t, between(rand, 0.35, 1), (s + 0.97) / syllables, between(rand, 0.02, 0.3));
          f1.push(t, a * size);
          f2.push(t, b * size);
        }
        amp[amp.length - 1] = 0;
        amp.push(1, 0);
        voice(near, time, Math.min(length, end + 0.5 - time), rand, {
          pitch,
          amp,
          formants: [
            [f1, 5, 1],
            [f2, 7, 0.7],
            [2800, 5, 0.25],
          ],
          breath: 0.12,
          rasp: 0.08,
        });
        time += length + between(rand, 0.15, 0.5);
      }
    }
    // The same talk again, duller and out of step, stands in for the people further back.
    const n = near.length;
    const far = filter(near.slice(), 'low', 900, 0.6);
    const out = mix(mix(near.slice(), far, 0.8, n * 0.37), far, 0.6, n * 0.71);
    mix(out, filter(noise(n, rand), 'band', 500, 0.6), 0.05);
    return filter(filter(out, 'low', 3400), 'high', 160);
  },

  // An ambulance's or fire truck's wail: the pitch climbs quickly and winds down slowly.
  siren(rand) {
    return wail(5.2, 1, 600, 1400, 0.36, rand);
  },

  // A police yelp: the same circuit sweeping three times a second.
  yelp(rand) {
    return wail(4, 13, 620, 1450, 0.45, rand);
  },

  // Fish balls in hot oil: water flashing to steam in thousands of tiny bursts, over a soft seethe.
  sizzle(rand) {
    const n = buffer(5).length;
    const hiss = filter(filter(noise(n, rand), 'high', 2600, 0.6), 'low', 8500, 0.6);
    const seethe = filter(noise(n, rand), 'band', 700, 0.8);
    const heat = swell(n, 9, rand);
    const spit = swell(n, 90, rand);
    const out = hiss.map(
      (v, i) => v * (0.3 + 0.25 * heat[i]! + 0.3 * spit[i]!) + seethe[i]! * (0.1 + 0.1 * heat[i]!),
    );
    for (let i = 0; i < 1500; i++) {
      const time = 5 * rand();
      const h = heat[Math.floor((time / 5) * n)]!;
      const g = (0.2 + 2.2 * rand() ** 7) * (0.4 + h);
      strike(out, time, between(rand, 1800, 8500), between(rand, 0.0003, 0.0013), g);
    }
    for (let i = 0; i < 60; i++)
      bubble(out, 5 * rand(), between(rand, 500, 1500), 0.22 * rand() ** 2);
    return out;
  },

  // A level crossing's gong: an electric hammer on a steel dome, five strokes in two seconds.
  crossingBell(rand) {
    const out = buffer(4);
    const gong = buffer(4);
    for (const [f, decay, level] of [
      [738, 0.42, 0.9],
      [742, 0.4, 0.5],
      [1765, 0.3, 1],
      [1777, 0.28, 0.6],
      [3090, 0.14, 0.5],
      [3118, 0.13, 0.35],
      [4620, 0.07, 0.3],
      [6350, 0.03, 0.2],
    ] as const)
      strike(gong, 0, f, decay, level);
    const clank = filter(noise(8192, rand), 'band', 2600, 0.8);
    for (let k = 0; k < 10; k++) {
      const time = (k + 0.03 * rand()) * 0.4;
      const g = (k % 2 ? 0.8 : 1) * between(rand, 0.94, 1.04);
      mix(out, gong, g, time * SOUND_RATE);
      puff(out, clank, time, 0.0004, 0.004, 1.2 * g, rand);
    }
    return out;
  },

  // A downpour on corrugated iron: every drop rings the sheet it lands on, and thousands a second
  // add up to a roar with the roof's own notes in it.
  tinRoof(rand) {
    const n = buffer(5).length;
    const out = filter(filter(noise(n, rand), 'band', 1500, 0.4), 'low', 4500);
    const squall = swell(n, 7, rand);
    for (const sheet of [
      [
        [410, 9, 1],
        [1130, 14, 1.1],
        [2480, 18, 0.9],
      ],
      [
        [560, 9, 0.9],
        [1490, 14, 1],
        [3260, 18, 0.7],
      ],
      [
        [730, 10, 0.8],
        [1910, 16, 1],
      ],
    ] as const) {
      const drops = new Float32Array(n);
      for (let i = 0; i < 6000; i++)
        drops[Math.floor(rand() * n)]! += (rand() < 0.5 ? -1 : 1) * (0.5 + 26 * rand() ** 24);
      mix(out, resonate(drops, sheet, 0.05), 0.95);
    }
    for (let i = 0; i < n; i++) out[i]! *= 0.8 + 0.4 * squall[i]!;
    return filter(out, 'high', 200);
  },

  // Daytime cicadas: each buckles its ribs a hundred-odd times a second, a hard dry buzz, and the
  // trees take it up from one another so that the chorus comes and goes.
  cicadas(rand) {
    const out = buffer(5);
    const n = out.length;
    for (const [f, q, buzz, waves, level] of [
      [4350, 9, 118, 3, 1],
      [5150, 11, 143, 2, 0.8],
      [5900, 10, 97, 4, 0.5],
      [7200, 8, 211, 3, 0.25],
    ] as const) {
      const song = filter(noise(n, rand), 'band', f, q);
      const surge = swell(n, waves, rand);
      const click = Math.round(buzz * 5) / n;
      const offset = rand();
      for (let i = 0; i < n; i++) {
        const p = (i * click + offset) % 1;
        const fade = p < 0.12 ? 1 : (1 - p) / 0.88;
        const rib = p < 0.12 ? p / 0.12 : fade * fade * fade;
        const s = surge[i]!;
        out[i]! += song[i]! * level * (0.08 + 0.92 * s * s) * (0.12 + rib);
      }
    }
    return out;
  },

  // Passers-by: sandals flap (the sole lands, then slaps the heel), shoes knock heel and toe, and
  // everyone keeps their own pace, coming near and going off. Or most of them in shoes, in more
  // of a hurry.
  steps(rand, take) {
    const seconds = 6;
    const out = buffer(seconds);
    const n = out.length;
    const scuff = filter(noise(16384, rand), 'band', 2300, 0.5);
    const sole = filter(noise(8192, rand), 'band', 480, 0.7);
    const walkers = [
      [
        [11, true, 1, 1],
        [10, false, 0.9, 0.9],
        [12, true, 1.2, 0.6],
        [11, false, 1.15, 0.45],
        [13, true, 1.35, 0.35],
      ],
      [
        [13, false, 1.25, 1],
        [9, true, 0.8, 0.8],
        [14, false, 1.05, 0.6],
        [12, true, 1.3, 0.6],
        [10, false, 0.85, 0.5],
      ],
    ] as const;
    for (const [paces, sandals, size, level] of nth<(typeof walkers)[number]>(walkers, take)) {
      const near = swell(n, 2, rand);
      const offset = rand();
      for (let k = 0; k < paces; k++) {
        const time = (((k + offset + 0.11 * rand()) / paces) * seconds) % seconds;
        const g = level * (0.12 + near[Math.floor((time / seconds) * n)]!) * between(rand, 0.6, 1);
        const f = size * between(rand, 0.92, 1.08);
        strike(out, time, 105 * f, 0.016, 0.45 * g);
        puff(out, sole, time, 0.002, 0.013, 1.1 * g, rand);
        if (sandals) {
          puff(out, scuff, time, 0.004, 0.02, 0.45 * g, rand);
          const slap = time + between(rand, 0.09, 0.13);
          puff(out, scuff, slap, 0.0006, 0.007, 1.3 * g, rand);
          strike(out, slap, 880 * f, 0.005, 0.5 * g);
        } else {
          strike(out, time, 1250 * f, 0.004, 0.9 * g);
          strike(out, time, 2350 * f, 0.0025, 0.6 * g);
          const toe = time + between(rand, 0.1, 0.14);
          puff(out, sole, toe, 0.002, 0.011, 0.6 * g, rand);
          puff(out, scuff, toe, 0.003, 0.016, 0.35 * g, rand);
        }
        // Grit under a dragged foot now and then.
        if (rand() < 0.3) puff(out, scuff, time + 0.16, 0.05, 0.03, 0.22 * g, rand);
      }
    }
    return mix(out, filter(noise(n, rand), 'band', 600, 0.4), 0.012);
  },

  ...MUSIC,
  ...WATER,
  ...PLACE_LOOPS,
  ...VEHICLE_LOOPS,
  ...PARADE_LOOPS,
  ...DEVOTION_LOOPS,
  ...BREEZE_LOOPS,
};
