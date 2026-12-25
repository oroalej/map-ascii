import type { Surroundings } from '@atlas/renderer';
import { curveAt, rhythmFor, type RuntimeCityLife } from '@atlas/shared';
import type { LoopName, ShotName } from './synth';
import { around, ramp } from './view';

/** The weather and the parts of the day that change what is heard, each 0-1. */
export type Air = {
  /** How much of it keeps life in: little of what falls while the sun is out. */
  rain: number;
  /** Fog around the middle of the view. */
  fog: number;
  /** The sun coming up, and going down. */
  dawn: number;
  dusk: number;
  /** The still, hot hours. */
  noon: number;
  /** Most people asleep. */
  late: number;
  /** How busy the city's streets are, by its own rhythm. */
  busy: number;
  /** A wind stronger than a breeze. */
  windy: number;
  /** How deep in the clouds on a mountain the ground there lies. */
  cloud: number;
  /** A dry day under a gray sky. */
  gray: number;
  /** How hard a gust presses on the middle of the view now: past 1 in a storm. */
  gust: number;
};

export function airOf(
  s: Pick<
    Surroundings,
    | 'minutes'
    | 'weekday'
    | 'sunAltitude'
    | 'rain'
    | 'rainKind'
    | 'mountainRain'
    | 'fog'
    | 'wind'
    | 'gust'
    | 'cloud'
    | 'gray'
  >,
  life?: Pick<RuntimeCityLife, 'rhythm' | 'rhythm_days'>,
): Air {
  const hour = s.minutes / 60;
  const low = around(s.sunAltitude, -5, 10, 5);
  return {
    // Whoever lives on a mountain's slopes minds the rain there, also while it is seen from above.
    rain: Math.max(s.rain * (s.rainKind === 'sunshower' ? 0.3 : 1), s.mountainRain.rain),
    fog: s.fog,
    dawn: hour < 12 ? low : 0,
    dusk: hour >= 12 ? low : 0,
    noon: around(hour, 11.5, 14.5),
    late: Math.max(ramp(21.5, 23, hour), ramp(5, 4, hour)),
    busy: curveAt(rhythmFor(life, 'vehicle', s.weekday), s.minutes),
    windy: ramp(0.65, 1.2, s.wind),
    cloud: s.cloud,
    gray: s.gray,
    gust: s.wind * s.gust,
  };
}

/** Fog hushes the traffic and what comes from down the street; the birds sing on in it. */
const HUSHED = { fog: 0.65 } as const;
/** How many times more (or less) each sound is heard when that part of the air is at its full. */
const HABITS: Partial<
  Record<LoopName | ShotName, Partial<Record<Exclude<keyof Air, 'gust'>, number>>>
> = {
  // Birds sing the day in, rest at noon, roost at dusk and keep quiet at night, in the rain and in
  // a strong wind. Under a cloud the forest is hushed. A gray day is cool enough to sing on at noon.
  chirp: { dawn: 3, noon: 0.4, dusk: 1.8, late: 0, rain: 0, windy: 0.3, cloud: 0.6, gray: 1.5 },
  twitter: { dawn: 2, noon: 0.5, dusk: 2.5, late: 0, rain: 0, windy: 0.4, cloud: 0.6, gray: 1.4 },
  coo: { dawn: 1.8, noon: 0.7, late: 0, rain: 0.2, windy: 0.4 },
  quack: { late: 0.2, rain: 1.6 },
  gabble: { late: 0.2, rain: 1.3 },
  // Dogs answer each other over quiet streets, and bark at what the wind moves; everyone shelters
  // from the rain.
  bark: { noon: 0.5, dusk: 1.3, late: 2, rain: 0.3, windy: 1.6, ...HUSHED },
  meow: { noon: 0.5, late: 2.5, rain: 0.3, windy: 0.6 },
  moo: { dawn: 1.5, noon: 0.6, late: 0.3, windy: 1.3 },
  car: HUSHED,
  tricycle: HUSHED,
  motorcycle: HUSHED,
  diesel: HUSHED,
  bus: HUSHED,
  truck: HUSHED,
  cityHum: HUSHED,
  // Drivers lean on the horn in rush hour and in the rain, and hardly at night. In fog they keep it
  // for the junctions (taps.ts `fogHorn`).
  jeepHorn: { busy: 1.8, late: 0.25, rain: 1.4, fog: 0.3 },
  tricycleHorn: { busy: 1.8, late: 0.25, rain: 1.4, fog: 0.3 },
  bikeBell: { busy: 1.5, late: 0.4, rain: 0.5 },
  airBrake: { busy: 1.4 },
  vendorBell: { noon: 1.4, late: 0.1, rain: 0.1, windy: 0.7, ...HUSHED },
  takatak: { busy: 1.4, late: 0.4, rain: 0.3, windy: 0.7 },
  bounce: { rain: 0.2, windy: 0.5 },
  ghost: { late: 1.6 },
  // Whoever can stays in when it blows, and the rest walk faster.
  crowd: { late: 0.6, rain: 0.5, windy: 0.7, ...HUSHED },
  kids: { windy: 0.5 },
  broom: { windy: 0.4 },
  steps: { late: 1.3, rain: 0.7, windy: 1.3 },
  sizzle: { rain: 0.6 },
  carnival: { late: 0.5, rain: 0.4 },
  musicBox: { late: 0.6, rain: 0.5 },
  // They sing in the sun.
  cicadas: { noon: 1.4, dusk: 1.6, windy: 0.5, cloud: 0.5, gray: 0.3 },
  crickets: { dusk: 1.3, windy: 0.4 },
  frogs: { dusk: 1.4, rain: 0.4, windy: 0.7 },
  // Wet paper hangs heavy.
  kite: { rain: 0.3 },
  // Wind and rain roughen the water.
  water: { windy: 1.5, rain: 1.2 },
  pond: { windy: 1.5 },
  waves: { windy: 1.8 },
  stream: { rain: 1.5 },
  rosary: { rain: 0.8 },
  throng: { rain: 0.8 },
  // Evenings are spent at home; the small hours are for sleep.
  homes: { dusk: 1.4, late: 0, rain: 0.7, ...HUSHED },
  videoke: { rain: 0.7 },
  television: { rain: 0.7, ...HUSHED },
  market: { dawn: 1.4, rain: 0.7, ...HUSHED },
};

/** How many times more (or less) `name` is heard in this air than on a plain, dry day. */
export function habit(name: LoopName | ShotName, air: Air): number {
  let times = 1;
  for (const [part, full] of Object.entries(HABITS[name] ?? {}))
    times *= 1 + (full - 1) * air[part as keyof Air];
  return times;
}

/**
 * The highest pitch that comes through, Hz: rain swallows the bright end of the street, and so do
 * fog and distance from far up.
 */
export const clearness = (near: number, { rain, fog }: Air) =>
  (3500 + 14_500 * Math.sqrt(near)) * (1 - 0.65 * rain) * (1 - 0.5 * fog);

/** The same for one sound on its own: how `near` it is of its reach, 0-1, 1 right here. */
export const brightness = (near = 1) => 700 * 28 ** near;
