import type { Surroundings } from '@atlas/renderer';
import { curveAt, rhythmFor, type RuntimeCityLife } from '@atlas/shared';
import type { LoopName, ShotName } from './synth';

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ramp = (from: number, to: number, x: number) => clamp((x - from) / (to - from));
/** 1 inside `from` to `to` (hours), easing in and out over `ease` hours. */
const around = (hour: number, from: number, to: number, ease = 1) =>
  Math.min(ramp(from - ease, from, hour), ramp(to + ease, to, hour));

/** The weather and the parts of the day that change what is heard, each 0-1. */
export type Air = {
  rain: number;
  /** The sun coming up, and going down. */
  dawn: number;
  dusk: number;
  /** The still, hot hours. */
  noon: number;
  /** Most people asleep. */
  late: number;
  /** How busy the city's streets are, by its own rhythm. */
  busy: number;
};

export function airOf(
  s: Pick<Surroundings, 'minutes' | 'weekday' | 'sunAltitude' | 'rain'>,
  life?: Pick<RuntimeCityLife, 'rhythm' | 'rhythm_days'>,
): Air {
  const hour = s.minutes / 60;
  const low = around(s.sunAltitude, -5, 10, 5);
  return {
    rain: s.rain,
    dawn: hour < 12 ? low : 0,
    dusk: hour >= 12 ? low : 0,
    noon: around(hour, 11.5, 14.5),
    late: Math.max(ramp(21.5, 23, hour), ramp(5, 4, hour)),
    busy: curveAt(rhythmFor(life, 'vehicle', s.weekday), s.minutes),
  };
}

/** How many times more (or less) each sound is heard when that part of the air is at its full. */
const HABITS: Partial<Record<LoopName | ShotName, Partial<Record<keyof Air, number>>>> = {
  // Birds sing the day in, rest at noon, roost at dusk and keep quiet at night and in the rain.
  chirp: { dawn: 3, noon: 0.4, dusk: 1.8, late: 0, rain: 0 },
  twitter: { dawn: 2, noon: 0.5, dusk: 2.5, late: 0, rain: 0 },
  coo: { dawn: 1.8, noon: 0.7, late: 0, rain: 0.2 },
  quack: { late: 0.2, rain: 1.6 },
  // Dogs answer each other over quiet streets; everyone shelters from the rain.
  bark: { noon: 0.5, dusk: 1.3, late: 2, rain: 0.3 },
  meow: { noon: 0.5, late: 2.5, rain: 0.3 },
  moo: { dawn: 1.5, noon: 0.6, late: 0.3 },
  // Drivers lean on the horn in rush hour and in the rain, and hardly at night.
  jeepHorn: { busy: 1.8, late: 0.25, rain: 1.4 },
  tricycleHorn: { busy: 1.8, late: 0.25, rain: 1.4 },
  bikeBell: { busy: 1.5, late: 0.4, rain: 0.5 },
  airBrake: { busy: 1.4 },
  vendorBell: { noon: 1.4, late: 0.1, rain: 0.1 },
  takatak: { busy: 1.4, late: 0.4, rain: 0.3 },
  bounce: { rain: 0.2 },
  ghost: { late: 1.6 },
  crowd: { late: 0.6, rain: 0.5 },
  steps: { late: 1.3, rain: 0.7 },
  sizzle: { rain: 0.6 },
  carnival: { late: 0.5, rain: 0.4 },
  musicBox: { late: 0.6, rain: 0.5 },
  cicadas: { noon: 1.4, dusk: 1.6 },
  crickets: { dusk: 1.3 },
  frogs: { dusk: 1.4, rain: 1.8 },
};

/** How many times more (or less) `name` is heard in this air than on a plain, dry day. */
export function habit(name: LoopName | ShotName, air: Air): number {
  let times = 1;
  for (const [part, full] of Object.entries(HABITS[name] ?? {}))
    times *= 1 + (full - 1) * air[part as keyof Air];
  return times;
}

/**
 * The highest pitch that comes through, Hz: rain swallows the bright end of the street, and so does
 * distance from far up.
 */
export const clearness = (near: number, { rain }: Air) =>
  (3500 + 14_500 * Math.sqrt(near)) * (1 - 0.65 * rain);
