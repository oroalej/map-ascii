import {
  at,
  between,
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
  voice,
} from './dsp';

const TAU = 2 * Math.PI;

/** A pitch in Hz at a moment of a sound (0 to 1). */
type Pitch = (t: number) => number;

/** A pitch that heads for each point of `curve` quickly and then ever slower; `haste` is how much. */
const chase =
  (curve: Curve, haste = 2): Pitch =>
  (t) => {
    let k = 2;
    while (k < curve.length - 2 && curve[k]! < t) k += 2;
    const u = (t - curve[k - 2]!) / (curve[k]! - curve[k - 2]!);
    const share = (1 - Math.exp(-haste * u)) / (1 - Math.exp(-haste));
    return curve[k - 1]! + (curve[k + 1]! - curve[k - 1]!) * share;
  };

/** The turns completed at each sample at `pitch` turns a second: whole at the end of a loop. */
function turns(n: number, pitch: Pitch, loop = true): Float64Array {
  const x = new Float64Array(n);
  let total = 0;
  let step = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) step = pitch(i / n) / SOUND_RATE;
    x[i] = total;
    total += step;
  }
  if (loop) for (let i = 0; i < n; i++) x[i]! *= Math.round(total) / total;
  return x;
}

/**
 * A mechanical siren: a motor spins a drum whose ten ports chop a stream of air. The drum runs a
 * little off center and no two ports are alike, so the howl growls once a turn; faster is louder.
 */
function drum(n: number, pitch: Pitch, top: number, rand: Rand, loop = true): Float32Array {
  const ports = 10;
  const size = 4096;
  const flow = new Float32Array(size + 1);
  const cuts = Array.from(
    { length: ports },
    (_, k) => between(rand, 0.75, 1) * (1 + 0.35 * Math.sin((TAU * k) / ports)),
  );
  for (let j = 0; j <= size; j++) {
    const u = ((j % size) / size) * ports;
    const p = u % 1;
    // A port opens gradually and is cut off sharply.
    const open = p < 0.26 ? p / 0.26 : p < 0.34 ? 1 : Math.max(0, 1 - (p - 0.34) / 0.06);
    flow[j] = open * cuts[Math.floor(u)]!;
  }
  const spin = turns(n, (t) => pitch(t) / ports, loop);
  const out = new Float32Array(n);
  let speed = 0;
  for (let i = 0; i < n; i++) {
    if (i % STEP === 0) speed = (pitch(i / n) / top) ** 1.1;
    const p = (spin[i]! - Math.floor(spin[i]!)) * size;
    const j = Math.floor(p);
    const v = flow[j]! + (flow[j + 1]! - flow[j]!) * (p - j);
    out[i] = (v * (1 + 0.35 * (rand() * 2 - 1)) - 0.19) * speed;
  }
  return resonate(
    out,
    [
      [480, 0.9, 0.35],
      [1150, 1.1, 1.4],
      [2400, 1.4, 1.6],
    ],
    0.1,
    loop,
  );
}

/** Air horns: trumpets at `notes` Hz blown together, brassy at full pressure, sagging as it goes. */
function blast(
  out: Float32Array,
  time: number,
  seconds: number,
  notes: readonly number[],
  gain: number,
  rand: Rand,
): void {
  const edge = 0.05 / seconds;
  for (const f of notes)
    voice(out, time + 0.012 * rand(), seconds, rand, {
      pitch: [0, f * 0.92, edge * 1.6, f, 1 - edge * 2, f * 0.995, 1, f * 0.93],
      amp: [0, 0, edge, gain, 1 - edge * 1.6, 0.9 * gain, 1, 0],
      formants: [
        [f * 2, 0.9, 1],
        [[0, 700, edge * 2, 1150, 1 - edge, 1100, 1, 700], 1.2, 1.8],
        [2500, 1.5, 1.7],
      ],
      breath: 0.1,
      rasp: 0.06,
    });
}

/** An electronic siren's `wave`, clipped by its amplifier, through the horn speaker. */
function speaker(n: number, wave: (i: number) => number, amp: Curve): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.tanh(2.6 * wave(i) + 0.5) * at(amp, i / n);
  return resonate(
    out,
    [
      [820, 1.1, 0.6],
      [1700, 1.4, 1],
      [3100, 2.2, 0.6],
    ],
    0,
    false,
  );
}

/** Reflections off the house fronts. */
const STREET = [
  [0.061, 0.22],
  [0.137, 0.16],
  [0.243, 0.1],
] as const;

/** Vehicles that sound like no other. */
export const VEHICLE_LOOPS = {
  // A fire truck: the motor siren winds up to a growling howl and coasts back down, and the air
  // horns push in over the engine while it sinks.
  fireSiren(rand) {
    const n = buffer(6).length;
    const out = drum(n, chase([0, 135, 0.48, 465, 1, 135], 1.2), 465, rand);
    blast(out, 3.5, 0.85, [156, 197, 235], 0.17, rand);
    blast(out, 4.6, 0.5, [156, 197, 235], 0.17, rand);
    const engine = resonate(pulses(n, 252, 0.005, rand, { pattern: [1, 0.85, 0.95] }), [
      [84, 2, 1],
      [240, 2, 0.6],
    ]);
    return echo(mix(out, engine, 0.16), STREET, 1300);
  },

  // A coach pulling through a gear: six even cylinders hum, the gearbox and the turbo whine up with
  // them, and all of it eases off at the shift. A big fan roars behind the grille.
  bus(rand, take) {
    const { seconds, pull, cylinders, body, mesh, turbo, blades, bumps } = nth(
      [
        {
          seconds: 5.6,
          pull: [0, 58, 0.84, 76, 1, 58],
          cylinders: [1, 0.93, 0.97, 0.9, 0.98, 0.94],
          body: 1,
          mesh: 11.7,
          turbo: 0.007,
          blades: 520,
          bumps: [],
        },
        // An old city bus that keeps its speed: a lower, lumpy drone (two cylinders are tired) in a
        // bigger body, a deep gearbox, no turbo, and window panes that rattle at every bump.
        {
          seconds: 5.2,
          pull: [0, 40, 0.35, 43.5, 0.7, 41, 1, 40],
          cylinders: [1, 0.6, 0.95, 0.85, 1, 0.45],
          body: 0.78,
          mesh: 7.3,
          turbo: 0,
          blades: 380,
          bumps: [
            [0.7, 0.8],
            [1.02, 1],
            [3.3, 0.6],
            [4.35, 0.9],
          ],
        },
      ] as const,
      take,
    );
    const n = buffer(seconds).length;
    const revs = chase(pull);
    const fires = turns(n, revs);
    const gas = new Float32Array([1]);
    let out: Float32Array = new Float32Array(n);
    for (let i = 0, k = -1; i < n; i++)
      if (Math.floor(fires[i]!) > k) {
        k++;
        const g = cylinders[k % 6]! * between(rand, 0.95, 1.05);
        puff(out, gas, i / SOUND_RATE, 0.0016, 0.0026, g, rand);
      }
    out = resonate(out, [
      [70 * body, 1.5, 0.6],
      [140 * body, 1.8, 1],
      [260 * body, 2, 1.3],
      [480 * body, 2, 0.9],
    ]);
    const gear = turns(n, (t) => revs(t) * mesh);
    // The turbo answers the engine a moment late.
    const whine = turns(n, (t) => 2600 + 38 * revs((t + 0.97) % 1));
    const fan = filter(noise(n, rand), 'band', blades, 0.5);
    const air = swell(n, 9, rand);
    for (let i = 0; i < n; i++) {
      const a = TAU * gear[i]!;
      out[i]! +=
        0.018 * (Math.sin(a) + 0.4 * Math.sin(2 * a)) +
        turbo * Math.sin(TAU * whine[i]!) +
        fan[i]! * (0.17 + 0.06 * air[i]!);
    }
    for (const [bump, level] of bumps) {
      strike(out, bump, 71, 0.05, 0.5 * level);
      for (let k = 0; k < 14; k++) {
        const late = k / 14;
        const g = 0.22 * level * (1 - late) * between(rand, 0.5, 1);
        const time = bump + 0.02 + 0.34 * late + between(rand, 0, 0.012);
        strike(out, time, between(rand, 1150, 1500), 0.008, g);
        strike(out, time, between(rand, 2500, 3300), 0.005, 0.7 * g);
      }
    }
    return radiate(out, 5200, 100);
  },

  // A loaded truck: a big engine turning slowly, tires rumbling, and at every bump the tailgate
  // bangs on its hinges and the loose chains jingle after it.
  truck(rand, take) {
    const { seconds, fires, cylinders, body, bumps, gate, loose } = nth(
      [
        {
          seconds: 5.8,
          fires: 144,
          cylinders: [1, 0.8, 0.9],
          body: 1,
          bumps: [
            [0.3, 0.7],
            [1.25, 1],
            [2.7, 0.55],
            [3.4, 0.9],
            [4.75, 0.75],
          ],
          gate: 1,
          loose: 1,
        },
        // A smaller four-cylinder one with a wooden bed: it revs higher, both axles hit each bump,
        // and planks clatter where the other has chains.
        {
          seconds: 5.2,
          fires: 208,
          cylinders: [1, 0.72, 0.94, 0.8],
          body: 1.42,
          bumps: [
            [0.55, 0.75],
            [0.8, 1],
            [2.95, 0.6],
            [3.2, 0.8],
          ],
          gate: 1.5,
          loose: 0.3,
        },
      ] as const,
      take,
    );
    const n = buffer(seconds).length;
    const out = resonate(
      pulses(n, fires, 0.011 / body, rand, {
        jitter: 0.02,
        hiss: 0.35,
        wobble: 0.3,
        pattern: cylinders,
      }),
      [
        [49 * body, 2, 1.3],
        [98 * body, 2.2, 1],
        [196 * body, 2.5, 1],
        [390 * body, 2.5, 0.6],
      ],
      0.05,
    );
    const road = filter(noise(n, rand), 'low', 130, 0.8);
    const sway = swell(n, 8, rand);
    for (let i = 0; i < n; i++) out[i]! += road[i]! * (0.5 + 0.8 * sway[i]!);
    const clank = filter(noise(8192, rand), 'band', 1100, 0.7);
    for (const [bump, level] of bumps) {
      strike(out, bump, 47, 0.06, 1.1 * level);
      strike(out, bump, 83, 0.04, 0.8 * level);
      let time = bump + 0.03;
      let gap = between(rand, 0.1, 0.14);
      for (let g = level; g > 0.18 * level; g *= between(rand, 0.55, 0.75)) {
        for (const [f, decay, gain] of [
          [172, 0.045, 0.6],
          [318, 0.04, 0.7],
          [547, 0.03, 0.6],
          [893, 0.022, 0.45],
          [1360, 0.014, 0.35],
        ] as const)
          strike(
            out,
            time,
            f * gate * between(rand, 0.98, 1.02),
            decay,
            gain * g * between(rand, 0.6, 1),
          );
        puff(out, clank, time, 0.0006, 0.007, 1.3 * g, rand);
        time += gap;
        gap *= between(rand, 0.65, 0.85);
      }
      for (let k = 0; k < 26; k++) {
        const late = rand() ** 1.6;
        const g = 0.3 * level * (1 - 0.85 * late) * between(rand, 0.3, 1);
        strike(out, bump + 0.05 + 0.75 * late, between(rand, 2300, 5400) * loose, 0.012, g);
      }
    }
    // The chains are never quite still.
    for (let k = 0; k < 70; k++)
      strike(out, seconds * rand(), between(rand, 2600, 5000) * loose, 0.01, 0.07 * rand());
    return radiate(out, 6000, 65);
  },

  // A bicycle rolls by: the freewheel ticks as it coasts and slows, then a push on the pedals stops
  // the ticking and whirs the chain. The tires hiss all along.
  bicycle(rand) {
    const n = buffer(5).length;
    const speed = chase([0, 27, 0.74, 17, 1, 27]);
    const out = filter(noise(n, rand), 'band', 2100, 0.6);
    const grit = swell(n, 60, rand);
    const chain = filter(noise(n, rand), 'band', 3400, 1.6);
    const teeth = turns(n, speed);
    const pawl = Array.from({ length: 18 }, () => between(rand, 0.65, 1));
    const click = filter(noise(8192, rand), 'band', 3800, 0.8);
    const pedal: Curve = [0, 0, 0.74, 0, 0.78, 1, 0.86, 0.55, 0.93, 1, 0.98, 0.1, 1, 0];
    for (let i = 0; i < n; i++) {
      const link = 0.5 + 0.5 * Math.cos(TAU * teeth[i]! * 2);
      out[i] =
        out[i]! * (0.11 + 0.08 * grit[i]!) + chain[i]! * at(pedal, i / n) * 0.2 * link * link;
    }
    for (let i = 0, k = 0; i < 0.74 * n; i++)
      if (teeth[i]! > k + 0.5) {
        k++;
        const time = i / SOUND_RATE;
        const g = pawl[k % 18]! * between(rand, 0.85, 1);
        for (const [f, decay, gain] of [
          [1980, 0.0028, 0.42],
          [3350, 0.0022, 0.68],
          [5200, 0.0014, 0.5],
        ] as const)
          strike(out, time, f * between(rand, 0.98, 1.02), decay, gain * g);
        puff(out, click, time, 0.0002, 0.0008, 0.75 * g, rand);
        puff(out, click, time + 0.0045, 0.0002, 0.0006, 0.35 * g, rand);
      }
    return filter(out, 'high', 500);
  },
} satisfies Record<string, Build>;

export const VEHICLE_SHOTS = {
  // An ambulance: one wail up and down, then the driver flicks to two quick yelps.
  ambulanceCall(_rand, take) {
    const { seconds, sweep, end } = nth(
      [
        {
          seconds: 2.4,
          sweep: [
            0, 600, 0.26, 1400, 0.63, 640, 0.69, 1450, 0.77, 640, 0.83, 1450, 0.91, 640, 1, 600,
          ],
          end: 0.895,
        },
        // Traffic ahead: four yelps in a row, and a wail that is cut off at the top.
        {
          seconds: 2.2,
          sweep: [
            0, 700, 0.06, 1500, 0.14, 700, 0.2, 1500, 0.28, 700, 0.34, 1500, 0.42, 700, 0.48, 1500,
            0.56, 620, 0.85, 1420, 1, 1420,
          ],
          end: 0.865,
        },
      ],
      take,
    );
    const n = buffer(seconds).length;
    const phase = turns(n, chase(sweep), false);
    const amp: Curve = [0, 0, 0.008, 1, end, 1, end + 0.015, 0, 1, 0];
    return echo(
      speaker(n, (i) => Math.sin(TAU * phase[i]!), amp),
      STREET,
      1800,
      false,
    );
  },

  // A police car: "whoop-whoop", each sweep shooting up and stopping dead, and a buzzing blip of
  // the horn button.
  policeWhoop(_rand, take) {
    const { sweep, amp, button } = nth(
      [
        {
          sweep: [0, 520, 0.26, 1650, 0.262, 520, 0.3, 520, 0.56, 1650, 0.562, 520, 1, 520],
          amp: [
            0, 0, 0.012, 0.8, 0.25, 1, 0.262, 0, 0.3, 0, 0.312, 0.8, 0.55, 1, 0.562, 0, 0.62, 0,
            0.63, 1.7, 0.83, 1.7, 0.845, 0, 1, 0,
          ],
          button: [0.6, 1],
        },
        // The button first, twice, "brrp-brrp", then a single slow whoop that turns back down.
        {
          sweep: [0, 480, 0.42, 480, 0.66, 1500, 0.86, 560, 1, 520],
          amp: [
            0, 0, 0.01, 1.7, 0.1, 1.7, 0.112, 0, 0.17, 0, 0.18, 1.7, 0.33, 1.7, 0.342, 0, 0.42, 0,
            0.435, 0.8, 0.66, 1, 0.83, 0.8, 0.86, 0, 1, 0,
          ],
          button: [0, 0.4],
        },
      ] as const,
      take,
    );
    const n = buffer(1.6).length;
    const phase = turns(n, (t) => at(sweep, t), false);
    const sine = (turn: number) => Math.sin(TAU * turn);
    const wave = (i: number) => {
      const s = i / SOUND_RATE;
      return i < button[0] * n || i >= button[1] * n
        ? sine(phase[i]!)
        : sine(233 * s) + sine(294 * s) + 0.5 * sine(466 * s);
    };
    return echo(speaker(n, wave, amp), STREET, 1800, false);
  },

  // A fire truck: two long pushes on the roof's air horns while the motor siren growls up behind.
  fireHorn(rand, take) {
    const { motor, howl, notes, pushes } = nth(
      [
        {
          motor: [0, 120, 0.62, 330, 1, 200],
          howl: 1,
          notes: [156, 158, 196, 199, 235],
          pushes: [
            [0.01, 0.9],
            [1.08, 1.12],
          ],
        },
        // A smaller engine: three short jabs and a long one on higher horns, over a siren that is
        // already coasting down.
        {
          motor: [0, 290, 0.2, 330, 1, 130],
          howl: 0.55,
          notes: [208, 211, 247, 250, 311],
          pushes: [
            [0.01, 0.22],
            [0.33, 0.22],
            [0.65, 0.22],
            [1.02, 1.1],
          ],
        },
      ] as const,
      take,
    );
    const n = buffer(2.4).length;
    const out = drum(n, chase(motor), 330, rand, false);
    const swellIn: Curve = [0, 0, 0.1, 0.8, 0.85, 0.8, 0.97, 0, 1, 0];
    for (let i = 0; i < n; i++) out[i]! *= at(swellIn, i / n) * howl;
    for (const [time, seconds] of pushes) blast(out, time, seconds, notes, 0.5, rand);
    // So much pressure that the air itself flattens the peaks.
    return echo(
      out.map((v) => Math.tanh(1.6 * v)),
      STREET,
      1500,
      false,
    );
  },
} satisfies Record<string, Build>;
