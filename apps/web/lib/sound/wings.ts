/**
 * Birds that fly off (flights.ts): the wingbeats of one bird a take, from its first to out of earshot.
 * Of a bat, which passes (wild.ts) or is shooed; of a whole flock of little birds that goes up; and
 * of the flock at sunset, too many to count.
 */
import {
  at,
  between,
  buffer,
  type Build,
  type Curve,
  filter,
  mix,
  noise,
  nth,
  puff,
  type Rand,
  SOUND_RATE,
  swell,
} from './dsp';

/** Each kind's wings: what it is that beats the air, whoever flaps it. */
interface Wing {
  /** Where the air that a stroke pushes sounds, in Hz: as the wing is fastest, up from its start. */
  push: readonly [from: number, to: number];
  /** The rustle of the feathers as the wing is drawn up again: where, in Hz, and how much of it. */
  rustle: readonly [f: number, level: number];
  /** What is over this is dulled, in Hz, and more so the farther off the bird is. */
  dull: number;
}
interface Flight {
  seconds: number;
  /** Strokes a second: hard at first, then easing into its pace. */
  rate: Curve;
  /** How hard they are, from the first (0) to the last (1). */
  force: Curve;
  /** How many of the first strokes bring the wings together over its back. */
  claps?: number;
  /** How much its flight feathers whistle on each stroke. */
  whistle?: number;
}

/** Every stroke of a flight: when it starts and ends, in seconds, and how hard it is. */
function strokesOf({ seconds, rate, force }: Flight, rand: Rand) {
  const strokes = [];
  for (let from = 0.006; from < seconds;) {
    const u = from / seconds;
    const to = from + between(rand, 0.93, 1.07) / at(rate, u);
    strokes.push({ from, to, force: at(force, u) * between(rand, 0.8, 1) });
    from = to;
  }
  return strokes;
}

function wingbeats({ push, rustle, dull }: Wing, flight: Flight, rand: Rand): Float32Array {
  const n = Math.round(flight.seconds * SOUND_RATE);
  const strokes = strokesOf(flight, rand);
  // How fast the wing goes down, and how fast it is drawn up: 0 to 1.
  const down = new Float32Array(n);
  const up = new Float32Array(n);
  for (const { from, to, force } of strokes) {
    const first = Math.floor(from * SOUND_RATE);
    const length = (to - from) * SOUND_RATE;
    const turn = 0.56;
    for (let i = Math.max(0, first); i < Math.min(n, first + length); i++) {
      const p = (i - first) / length;
      if (p < turn) down[i] = force * Math.sin(Math.PI * (p / turn) ** 0.8);
      else up[i] = force * Math.sin((Math.PI * (p - turn)) / (1 - turn));
    }
  }
  // The faster the wing, the higher its "whup": the pitch rises and falls with every stroke.
  const sweep = (lo: number, hi: number, by: Float32Array) => by.map((v) => lo + (hi - lo) * v);
  const pulse = (x: Float32Array, by: Float32Array, power: number) =>
    x.map((v, i) => v * by[i]! ** power);
  const out = pulse(filter(noise(n, rand), 'band', sweep(...push, down), 1.1, false), down, 1.6);
  const feathers = filter(noise(n, rand), 'band', rustle[0], 0.8, false);
  mix(out, pulse(feathers, up, 1.4), rustle[1]);
  if (flight.whistle) {
    const reed = filter(noise(n, rand), 'band', sweep(1050, 1500, down), 16, false);
    mix(out, pulse(reed, down, 1.2), flight.whistle);
  }
  if (flight.claps) {
    // Two flat hands of feathers: a short dull pop, nothing sharp.
    const pops = new Float32Array(n);
    for (const { to, force } of strokes.slice(0, flight.claps)) {
      const start = Math.floor(to * SOUND_RATE);
      for (let i = start; i < n && i < start + 1100; i++)
        pops[i]! += force * Math.min(1, (i - start) / 26) * Math.exp((start - i) / 150);
    }
    mix(out, pulse(filter(noise(n, rand), 'band', 760, 1.1, false), pops, 1), 1.5);
  }
  filter(out, 'low', [0, dull, 0.35, dull * 0.8, 1, dull * 0.4], 0.6, false);
  // Into the distance.
  return out.map((v, i) => v * Math.min(1, (n - i) / (0.25 * n)) ** 1.5);
}

const SMALL: Wing = { push: [520, 1250], rustle: [2100, 0.3], dull: 3600 };
const PIGEON: Wing = { push: [260, 720], rustle: [1500, 0.35], dull: 2800 };
const BROAD: Wing = { push: [150, 430], rustle: [900, 0.3], dull: 1700 };
/** Skin instead of feathers: nothing rustles, and little of it is sharp. */
const SKIN: Wing = { push: [230, 620], rustle: [780, 0.12], dull: 1500 };
/** The same, beaten for its life: each stroke claps a little. */
const TAUT: Wing = { push: [300, 980], rustle: [1100, 0.16], dull: 2600 };
/** Swallows by the hundred: soft, or their feathers would add up to a hiss. */
const MANY: Wing = { push: [480, 1200], rustle: [1600, 0.25], dull: 2400 };

/** Who flies by close in the loop: few birds, heard over and over, as each takes 5 ms to make. */
const CLOSE = { birds: 10, times: 6 } as const;

/** The air that a whole flock moves: noise around `pitch`, without its top. */
const draft = (n: number, pitch: number | Curve, rand: Rand, loop: boolean) =>
  filter(filter(noise(n, rand), 'band', pitch, 0.7, loop), 'low', 1700, 0.6, loop);

export const WING_LOOPS = {
  // Hundreds of swallows overhead: one airy rustle that breathes. A few of them come so close that
  // the flutter of their wings is just heard in it.
  flock(rand) {
    const out = buffer(8);
    const n = out.length;
    const breath = swell(n, 5, rand);
    mix(
      out,
      draft(n, 820, rand, true).map((v, i) => v * (0.2 + 0.8 * breath[i]!)),
      0.35,
    );
    for (let i = 0; i < CLOSE.birds; i++) {
      const rate = between(rand, 11, 15);
      const passes: Flight = {
        seconds: between(rand, 0.7, 1.2),
        rate: [0, rate, 1, 0.9 * rate],
        force: [0, 0, 0.45, 1, 1, 0],
      };
      const bird = wingbeats(MANY, passes, rand);
      for (let k = 0; k < CLOSE.times; k++) {
        const start = Math.floor(n * rand());
        mix(out, bird, between(rand, 0.25, 1) ** 3 * (0.25 + 0.75 * breath[start]!), start);
      }
    }
    return out;
  },
} satisfies Record<string, Build>;

/** A flock that goes up: how many birds, over how many seconds, and how fast their wings are. */
interface Flock {
  birds: number;
  within: number;
  rate: readonly [from: number, to: number];
}

export const WING_SHOTS = {
  // A sparrow or a swallow: too fast to count, a soft "frrrp".
  wingsSmall: (rand, take) =>
    wingbeats(
      SMALL,
      nth<Flight>(
        [
          { seconds: 0.75, rate: [0, 22, 1, 15], force: [0, 1, 0.3, 0.75, 1, 0.2] },
          // Flap, glide, flap: the way sparrows bound along.
          {
            seconds: 0.95,
            rate: [0, 21, 1, 17],
            force: [0, 1, 0.3, 0.7, 0.38, 0, 0.5, 0, 0.58, 0.95, 1, 0.5],
          },
          // Off in a hurry.
          { seconds: 0.55, rate: [0, 25, 1, 19], force: [0, 1, 0.4, 0.8, 1, 0.15] },
          // It only half meant to: slower, and then it goes after the others.
          {
            seconds: 0.9,
            rate: [0, 16, 0.4, 18, 1, 22],
            force: [0, 0.6, 0.3, 0.45, 0.5, 1, 1, 0.2],
          },
        ],
        take,
      ),
      rand,
    ),
  // Little birds that go up all together: too many wings to tell apart, one soft "frrrr" that comes
  // up and is carried off. A big flock is several of these in a row (flights.ts).
  wingsFlock(rand, take) {
    const { birds, within, rate } = nth<Flock>(
      [
        { birds: 20, within: 0.45, rate: [14, 21] },
        { birds: 26, within: 0.6, rate: [15, 23] },
        { birds: 16, within: 0.35, rate: [13, 19] },
      ],
      take,
    );
    const out = buffer(1.35);
    const seconds = out.length / SOUND_RATE;
    // Bigger and smaller ones, and some turned away.
    const airs = [430, 620, 880].map((f) => filter(noise(8192, rand), 'band', f, 0.8));
    for (let bird = 0; bird < birds; bird++) {
      const air = nth(airs, bird);
      const from = 0.01 + within * (bird / birds);
      const pace = between(rand, ...rate);
      // A few are close, and are what gives it its beat.
      const force = 0.12 + 0.88 * rand() ** 3;
      for (let t = from; t < seconds - 0.08; t += between(rand, 0.92, 1.08) / pace) {
        const gone = (t - from) / (seconds - from);
        const g = force * Math.min(1, 0.3 + (t - from) / 0.12) * (1 - gone) ** 1.3;
        puff(out, air, t, 0.2 / pace, 0.13 / pace, g, rand);
      }
    }
    return filter(out, 'low', [0, 1700, 0.4, 1500, 1, 800], 0.6, false);
  },
  // A pigeon: its wings clap over its back as it goes up, and whistle once it is on its way.
  wingsPigeon: (rand, take) =>
    wingbeats(
      PIGEON,
      nth<Flight>(
        [
          {
            seconds: 1.3,
            rate: [0, 9.5, 0.4, 8.5, 1, 6.5],
            force: [0, 1, 0.3, 0.8, 1, 0.2],
            claps: 3,
            whistle: 0.5,
          },
          // No clapping, just heavy wings.
          { seconds: 1.05, rate: [0, 10, 1, 7.5], force: [0, 0.9, 0.3, 0.8, 1, 0.2], whistle: 0.7 },
          {
            seconds: 1.5,
            rate: [0, 8.5, 0.5, 8, 1, 6],
            force: [0, 1, 0.45, 0.8, 1, 0.15],
            claps: 5,
          },
          {
            seconds: 0.95,
            rate: [0, 11, 1, 8],
            force: [0, 1, 0.3, 0.7, 1, 0.2],
            claps: 1,
            whistle: 0.9,
          },
        ],
        take,
      ),
      rand,
    ),
  // An egret: long slow strokes, "whoomp, whoomp".
  wingsBroad: (rand, take) =>
    wingbeats(
      BROAD,
      nth<Flight>(
        [
          { seconds: 1.7, rate: [0, 4.6, 0.5, 3.8, 1, 3.2], force: [0, 1, 0.4, 0.8, 1, 0.2] },
          // Off in more of a hurry, and longer until it has its pace.
          { seconds: 1.8, rate: [0, 5, 0.5, 4, 1, 3.3], force: [0, 1, 0.4, 0.75, 1, 0.2] },
          { seconds: 1.45, rate: [0, 5.4, 1, 3.8], force: [0, 0.8, 0.25, 1, 1, 0.2] },
        ],
        take,
      ),
      rand,
    ),
  // A bat that flits by: soft leathery strokes that come and go, "fup-fup-fup".
  wingsBat: (rand, take) =>
    wingbeats(
      SKIN,
      nth<Flight>(
        [
          { seconds: 0.7, rate: [0, 10.5, 1, 9.5], force: [0, 0.1, 0.4, 1, 1, 0.1] },
          // It turns on a wingtip after a moth, and goes on.
          {
            seconds: 0.85,
            rate: [0, 10, 0.45, 13, 1, 9.5],
            force: [0, 0.15, 0.3, 0.9, 0.42, 0.15, 0.6, 0.8, 1, 0.1],
          },
          { seconds: 0.55, rate: [0, 11.5, 1, 10.5], force: [0, 0.2, 0.35, 1, 1, 0.15] },
        ],
        take,
      ),
      rand,
    ),
  // Half a flock throws itself aside: all their wings at once, a soft "frrooosh" that is soon gone.
  flockRush(rand, take) {
    const { seconds, pitch, swells, last } = nth(
      [
        {
          seconds: 1.3,
          pitch: [0, 380, 0.2, 980, 0.5, 700, 1, 380],
          swells: [0, 0, 0.14, 1, 0.32, 0.6, 0.65, 0.18, 1, 0],
          last: 0.3,
        },
        // Those farther off a moment after the others.
        {
          seconds: 1.5,
          pitch: [0, 360, 0.13, 860, 0.26, 700, 0.38, 1040, 1, 380],
          swells: [0, 0, 0.12, 0.8, 0.24, 0.55, 0.36, 1, 0.7, 0.2, 1, 0],
          last: 0.5,
        },
        {
          seconds: 1.1,
          pitch: [0, 420, 0.2, 1080, 1, 400],
          swells: [0, 0, 0.16, 1, 0.4, 0.45, 1, 0],
          last: 0.22,
        },
      ],
      take,
    );
    const out = buffer(seconds);
    const n = out.length;
    mix(
      out,
      draft(n, pitch, rand, false).map((v, i) => v * at(swells, i / n)),
      0.35,
    );
    for (let i = 0; i < 14; i++) {
      const start = last * rand() ** 1.4;
      const rate = between(rand, 14, 18);
      const flees: Flight = {
        seconds: Math.min(between(rand, 0.4, 0.75), seconds - start - 0.01),
        rate: [0, rate, 1, 0.75 * rate],
        force: [0, 0.8, 0.25, 1, 1, 0.1],
      };
      const level = between(rand, 0.4, 1.1) ** 3;
      mix(out, wingbeats(MANY, flees, rand), level, start * SOUND_RATE);
    }
    return out;
  },
  // A bat that is shooed throws itself aside: a few hard strokes at once, "flap-flap-flap", and gone.
  batFlurry: (rand, take) =>
    wingbeats(
      TAUT,
      nth<Flight>(
        [
          { seconds: 0.6, rate: [0, 15, 0.5, 13, 1, 11], force: [0, 1, 0.4, 0.8, 1, 0.15] },
          // It tumbles, catches itself and is off.
          {
            seconds: 0.75,
            rate: [0, 16, 0.4, 12, 1, 14],
            force: [0, 1, 0.25, 0.7, 0.38, 0.1, 0.52, 0.9, 1, 0.15],
          },
          { seconds: 0.5, rate: [0, 17, 1, 13], force: [0, 0.8, 0.2, 1, 1, 0.2] },
        ],
        take,
      ),
      rand,
    ),
} satisfies Record<string, Build>;
