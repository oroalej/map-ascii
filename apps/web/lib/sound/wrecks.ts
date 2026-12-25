/**
 * What is heard of a road accident (accidents.ts): tires, the bump, a car door, and the gear of the
 * tow truck that takes the wreck away.
 */
import {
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
  type Rand,
  strike,
  tone,
  voice,
} from './dsp';
import { engine } from './engines';
import { crackle, knock } from './places';

/** The house fronts it comes back from: s, and how loud. */
const STREET = [
  [0.07, 0.2],
  [0.16, 0.12],
] as const;

/** Hard rubber that catches and slips on the road rings here, Hz: a squeal, but no whistle. */
const RUBBER = [
  [1240, 7, 1],
  [2050, 6, 0.4],
] as const;
/** A car's body, as another one is pushed into it. */
const BODY = [
  [64, 0.06, 1],
  [103, 0.05, 0.9],
  [187, 0.035, 0.6],
  [420, 0.02, 0.35],
] as const;
/** Its door: heavier than a house's, on soft rubber. */
const DOOR = [
  [92, 0.032, 1],
  [158, 0.024, 0.8],
  [330, 0.014, 0.45],
  [760, 0.007, 0.2],
] as const;
/** The link of a chain as it runs over the drum of a winch. */
const LINK = [
  [1180, 0.016, 1],
  [1760, 0.012, 0.6],
  [2640, 0.007, 0.25],
] as const;
/** How often a truck beeps while it backs, times a lap of so many s, for how long, s, and how high, Hz. */
const BEEPS = { count: 4, lap: 4, seconds: 0.44, hz: 1020 } as const;

/** Adds what rushes along with a motor, at each of these pitches, Hz: without it, it would be a tune. */
function rushes(out: Float32Array, pitches: readonly number[], gain: number, rand: Rand) {
  for (const f of pitches) mix(out, filter(noise(out.length, rand), 'band', f, 1.6), gain);
  return out;
}

export const WRECK_LOOPS = {
  // A truck that backs: a round beep every second.
  beeper() {
    const { count, lap, seconds, hz } = BEEPS;
    const out = buffer(lap);
    for (let k = 0; k < count; k++)
      tone(
        out,
        0.02 + (k * lap) / count,
        seconds,
        hz,
        [0, 0, 0.07, 1, 0.8, 0.9, 1, 0],
        [1, 0.16, 0.05],
      );
    return out;
  },

  // The bed of a tow truck slides: its pump whirs, and oil runs.
  hydraulics(rand) {
    const seconds = 4;
    const out = engine(rand, { seconds, hum: 236, harmonics: [0.5, 1, 0.3, 0.15] });
    filter(rushes(out, [540, 1150], 5, rand), 'low', 1800, 0.6);
    // A lap that doesn't begin on a beat, where every note rises at once.
    return mix(buffer(seconds), out, 1, 0.3 * out.length);
  },

  // A winch: a small motor under load, and the chain that runs over its drum link by link.
  winch(rand) {
    const seconds = 4;
    const out = engine(rand, { seconds, hum: 312, harmonics: [1, 0.55, 0.3, 0.12] });
    rushes(out, [900, 1500], 4, rand);
    const links = 19;
    for (let k = 0; k < links; k++) {
      const time = ((k + between(rand, -0.45, 0.45) + 0.5) * seconds) / links;
      const size = between(rand, 0.85, 1.15);
      const link = LINK.map(([f, decay, share]) => [f * size, decay, share] as const);
      knock(out, time, between(rand, 0.7, 2.4), link, rand);
      crackle(out, time, 0.09, 6, [700, 2400], 2, rand);
    }
    return filter(out, 'low', 2600, 0.6);
  },
} satisfies Record<string, Build>;

export const WRECK_SHOTS = {
  // Tires lock and screech, lower as the car slows. Or not for long, or they catch once in between.
  skid(rand, take) {
    const { seconds, pitch, amp } = nth<{ seconds: number; pitch: Curve; amp: Curve }>(
      [
        {
          seconds: 0.78,
          pitch: [0, 610, 0.5, 622, 1, 540],
          amp: [0, 0, 0.08, 0.8, 0.6, 1, 0.8, 0.5, 1, 0],
        },
        { seconds: 0.55, pitch: [0, 650, 1, 575], amp: [0, 0, 0.1, 1, 0.65, 0.8, 1, 0] },
        {
          seconds: 0.85,
          pitch: [0, 590, 0.4, 560, 0.5, 600, 1, 520],
          amp: [0, 0, 0.06, 0.8, 0.38, 0.75, 0.46, 0.2, 0.55, 1, 0.75, 0.6, 1, 0],
        },
      ],
      take,
    );
    const out = buffer(seconds + 0.25);
    voice(out, 0.01, seconds, rand, { pitch, amp, formants: RUBBER, breath: 0.9, rasp: 0.55 });
    return echo(filter(out, 'low', 2400, 0.6, false), STREET, 1200, false);
  },

  // One car is pushed into another at low speed: two heavy bodies, and metal and plastic that give
  // for a moment. Then bits of a lamp patter on the road.
  bump(rand, take) {
    const { size, gives, bits } = nth(
      [
        { size: 1, gives: 0.26, bits: 13 },
        { size: 0.88, gives: 0.34, bits: 9 },
        { size: 1.1, gives: 0.2, bits: 16 },
      ] as const,
      take,
    );
    const out = buffer(1.5);
    const body = BODY.map(([f, decay, share]) => [f * size, decay / size, share] as const);
    const crush = filter(noise(16384, rand), 'low', 700 * size, 0.7);
    knock(out, 0.012, 1, body, rand, false);
    for (let t = 0.012; t < gives; t += between(rand, 0.018, 0.05))
      puff(out, crush, t, 0.004, 0.022, between(rand, 0.5, 1.4) * (1 - (0.7 * t) / gives), rand);
    crackle(out, 0.02, gives, 70, [420, 1700], 0.8, rand);
    filter(out, 'low', 1900, 0.6, false);
    for (let k = 0; k < bits; k++) {
      const time = 0.24 + 0.9 * rand() ** 1.4;
      strike(out, time, between(rand, 2300, 4300), between(rand, 0.003, 0.01), 0.09 * (1.3 - time), false); // prettier-ignore
    }
    return echo(out, STREET, 1300, false);
  },

  // A car door falls shut: the latch, and at once the weight of it. Or a bigger car's.
  carDoor(rand, take) {
    const size = nth([1, 0.86], take);
    const out = buffer(0.5);
    const door = DOOR.map(([f, decay, share]) => [f * size, decay / size, share] as const);
    const air = filter(noise(8192, rand), 'low', 520 * size, 0.7);
    knock(out, 0.008, 0.22, [[1350, 0.005, 1]], rand, false);
    knock(out, 0.034, 1, door, rand, false);
    puff(out, air, 0.034, 0.003, 0.02, 1.1, rand);
    strike(out, 0.07, 1120, 0.006, 0.12, false);
    return echo(filter(out, 'low', 2300, 0.6, false), STREET, 700, false);
  },
} satisfies Record<string, Build>;
