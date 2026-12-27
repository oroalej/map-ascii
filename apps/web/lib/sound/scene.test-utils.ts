import type { Surroundings } from '@atlas/renderer';

/** Half the test view, in degrees: a square of about 220 m, all of it within earshot. */
export const HALF = 0.001;
type RenderClass = keyof Surroundings['cover'];
type Ground = Partial<Record<RenderClass, number>>;

/** Ground within earshot, by the share of it each class covers, all on one side. */
export const ground = (
  shares: Ground,
  side = 0,
): Pick<Surroundings, 'cover' | 'nearby' | 'below'> => {
  const nearby = Object.fromEntries(
    Object.entries(shares).map(([cls, share]) => [cls, { share, side }]),
  );
  return { cover: shares, nearby, below: nearby };
};

/** A still, dry Monday noon in June, close to the ground, with nothing in view. */
export const scene = (over: Partial<Surroundings> = {}): Surroundings => ({
  zoom: 19,
  bounds: [-HALF, -HALF, HALF, HALF],
  watched: true,
  minutes: 12 * 60,
  weekday: 1,
  month: 6,
  bursts: [],
  scene: [],
  festive: [],
  places: [],
  sunAltitude: 60,
  rain: 0,
  flooded: () => 0,
  muddy: () => false,
  wet: 0,
  fog: 0,
  wind: 0,
  gust: 0,
  cloud: 0,
  gray: 0,
  mountainRain: { dark: 0, rain: 0, rise: 0 },
  falls: { near: 0, flow: 0 },
  showers: [],
  faults: [],
  agents: [],
  past: false,
  dark: false,
  replay: false,
  formation: [],
  cover: {},
  nearby: {},
  below: {},
  shops: 0,
  underfoot: () => undefined,
  wallsTo: () => 0,
  tall: () => 0,
  settled: () => 0,
  houses: () => ({ near: 0, wide: 0 }),
  trainHorns: [],
  dogs: [],
  frogs: { calls: [], hops: [], hush: 0, count: 0 },
  swarms: [],
  lampSwarms: [],
  televisions: [],
  ...over,
});
