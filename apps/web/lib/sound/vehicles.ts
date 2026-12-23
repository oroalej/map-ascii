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
