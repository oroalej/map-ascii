/**
 * Straw that burns after dark (SPEC.md §4 "Rice plots"): on the farms that burn theirs, a line of fire
 * creeps over the stubble of one plot after another and leaves it black. How far it has come goes by
 * the farm's seed and the clock of the night, the same for the ground (shader.ts), for the light it
 * throws (screens/sources.ts) and for whoever watches it (crews/lines.ts).
 */
import { sample } from '../life/exhaust';
import type { LngLat } from '../wildlife/scene';
import { coverOf, Look, type Farm, type PlotLook } from './farms';
import { Front, WHOLE, type Corner } from './fronts';
import { inFarm, uncrossed, type Ground, type Plot, type Spot } from './land';

export const BURN = {
  /**
   * How long a plot burns, s: at some 2.5 m a minute, a slow fire in short straw (1 to 30 m a minute
   * were measured in stubble), and how many times that it rests after the last one.
   */
  seconds: 720,
  rest: 0.5,
  /** The share of the farms that burn their straw which do it by night too. */
  share: 0.75,
  /** The first is lit so long after the hour, s, on each farm a bit sooner or later. */
  lag: 420,
  /** As the hours end it dies down in so many minutes, and those who watch it go home within so many more. */
  dies: 2,
  leave: 3,
  /** The plots stay black until this hour of the morning. */
  dawn: 5.5,
  /** Its line is not straight: so far, m, parts of it run ahead or fall behind. */
  ragged: 1.7,
} as const;

/** A line of fire, for the light it throws: its middle, a place 1 m before it, half its length, m, and how strong it is, 0-1. */
export type FieldFire = { at: LngLat; before: LngLat; half: number; strength: number };

/** Shared real seconds, the city's minutes past midnight, and when that was if they are the real ones (farms.ts `workClock`). */
export type NightNow = {
  time: number | undefined;
  minutes: number;
  midnight?: number | undefined;
};

/**
 * How long a farm has burned tonight, s; less than 0 before it is lit, and nothing by day. On the
 * city's own clock that begins with the hours; at an hour that stands still it goes round for good.
 */
export function burnClock(
  { seed, job }: Pick<Farm, 'seed' | 'job'>,
  { time, minutes, midnight }: NightNow,
  hours: readonly [number, number] | undefined,
): number | undefined {
  if (!hours || !burnsLate({ seed, job }) || time === undefined) return undefined;
  const own = sample(seed, 0, 71);
  const burned = (hours[1] - hours[0]) * 3600 - own * BURN.lag;
  // What burned last night is still black.
  if (minutes < hours[0] * 60) return midnight !== undefined && minutes < BURN.dawn * 60 ? burned : undefined; // prettier-ignore
  if (midnight === undefined) return minutes < hours[1] * 60 ? time + own * 6 * BURN.seconds : undefined; // prettier-ignore
  // Once the hours are over all stays as it is.
  return Math.min(time - midnight - hours[0] * 3600 - own * BURN.lag, burned);
}

/** Whether a farm burns its straw by night too. */
export const burnsLate = ({ seed, job }: Pick<Farm, 'seed' | 'job'>) =>
  job === 'burn' && sample(seed, 1, 71) < BURN.share;

const straws = new WeakMap<Farm, readonly Plot[]>();
/** The plots that still have their straw, in the order they burn. */
export function strawOf(farm: Farm): readonly Plot[] {
  let plots = straws.get(farm);
  if (!plots)
    straws.set(farm, (plots = farm.order.filter((plot) => coverOf(farm, plot) === Look.stubble)));
  return plots;
}

/** Where the fire has got to: which plot, how much of it is black, 0-1, and how far through its rest it is, if it does. */
export type Burning = { plots: readonly Plot[]; turn: number; done: number; rests?: number };
export function burningOn(farm: Farm, clock: number | undefined): Burning | undefined {
  const plots = clock === undefined ? [] : strawOf(farm);
  if (!plots.length) return undefined;
  const turns = plots.length + BURN.rest;
  const at = Math.max(0, clock! / BURN.seconds) % turns;
  if (at >= plots.length) return { plots, turn: plots.length - 1, done: 1, rests: (at - plots.length) / BURN.rest }; // prettier-ignore
  return { plots, turn: Math.floor(at), done: at % 1 };
}
/** From which end and side of a plot it burns. */
const cornerOf = ({ own }: Plot): Corner => [own < 0.5, false];

/** How a plot of a burning farm looks (farms.ts `plotLook`). */
export function burnLook(plot: Plot, burning: Burning | undefined): PlotLook | undefined {
  if (!burning) return undefined;
  const { plots, turn, done, rests } = burning;
  const index = plots.indexOf(plot);
  if (index < 0) return undefined;
  const line = { before: Look.stubble, after: Look.burnt, front: Front.lanes, corner: cornerOf(plot), lane: WHOLE } as const; // prettier-ignore
  // Before it starts over the straw is back, a character at a time.
  if (rests !== undefined) return { ...line, before: Look.burnt, after: Look.stubble, front: Front.settle, done: rests }; // prettier-ignore
  return index === turn ? { ...line, done } : { ...line, front: Front.none, done: +(index < turn) };
}

/** Where the middle of a line is in its farm, m, which way it goes there, and half how long it is. */
export function lineIn({ plots, turn, done }: Burning): { at: Spot; way: Spot; half: number } {
  const plot = plots[turn]!;
  const { at, size } = plot;
  const back = cornerOf(plot)[0];
  const along = lineAt(done, size[0]);
  return {
    at: [at[0] + (back ? size[0] - along : along), at[1] + size[1] / 2],
    way: [back ? -1 : 1, 0],
    half: size[1] / 2,
  };
}
/** How far along a plot so long the line is, m: it comes in over one end and goes out over the other. */
export const lineAt = (done: number, long: number) =>
  Math.min(long, Math.max(0, done * (long + 2 * BURN.ragged) - BURN.ragged));

/** A line that burns in view, in meters on the ground: its middle, which way it creeps, and the rest as in `FieldFire`. */
export type FireLine = {
  farm: Farm;
  burning: Burning;
  clock: number;
  at: Spot;
  way: Spot;
  half: number;
  strength: number;
};
/**
 * Those of the farms that have one, with how well they burn (`heatAfter`). One that rests or is over is
 * listed without any strength for as long as somebody may stand by it. `called`: the clock of those
 * that somebody clicked, and how well they burn.
 */
export function linesOn(
  farms: readonly Farm[],
  now: NightNow,
  hours: readonly [number, number] | undefined,
  heat: number,
  called?: { clockOf: (farm: Farm) => number | undefined; heat: (farm: Farm) => number },
): FireLine[] {
  const tonight = !!hours && now.minutes >= hours[0] * 60 && now.minutes < hours[1] * 60 + BURN.leave; // prettier-ignore
  return farms.flatMap((farm) => {
    // One that somebody clicked burns by day as well.
    const own = farm.called && farm.job === 'burn' ? called : undefined;
    if (!own && !tonight) return [];
    const clock = own ? own.clockOf(farm) : burnClock(farm, now, hours);
    const burning = clock !== undefined && clock >= 0 && burningOn(farm, clock);
    if (!burning) return [];
    const { at, way, half } = lineIn(burning);
    // It flares up where it is lit, and dies down where the straw ends.
    const lives = Math.min(1, burning.done / GROWS, (1 - burning.done) / GROWS);
    const strength = (own ? own.heat(farm) : heat) * lives * flareOf(farm.seed, now.time!);
    return [{ farm, burning, clock, at: inFarm(farm, at), way: uncrossed(farm, way), half, strength }]; // prettier-ignore
  });
}
/** The share of a plot in which it does. */
const GROWS = 0.05;
export const fieldFire = (
  { at: [x, y], way: [u, v], half, strength }: FireLine,
  ground: Ground,
): FieldFire => ({
  // prettier-ignore
  at: ground.lngLat([x, y]),
  before: ground.lngLat([x + u, y + v]),
  half,
  strength,
});

/** How well it burns, 0-1: rain puts it out, and it takes a while to catch again. */
const HEAT = { rain: 0.3, dies: 7, dry: 0.12, lights: 50 } as const;
export function heatAfter(heat: number, rain: number, dt: number): number {
  const by = rain > HEAT.rain ? -dt / HEAT.dies : rain < HEAT.dry ? dt / HEAT.lights : 0;
  return Math.min(1, Math.max(0, heat + by));
}
/** How much of a fire there is by the hour, 0-1: none but in its hours, and it dies down as they end. */
export const burnsAt = (minutes: number, hours: readonly [number, number] | undefined): number =>
  !hours || minutes < hours[0] * 60 ? 0 : Math.min(1, Math.max(0, (hours[1] * 60 - minutes) / BURN.dies)); // prettier-ignore
/** As found by whoever comes along. */
export const heatFound = (rain: number) => (rain > HEAT.rain ? 0 : 1);

/** How strongly a line shines at a moment, as a share: it breathes, slower than twice a second. */
export function flareOf(seed: number, time: number): number {
  const at = time / 0.9,
    step = Math.floor(at),
    share = at - step;
  const [from, to] = [sample(seed, step, 72), sample(seed, step + 1, 72)];
  return 0.8 + 0.2 * (from + (to - from) * share * share * (3 - 2 * share));
}
